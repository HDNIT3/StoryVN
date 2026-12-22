import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createConnection, Types, type Connection, type Model } from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { AuthorRequestsService } from './author-requests.service.js';
import { AuthorsService } from './authors.service.js';
import { ReviewAction } from '../dto/review-author-request.dto.js';
import { AuthorSortOption, QueryAuthorsDto } from '../dto/query-authors.dto.js';
import { User, UserRole, UserSchema } from '../schemas/user.schema.js';
import { AuthorProfile, AuthorProfileSchema } from '../schemas/author-profile.schema.js';
import { AuthorRequest, AuthorRequestSchema } from '../schemas/author-request.schema.js';
import { Story, StorySchema, StoryStatus, StoryProgressState, StoryVisibility } from '../../stories/schemas/story.schema.js';
import { Chapter, ChapterSchema, ChapterStatus } from '../../chapters/schemas/chapter.schema.js';
import { StoryRating, StoryRatingSchema } from '../../story-ratings/schemas/story-rating.schema.js';
import { AdminStoriesService } from '../../stories/services/admin-stories.service.js';
import { AdminChaptersService } from '../../chapters/services/admin-chapters.service.js';
import { ChaptersService } from '../../chapters/services/chapters.service.js';
import { Genre, GenreSchema } from '../../genres/schemas/genre.schema.js';
import { Tag, TagSchema } from '../../tags/schemas/tag.schema.js';
import { Comment, CommentSchema } from '../../comments/schemas/comment.schema.js';
import { CommentsService } from '../../comments/services/comments.service.js';
import { ForumPost, ForumPostSchema } from '../../forum/schemas/forum-post.schema.js';

// Always uses an ephemeral replica set. Never reads .env or the application DB.
describe('author quality: isolated real MongoDB regression', () => {
  let replica: MongoMemoryReplSet;
  let db: Connection;
  let users: Model<User>;
  let profiles: Model<AuthorProfile>;
  let requests: Model<AuthorRequest>;
  let stories: Model<Story>;
  let chapters: Model<Chapter>;
  let ratings: Model<StoryRating>;
  let comments: Model<Comment>;
  let requestService: AuthorRequestsService;
  let publicAuthors: AuthorsService;
  const reviewer = new Types.ObjectId().toString();
  const mail = { sendAuthorRequestApproved: vi.fn().mockResolvedValue(undefined), sendAuthorRequestRejected: vi.fn().mockResolvedValue(undefined) };
  const notify = { create: vi.fn().mockResolvedValue(undefined), notifyAuthorRequestResult: vi.fn().mockResolvedValue(undefined), notifyNewAuthorRequestToAdmins: vi.fn().mockResolvedValue(undefined) };
  const user = (role = UserRole.USER) => users.create({ email: `${randomUUID()}@example.test`, displayName: 'QA', role });
  const story = (authorId: Types.ObjectId, extra = {}) => stories.create({ authorId, title: 'QA story', slug: randomUUID(), status: StoryStatus.PUBLISHED, visibility: StoryVisibility.PUBLIC, ...extra });
  const chapter = (storyId: Types.ObjectId, extra = {}) => chapters.create({ storyId, chapterNumber: 1, title: 'QA chapter', content: 'Nội dung kiểm tra', status: ChapterStatus.PUBLISHED, isFree: true, ...extra });

  beforeAll(async () => {
    replica = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.2.6' } });
    db = await createConnection(replica.getUri(), { dbName: `author_qa_${randomUUID().replaceAll('-', '')}` }).asPromise();
    users = db.model(User.name, UserSchema);
    profiles = db.model(AuthorProfile.name, AuthorProfileSchema);
    requests = db.model(AuthorRequest.name, AuthorRequestSchema);
    stories = db.model(Story.name, StorySchema);
    chapters = db.model(Chapter.name, ChapterSchema);
    ratings = db.model(StoryRating.name, StoryRatingSchema);
    comments = db.model(Comment.name, CommentSchema);
    db.model(ForumPost.name, ForumPostSchema);
    db.model(Genre.name, GenreSchema);
    db.model(Tag.name, TagSchema);
    await Promise.all([users.init(), profiles.init(), requests.init(), stories.init(), chapters.init(), ratings.init()]);
    requestService = Reflect.construct(AuthorRequestsService, [requests, profiles, users, mail, notify]);
    publicAuthors = Reflect.construct(AuthorsService, [users, profiles, stories, {}, chapters, {}, {}, {}, {}, ratings, {}, {}, {}]);
  }, 120000);

  beforeEach(async () => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    await Promise.all([users.deleteMany({}), profiles.deleteMany({}), requests.deleteMany({}), stories.deleteMany({}), chapters.deleteMany({}), ratings.deleteMany({}), comments.deleteMany({})]);
  });
  afterAll(async () => { await db?.close(); await replica?.stop(); });

  it('AU-06: genre and progress must match the same public story', async () => {
    const author = await user(UserRole.AUTHOR);
    await profiles.create({ userId: author._id, penName: 'QA genre', slug: 'qa-genre' });
    const genreId = new Types.ObjectId();
    const completed = StoryProgressState.COMPLETED;
    await story(author._id, { genreIds: [genreId], progressState: StoryProgressState.ONGOING });
    await story(author._id, { progressState: completed });
    await story(author._id, { genreIds: [genreId], progressState: completed, visibility: StoryVisibility.PRIVATE });
    const list = (filters: object) => publicAuthors.getAuthorsList(Object.assign(new QueryAuthorsDto(), filters));
    const genre = { genreId: String(genreId) };
    expect((await list(genre)).items).toHaveLength(1);
    expect((await list({ progressState: completed })).items).toHaveLength(1);
    expect((await list({ ...genre, progressState: completed })).items).toHaveLength(0);
    expect((await list({ ...genre, progressState: StoryProgressState.ONGOING })).items).toHaveLength(1);
  });

  it('010/019: public totals cover all pages, ignore filters and stale profile counters, and follow story updates', async () => {
    const author = await user(UserRole.AUTHOR);
    await profiles.create({ userId: author._id, penName: 'QA totals', slug: 'qa-totals', totalViews: 999999 });
    for (let i = 0; i < 12; i++) {
      await story(author._id, { title: `Public ${i}`, stats: { viewCount: 10, chapterCount: 2 } });
    }
    await story(author._id, { title: 'Zero chapters', stats: { viewCount: 0, chapterCount: 0 } });
    await story(author._id, { status: StoryStatus.DRAFT, stats: { viewCount: 900, chapterCount: 90 } });
    await story(author._id, { visibility: StoryVisibility.PRIVATE, stats: { viewCount: 800, chapterCount: 80 } });
    const profile = () => publicAuthors.getAuthorPublicProfile('qa-totals');
    expect(await profile()).toMatchObject({ totalChapters: 24, totalViews: 120, storyCount: 13 });
    expect((await publicAuthors.getAuthorPublicStories('qa-totals', { limit: 10, page: 1 })).items).toHaveLength(10);
    expect((await publicAuthors.getAuthorPublicStories('qa-totals', { search: 'Zero chapters' })).items).toHaveLength(1);
    expect((await publicAuthors.getAuthorPublicStories('qa-totals', { search: 'No matching story' })).items).toHaveLength(0);
    expect(await profile()).toMatchObject({ totalChapters: 24, totalViews: 120 });
    await stories.updateOne({ authorId: author._id, title: 'Public 0' }, { $inc: { 'stats.viewCount': 1 } });
    expect(await profile()).toMatchObject({ totalViews: 121 });
    const list = await publicAuthors.getAuthorsList({ sortBy: AuthorSortOption.UPDATED });
    expect(list.items[0].totalViews).toBe(121);
  });

  it('010/019: an author with no public stories has zero totals despite stale profile counters', async () => {
    const author = await user(UserRole.AUTHOR);
    await profiles.create({ userId: author._id, penName: 'QA empty', slug: 'qa-empty', totalViews: 999999 });
    await story(author._id, { visibility: StoryVisibility.PRIVATE, stats: { viewCount: 900, chapterCount: 90 } });
    expect(await publicAuthors.getAuthorPublicProfile('qa-empty')).toMatchObject({ totalViews: 0, totalChapters: 0 });
    expect((await publicAuthors.getAuthorsList({})).items[0].totalViews).toBe(0);
  });

  it('019: featured order and pagination use current public views instead of stale profile totals', async () => {
    const first = await user(UserRole.AUTHOR), second = await user(UserRole.AUTHOR);
    await profiles.create({ userId: first._id, penName: 'QA stale', slug: 'qa-stale-high', totalViews: 999999 });
    await profiles.create({ userId: second._id, penName: 'QA live', slug: 'qa-live-high', totalViews: 1 });
    await story(first._id, { stats: { viewCount: 10 } });
    await story(second._id, { stats: { viewCount: 20 } });
    const page1 = await publicAuthors.getAuthorsList({ sortBy: AuthorSortOption.FEATURED, limit: 1, page: 1 });
    const page2 = await publicAuthors.getAuthorsList({ sortBy: AuthorSortOption.FEATURED, limit: 1, page: 2 });
    expect(page1.items[0]).toMatchObject({ slug: 'qa-live-high', totalViews: 20 });
    expect(page2.items[0]).toMatchObject({ slug: 'qa-stale-high', totalViews: 10 });
  });

  it.each(['[', '.*', '(', '\\', '$', '+', '?'])('011: search treats %s as literal text in real MongoDB', async (search) => {
    const author = await user(UserRole.AUTHOR);
    await profiles.create({ userId: author._id, penName: 'QA search', slug: 'qa-search' });
    const match = await story(author._id, { title: `Special ${search} title` });
    await story(author._id, { title: 'Ordinary title' });
    const result = await publicAuthors.getAuthorPublicStories('qa-search', { search });
    expect(result.items.map((item) => String(item._id))).toEqual([String(match._id)]);
    expect((await publicAuthors.getAuthorPublicStories('qa-search', { search: 'ORDINARY' })).items).toHaveLength(1);
  });

  it('017: public comment detail populates identity without email, including reply identity', async () => {
    const commenter = await user(), recipient = await user();
    const s = await story(commenter._id);
    const c = await comments.create({ userId: commenter._id, replyToUserId: recipient._id, storyId: s._id, content: 'Public comment' });
    const service: CommentsService = Reflect.construct(CommentsService, [comments, stories, chapters, notify]);
    const result = await service.getCommentById(String(c._id));
    expect(result.content).toBe('Public comment');
    expect(String(result.userId._id)).toBe(String(commenter._id));
    expect(result.userId.displayName).toBe('QA');
    expect(result.userId).not.toHaveProperty('email');
    expect(result.replyToUserId).not.toHaveProperty('email');
    expect(result.storyId.slug).toBe(s.slug);
  });

  it('003: concurrent approve/reject commits one decision and one set of external effects', async () => {
    const applicant = await user();
    const request = await requests.create({ userId: applicant._id, penName: 'QA Applicant' });
    const results = await Promise.allSettled([
      requestService.reviewRequest(String(request._id), reviewer, { status: ReviewAction.APPROVED }),
      requestService.reviewRequest(String(request._id), reviewer, { status: ReviewAction.REJECTED, adminNote: 'Test only' }),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const failure = results.find((result) => result.status === 'rejected') as PromiseRejectedResult;
    expect(failure.reason.getStatus()).toBe(409);
    const saved = await requests.findById(request._id).lean();
    const approved = saved!.status === 'APPROVED';
    expect((await users.findById(applicant._id))!.role).toBe(approved ? UserRole.AUTHOR : UserRole.USER);
    expect(await profiles.countDocuments({ userId: applicant._id })).toBe(approved ? 1 : 0);
    expect(mail.sendAuthorRequestApproved.mock.calls.length + mail.sendAuthorRequestRejected.mock.calls.length).toBe(1);
    expect(notify.notifyAuthorRequestResult).toHaveBeenCalledTimes(1);
  });

  it('003: a user-write failure rolls back the request and profile and sends no success notifications', async () => {
    const applicant = await user();
    const request = await requests.create({ userId: applicant._id, penName: 'QA rollback' });
    vi.spyOn(users, 'updateOne').mockImplementationOnce(() => { throw new Error('QA injected failure'); });
    await expect(requestService.reviewRequest(String(request._id), reviewer, { status: ReviewAction.APPROVED })).rejects.toThrow('QA injected failure');
    expect((await requests.findById(request._id))!.status).toBe('PENDING');
    expect((await users.findById(applicant._id))!.role).toBe(UserRole.USER);
    expect(await profiles.countDocuments({ userId: applicant._id })).toBe(0);
    expect(notify.notifyAuthorRequestResult).not.toHaveBeenCalled();
    expect(mail.sendAuthorRequestApproved).not.toHaveBeenCalled();
  });

  it('003: does not downgrade a user promoted to Manager while the request was pending', async () => {
    const applicant = await user(UserRole.MANAGER);
    const request = await requests.create({ userId: applicant._id, penName: 'QA manager' });
    await expect(requestService.reviewRequest(String(request._id), reviewer, { status: ReviewAction.APPROVED })).rejects.toMatchObject({ status: 409 });
    expect((await requests.findById(request._id))!.status).toBe('PENDING');
    expect((await users.findById(applicant._id))!.role).toBe(UserRole.MANAGER);
  });

  it('003: concurrent slug collisions restart safely and preserve both approvals', async () => {
    const a = await user(), b = await user();
    const first = await requests.create({ userId: a._id, penName: 'A.' });
    const second = await requests.create({ userId: b._id, penName: 'A+' });
    await Promise.all([
      requestService.reviewRequest(String(first._id), reviewer, { status: ReviewAction.APPROVED }),
      requestService.reviewRequest(String(second._id), reviewer, { status: ReviewAction.APPROVED }),
    ]);
    const saved = await profiles.find({}).lean();
    expect(saved).toHaveLength(2);
    expect(new Set(saved.map((profile) => profile.slug)).size).toBe(2);
    expect(mail.sendAuthorRequestApproved).toHaveBeenCalledTimes(2);
    expect(notify.notifyAuthorRequestResult).toHaveBeenCalledTimes(2);
  });

  it('003: a stale applicant edit cannot overwrite a request after approval', async () => {
    const applicant = await user();
    const request = await requests.create({ userId: applicant._id, penName: 'Original name', bankName: 'Original bank' });
    const originalSave = requests.prototype.save;
    vi.spyOn(requests.prototype, 'save').mockImplementationOnce(async function (this: ReturnType<typeof requests.hydrate>, ...args: unknown[]) {
      await requestService.reviewRequest(String(request._id), reviewer, { status: ReviewAction.APPROVED });
      return Reflect.apply(originalSave, this, args);
    });
    await expect(requestService.updatePendingOrRejectedRequest(String(applicant._id), { penName: 'Stale name', bankName: 'Stale bank' })).rejects.toMatchObject({ status: 409 });
    const savedRequest = await requests.findById(request._id);
    const savedProfile = await profiles.findOne({ userId: applicant._id });
    expect(savedRequest!.status).toBe('APPROVED');
    expect(savedRequest!.penName).toBe('Original name');
    expect(savedProfile!.penName).toBe('Original name');
    expect(savedRequest!.bankName).toBe('Original bank');
    expect(savedProfile!.bankName).toBe('Original bank');
  });

  it('006/007: public rating uses visible individual votes; private/draft stories and hidden votes are excluded', async () => {
    const author = await user(UserRole.AUTHOR);
    await profiles.create({ userId: author._id, penName: 'QA public', slug: 'qa-public', storyCount: 99 });
    const first = await story(author._id);
    const second = await story(author._id);
    const privateStory = await story(author._id, { visibility: StoryVisibility.PRIVATE });
    await story(author._id, { status: StoryStatus.DRAFT });
    await ratings.insertMany([
      { userId: new Types.ObjectId(), storyId: first._id, rating: 4 },
      { userId: new Types.ObjectId(), storyId: first._id, rating: 5 },
      { userId: new Types.ObjectId(), storyId: second._id, rating: 5 },
      { userId: new Types.ObjectId(), storyId: privateStory._id, rating: 1 },
      { userId: new Types.ObjectId(), storyId: first._id, rating: 1, status: 'HIDDEN' },
    ]);
    const result = await publicAuthors.getAuthorPublicProfile('qa-public');
    expect(result.ratingAverage).toBe(4.67);
    expect(result.storyCount).toBe(2);
    expect(result.counts.all).toBe(2);
    expect((await profiles.findOne({ userId: author._id }))!.storyCount).toBe(99);
  });

  it('006: no ratings stays null instead of a fabricated five stars', async () => {
    const author = await user(UserRole.AUTHOR);
    await profiles.create({ userId: author._id, penName: 'QA unrated', slug: 'qa-unrated' });
    await story(author._id);
    expect((await publicAuthors.getAuthorPublicProfile('qa-unrated')).ratingAverage).toBeNull();
  });

  it('007: sorts and paginates by public story count before paging, not the cached inventory counter', async () => {
    const a = await user(UserRole.AUTHOR), b = await user(UserRole.AUTHOR);
    await profiles.create({ userId: a._id, penName: 'Inventory', slug: 'inventory', storyCount: 100 });
    await profiles.create({ userId: b._id, penName: 'Public', slug: 'public', storyCount: 1 });
    await story(a._id);
    await story(a._id, { status: StoryStatus.DRAFT });
    await story(b._id); await story(b._id);
    const first = await publicAuthors.getAuthorsList({ page: 1, limit: 1, sortBy: AuthorSortOption.STORIES } as never);
    const second = await publicAuthors.getAuthorsList({ page: 2, limit: 1, sortBy: AuthorSortOption.STORIES } as never);
    expect(first.items[0].slug).toBe('public'); expect(first.items[0].storyCount).toBe(2);
    expect(second.items[0].slug).toBe('inventory'); expect(second.items[0].storyCount).toBe(1);
    expect(first.pagination.totalItems).toBe(2);
  });

  it('preserves omitted application fields and clears explicitly emptied ones', async () => {
    const applicant = await user();
    const id = String(applicant._id);
    await expect(requestService.createRequest(id, { penName: 'QA Writer', bankAccountNumber: 'ABC' }))
      .rejects.toMatchObject({ status: 400 });
    const request = await requestService.createRequest(id, {
      penName: 'QA Writer', biography: 'abc', bankAccountNumber: '00123456', reason: 'Test',
    });
    await requestService.updatePendingOrRejectedRequest(id, { biography: 'xyz', bankAccountNumber: '' });
    expect(await requests.findById(request._id)).toMatchObject({
      biography: 'xyz', bankAccountNumber: null, reason: 'Test',
    });
  });

  it('009: bracket names register, update, approve and edit without becoming regular expressions', async () => {
    const applicant = await user();
    const request = await requestService.createRequest(String(applicant._id), { penName: 'A[' });
    await requestService.updatePendingOrRejectedRequest(String(applicant._id), { penName: 'A.+' });
    await requestService.reviewRequest(String(request._id), reviewer, { status: ReviewAction.APPROVED });
    await requestService.updateAuthorProfile(String(applicant._id), { penName: 'A[' });
    expect((await profiles.findOne({ userId: applicant._id }))!.penName).toBe('A[');
    const found = await requestService.findAllRequests({ page: 1, limit: 10, search: '[' } as never);
    expect(found.items).toHaveLength(0);
    expect((await requestService.findAllRequests({ page: 1, limit: 10, search: '.*' } as never)).items).toHaveLength(0);
  });

  it.each(['   ', 'a', 'a'.repeat(201)])('009: invalid pen name is rejected before a request is written', async (penName) => {
    const applicant = await user();
    await expect(requestService.createRequest(String(applicant._id), { penName })).rejects.toMatchObject({ status: 400 });
    expect(await requests.countDocuments({ userId: applicant._id })).toBe(0);
  });

  it('009: exact case-insensitive duplicates stay blocked without treating dots as wildcards', async () => {
    const author = await user(UserRole.AUTHOR);
    await profiles.create({ userId: author._id, penName: 'A.B', slug: 'ab' });
    const allowed = await user(), denied = await user();
    await expect(requestService.createRequest(String(allowed._id), { penName: 'AxB' })).resolves.toBeDefined();
    await expect(requestService.createRequest(String(denied._id), { penName: 'a.b' })).rejects.toMatchObject({ status: 400 });
  });

  it.each([
    { status: StoryStatus.DRAFT }, { status: StoryStatus.REJECTED },
    { visibility: StoryVisibility.PRIVATE }, { hiddenByModerator: true },
  ])('004: denies every public read/list/unlock path for unavailable story %j before any side effect', async (extra) => {
    const author = await user(UserRole.AUTHOR), reader = await user();
    const s = await story(author._id, extra), c = await chapter(s._id, { isFree: false, coinPrice: 10 });
    const unlockModel = { create: vi.fn() }, wallet = { getMyWallet: vi.fn() }, daily = { updateOne: vi.fn() };
    const service: ChaptersService = Reflect.construct(ChaptersService, [chapters, stories, daily, notify, unlockModel, wallet]);
    const attempts = [
      () => service.getChapterDetail(String(c._id)),
      () => service.getChapterByStorySlugAndNumber(s.slug, 1),
      () => service.getChaptersByStory(undefined, { storyId: String(s._id) } as never),
      () => service.getChaptersBySlug(s.slug),
      () => service.checkChapterUnlockStatus(String(c._id)),
      () => service.unlockChapter(String(reader._id), String(c._id)),
    ];
    for (const run of attempts) await expect(run()).rejects.toMatchObject({ status: 404 });
    expect(daily.updateOne).not.toHaveBeenCalled(); expect(wallet.getMyWallet).not.toHaveBeenCalled();
    expect(unlockModel.create).not.toHaveBeenCalled();
    expect((await chapters.findById(c._id))!.viewCount).toBe(0);
    for (const [id, role] of [[String(author._id), UserRole.AUTHOR], [String(reader._id), UserRole.ADMIN], [String(reader._id), UserRole.MANAGER]]) {
      expect((await service.getChapterDetail(String(c._id), id, role)).content).toBe('Nội dung kiểm tra');
    }
  });

  it('004: public free and paid/unlocked chapter access still follows existing purchase rules', async () => {
    const author = await user(UserRole.AUTHOR), reader = await user();
    const s = await story(author._id), c = await chapter(s._id);
    const unlocks = { findOne: vi.fn().mockReturnValue({ select: () => ({ lean: async () => ({ _id: new Types.ObjectId() }) }) }) };
    const service: ChaptersService = Reflect.construct(ChaptersService, [chapters, stories, {}, notify, unlocks]);
    expect((await service.getChapterDetail(String(c._id))).content).toBe('Nội dung kiểm tra');
    await chapters.updateOne({ _id: c._id }, { $set: { isFree: false, coinPrice: 10 } });
    expect((await service.getChapterDetail(String(c._id))).content).toBe('');
    expect((await service.getChapterDetail(String(c._id), String(reader._id))).content).toBe('Nội dung kiểm tra');
  });

  it.each(['story', 'chapter'])('005: rejects draft approve/reject and a withdrawn pending %s without notification', async (kind) => {
    const author = await user(UserRole.AUTHOR), s = await story(author._id, { status: StoryStatus.DRAFT });
    const c = await chapter(s._id, { status: ChapterStatus.DRAFT });
    const model = (kind === 'story' ? stories : chapters) as typeof stories, id = kind === 'story' ? s._id : c._id;
    const service = kind === 'story'
      ? Reflect.construct(AdminStoriesService, [stories, users, profiles, notify]) as AdminStoriesService
      : Reflect.construct(AdminChaptersService, [chapters, stories, notify]) as AdminChaptersService;
    const approve = () => kind === 'story' ? (service as AdminStoriesService).approveStory(String(id), reviewer) : (service as AdminChaptersService).approveChapter(String(id), reviewer);
    const reject = () => kind === 'story' ? (service as AdminStoriesService).rejectStory(String(id), reviewer, { reason: 'Test' }) : (service as AdminChaptersService).rejectChapter(String(id), reviewer, { reason: 'Test' });
    await expect(approve()).rejects.toMatchObject({ status: 409 });
    await expect(reject()).rejects.toMatchObject({ status: 409 });
    await model.updateOne({ _id: id }, { $set: { status: 'PENDING_REVIEW' } });
    const originalFind = model.findById.bind(model);
    // Simulate a withdrawal after the moderator loaded the document but before save.
    const query = originalFind(id).select('+revisions');
    const loaded = await query;
    (service as unknown as { prepareModeration(doc: unknown): void }).prepareModeration(loaded);
    await model.updateOne({ _id: id }, { $set: { status: 'DRAFT' } });
    loaded!.status = 'PUBLISHED' as never;
    await expect((service as unknown as { saveModeration(doc: unknown): Promise<void> }).saveModeration(loaded)).rejects.toMatchObject({ status: 409 });
    expect((await model.findById(id))!.status).toBe('DRAFT');
    expect(notify.create).not.toHaveBeenCalled();
  });

  it.each(['story', 'chapter'])('005: still approves first pending %s publication', async (kind) => {
    const author = await user(UserRole.AUTHOR), s = await story(author._id, { status: kind === 'chapter' ? StoryStatus.PUBLISHED : StoryStatus.PENDING_REVIEW });
    const c = await chapter(s._id, { status: ChapterStatus.PENDING_REVIEW });
    if (kind === 'story') {
      const service: AdminStoriesService = Reflect.construct(AdminStoriesService, [stories, users, profiles, notify]);
      vi.spyOn(service, 'findById').mockResolvedValue({});
      await service.approveStory(String(s._id), reviewer);
      expect((await stories.findById(s._id))!.status).toBe('PUBLISHED');
    } else {
      const service: AdminChaptersService = Reflect.construct(AdminChaptersService, [chapters, stories, notify]);
      vi.spyOn(service, 'findById').mockResolvedValue({});
      await service.approveChapter(String(c._id), reviewer);
      expect((await chapters.findById(c._id))!.status).toBe('PUBLISHED');
    }
    expect(notify.create).toHaveBeenCalledTimes(1);
  });

  it.each(['story', 'chapter'])('005: rejecting a pending %s revision keeps the published version', async (kind) => {
    const author = await user(UserRole.AUTHOR);
    const s = await story(author._id, { revisions: [{ snapshot: { title: 'Pending title' }, status: 'PENDING_REVIEW' }] });
    const c = await chapter(s._id, { revisions: [{ snapshot: { title: 'Pending title', content: 'Pending content' }, status: 'PENDING_REVIEW' }] });
    if (kind === 'story') {
      const service: AdminStoriesService = Reflect.construct(AdminStoriesService, [stories, users, profiles, notify]);
      vi.spyOn(service, 'findById').mockResolvedValue({});
      await service.rejectStory(String(s._id), reviewer, { reason: 'QA rejected revision' });
      expect((await stories.findById(s._id))!.status).toBe('PUBLISHED');
      expect((await stories.findById(s._id))!.title).toBe('QA story');
    } else {
      const service: AdminChaptersService = Reflect.construct(AdminChaptersService, [chapters, stories, notify]);
      vi.spyOn(service, 'findById').mockResolvedValue({});
      await service.rejectChapter(String(c._id), reviewer, { reason: 'QA rejected revision' });
      expect((await chapters.findById(c._id))!.status).toBe('PUBLISHED');
      expect((await chapters.findById(c._id))!.content).toBe('Nội dung kiểm tra');
    }
  });

  it.each([
    ['story', 'approve'], ['story', 'reject'], ['chapter', 'approve'], ['chapter', 'reject'],
  ])('005: %s %s accepts stored legacy revisions without optional hydrated defaults', async (kind, action) => {
    const author = await user(UserRole.AUTHOR), s = await story(author._id);
    const c = await chapter(s._id);
    const model = (kind === 'story' ? stories : chapters) as typeof stories;
    const id = kind === 'story' ? s._id : c._id;
    // Bypass Mongoose only in this isolated test to represent pre-migration BSON.
    await model.collection.updateOne({ _id: id }, { $set: { revisions: [{
      _id: new Types.ObjectId(), status: 'PENDING_REVIEW',
      snapshot: { title: 'Legacy pending title', content: 'Legacy pending content' },
      createdAt: new Date(), updatedAt: new Date(),
    }] } });
    if (kind === 'story') {
      const service: AdminStoriesService = Reflect.construct(AdminStoriesService, [stories, users, profiles, notify]);
      vi.spyOn(service, 'findById').mockResolvedValue({});
      if (action === 'approve') await service.approveStory(String(id), reviewer);
      else await service.rejectStory(String(id), reviewer, { reason: 'QA legacy reject' });
    } else {
      const service: AdminChaptersService = Reflect.construct(AdminChaptersService, [chapters, stories, notify]);
      vi.spyOn(service, 'findById').mockResolvedValue({});
      if (action === 'approve') await service.approveChapter(String(id), reviewer);
      else await service.rejectChapter(String(id), reviewer, { reason: 'QA legacy reject' });
    }
    const saved = await model.findById(id).select('+revisions');
    expect(saved!.status).toBe('PUBLISHED');
    expect(saved!.revisions[0].status).toBe(action === 'approve' ? 'APPROVED' : 'REJECTED');
  });

  it.each(['story', 'chapter'])('005: first publication accepts an explicit null legacy revision list in %s', async (kind) => {
    const author = await user(UserRole.AUTHOR);
    const s = await story(author._id, { status: kind === 'chapter' ? StoryStatus.PUBLISHED : StoryStatus.PENDING_REVIEW });
    const c = await chapter(s._id, { status: ChapterStatus.PENDING_REVIEW });
    const model = (kind === 'story' ? stories : chapters) as typeof stories;
    const id = kind === 'story' ? s._id : c._id;
    await model.collection.updateOne({ _id: id }, { $set: { revisions: null } } as never);
    if (kind === 'story') {
      const service: AdminStoriesService = Reflect.construct(AdminStoriesService, [stories, users, profiles, notify]);
      vi.spyOn(service, 'findById').mockResolvedValue({});
      await service.approveStory(String(id), reviewer);
    } else {
      const service: AdminChaptersService = Reflect.construct(AdminChaptersService, [chapters, stories, notify]);
      vi.spyOn(service, 'findById').mockResolvedValue({});
      await service.approveChapter(String(id), reviewer);
    }
    const saved = await model.findById(id).select('+revisions');
    expect(saved!.status).toBe('PUBLISHED');
    expect(saved!.revisions[0].status).toBe('APPROVED');
  });
});
