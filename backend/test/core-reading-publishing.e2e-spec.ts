import { beforeAll, afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Types } from 'mongoose';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { isolatedApp } from './helpers/isolated-app.js';
import { StoriesService } from '../src/modules/stories/services/stories.service.js';
import { AdminStoriesService } from '../src/modules/stories/services/admin-stories.service.js';
import { ChaptersService } from '../src/modules/chapters/services/chapters.service.js';
import { AdminChaptersService } from '../src/modules/chapters/services/admin-chapters.service.js';
import { ReadingHistoryService } from '../src/modules/reading-history/services/reading-history.service.js';
import { AuthService } from '../src/modules/auth/services/auth.service.js';
import { MailService } from '../src/modules/mail/mail.service.js';
import { StoryVisibility } from '../src/modules/stories/schemas/story.schema.js';
import { QueryMyStoriesDto } from '../src/modules/stories/dto/query-my-stories.dto.js';
import { FilterStoriesDto } from '../src/modules/stories/dto/filter-stories.dto.js';
import { FollowsService } from '../src/modules/follows/services/follows.service.js';
import { FollowTargetType } from '../src/modules/follows/schemas/follow.schema.js';
import { QueryFollowedStoriesDto } from '../src/modules/follows/dto/query-follows.dto.js';
import { StoryRatingsService } from '../src/modules/story-ratings/services/story-ratings.service.js';
import { QueryRatingsDto } from '../src/modules/story-ratings/dto/query-ratings.dto.js';
import { NotificationsService } from '../src/modules/notifications/notifications.service.js';
import { NotificationType } from '../src/modules/notifications/schemas/notification.schema.js';
import { QueryNotificationsDto } from '../src/modules/notifications/dto/query-notifications.dto.js';
import { StoryAction } from '../src/modules/stories/dto/create-story.dto.js';
import { ChapterAction } from '../src/modules/chapters/dto/create-chapter.dto.js';
import { QueryReadingHistoryDto, ReadingHistorySortOption, ReadingStatusFilter } from '../src/modules/reading-history/dto/query-reading-history.dto.js';

describe('core publishing and reading with isolated persistence', () => {
  let fixture: Awaited<ReturnType<typeof isolatedApp>>;
  let stories: StoriesService;
  let adminStories: AdminStoriesService;
  let chapters: ChaptersService;
  let adminChapters: AdminChaptersService;
  let history: ReadingHistoryService;
  let author: Types.ObjectId;
  let reader: Types.ObjectId;
  let moderator: Types.ObjectId;
  beforeAll(async () => {
    fixture = await isolatedApp();
    stories = fixture.app.get(StoriesService);
    adminStories = fixture.app.get(AdminStoriesService);
    chapters = fixture.app.get(ChaptersService);
    adminChapters = fixture.app.get(AdminChaptersService);
    history = fixture.app.get(ReadingHistoryService);
  }, 120_000);
  afterAll(async () => { await fixture?.close(); });
  beforeEach(async () => {
    for (const collection of await fixture.db.db!.collections()) await collection.deleteMany({});
    author = new Types.ObjectId(); reader = new Types.ObjectId(); moderator = new Types.ObjectId();
    await fixture.db.model('User').create([
      { _id: author, email: 'qa-author@example.invalid', displayName: 'QA Author', role: 'AUTHOR', status: 'ACTIVE' },
      { _id: reader, email: 'qa-reader@example.invalid', displayName: 'QA Reader', role: 'USER', status: 'ACTIVE' },
      { _id: moderator, email: 'qa-manager@example.invalid', displayName: 'QA Manager', role: 'MANAGER', status: 'ACTIVE' },
    ]);
    await fixture.db.model('AuthorProfile').create({ userId: author, penName: 'QA Author', slug: 'qa-author', bankName: 'QA', bankAccountNumber: 'QA', bankAccountName: 'QA' });
  });
  const newStory = () => stories.createStory(author, { title: 'QA Hành trình ' + randomUUID(), action: StoryAction.SUBMIT });
  const historyQuery = (values: Partial<QueryReadingHistoryDto> = {}) => Object.assign(new QueryReadingHistoryDto(), values);
  async function published() {
    const story = await newStory();
    await adminStories.approveStory(String(story._id), String(moderator));
    return story;
  }
  const newChapter = (storyId: Types.ObjectId, number?: number, action = ChapterAction.SUBMIT) => chapters.createChapter(author, { storyId: String(storyId), chapterNumber: number, title: 'QA Chương', content: '<p>Một hai ba bốn năm.</p>', action });

  it('permanently deletes an empty unpublished story, checks ownership, and corrects author totals', async () => {
    const story = await newStory();
    await expect(stories.deleteMyStory(reader, String(story._id))).rejects.toThrow();
    expect(await fixture.db.model('Story').exists({ _id: story._id })).toBeTruthy();
    await stories.deleteMyStory(author, String(story._id));
    expect(await fixture.db.model('Story').exists({ _id: story._id })).toBeNull();
    expect((await fixture.db.model('AuthorProfile').findOne({ userId: author }))!.storyCount).toBe(0);
    await expect(adminStories.approveStory(String(story._id), String(moderator))).rejects.toThrow();
    await expect(newChapter(story._id)).rejects.toThrow();
    await request(fixture.app.getHttpServer()).delete(`/api/stories/my/${story._id}`).expect(401);
  });

  it('deletes an unpublished story together with draft and legacy pending chapters', async () => {
    const story = await newStory();
    const chapter = await newChapter(story._id, undefined, ChapterAction.DRAFT);
    await fixture.db.collection('chapters').insertOne({ storyId: story._id, chapterNumber: 2, title: 'Legacy pending', content: 'Pending text', status: 'PENDING_REVIEW' });
    await stories.deleteMyStory(author, String(story._id));
    expect(await fixture.db.model('Story').exists({ _id: story._id })).toBeNull();
    expect(await fixture.db.model('Chapter').exists({ _id: chapter._id })).toBeNull();
    expect(await fixture.db.collection('chapters').countDocuments({ storyId: story._id })).toBe(0);
  });

  it('serializes first approval against permanent deletion without resurrecting the story', async () => {
    const story = await newStory();
    const outcomes = await Promise.allSettled([
      stories.deleteMyStory(author, String(story._id)),
      adminStories.approveStory(String(story._id), String(moderator)),
    ]);
    expect(outcomes.filter((o) => o.status === 'fulfilled')).toHaveLength(1);
    const stored = await fixture.db.model('Story').findById(story._id);
    if (stored) expect(stored.status).toBe('PUBLISHED');
  });

  it('rolls back the story deletion if deleting its chapters fails', async () => {
    const story = await newStory();
    const chapter = await newChapter(story._id, undefined, ChapterAction.DRAFT);
    const failure = vi.spyOn(fixture.db.collection('chapters'), 'deleteMany').mockRejectedValueOnce(new Error('QA deletion failed'));
    try {
      await expect(stories.deleteMyStory(author, String(story._id))).rejects.toThrow('QA deletion failed');
    } finally { failure.mockRestore(); }
    expect(await fixture.db.model('Story').exists({ _id: story._id })).toBeTruthy();
    expect(await fixture.db.model('Chapter').exists({ _id: chapter._id })).toBeTruthy();
    expect((await fixture.db.model('AuthorProfile').findOne({ userId: author }))!.storyCount).toBe(1);
  });

  it('deletion concurrent with new draft creation leaves no orphan chapter', async () => {
    const story = await newStory();
    await newChapter(story._id, undefined, ChapterAction.DRAFT);
    const [deletion] = await Promise.allSettled([
      stories.deleteMyStory(author, String(story._id)),
      newChapter(story._id, undefined, ChapterAction.DRAFT),
    ]);
    expect(deletion.status).toBe('fulfilled');
    expect(await fixture.db.model('Story').exists({ _id: story._id })).toBeNull();
    expect(await fixture.db.collection('chapters').countDocuments({ storyId: story._id })).toBe(0);
  });

  it('refuses a legacy never-published story with a purchased chapter without deleting either record', async () => {
    const story = await newStory();
    const chapter = await newChapter(story._id, undefined, ChapterAction.DRAFT);
    await fixture.db.collection('chapter_unlocks').insertOne({ userId: reader, chapterId: chapter._id, coinPrice: 5 });
    await expect(stories.deleteMyStory(author, String(story._id))).rejects.toThrow('giao dịch mua');
    expect(await fixture.db.model('Story').exists({ _id: story._id })).toBeTruthy();
    expect(await fixture.db.model('Chapter').exists({ _id: chapter._id })).toBeTruthy();
    expect(await fixture.db.collection('chapter_unlocks').countDocuments()).toBe(1);
  });

  it('blocks every reader entry for PRIVATE stories, including purchased chapters, and restores access on PUBLIC', async () => {
    const story = await published();
    const chapter = await newChapter(story._id);
    await adminChapters.approveChapter(String(chapter._id), String(moderator));
    await fixture.db.collection('chapter_unlocks').insertOne({ userId: reader, chapterId: chapter._id, coinPrice: 5, unlockedAt: new Date() });
    await fixture.db.collection('chapters').updateOne({ _id: chapter._id }, { $set: { isFree: false, coinPrice: 5 } });
    const follows = fixture.app.get(FollowsService);
    const ratings = fixture.app.get(StoryRatingsService);
    const notifications = fixture.app.get(NotificationsService);
    await follows.follow(String(reader), FollowTargetType.STORY, String(story._id));
    await history.recordChapter(String(reader), String(chapter._id));
    await ratings.rateStory(String(reader), String(story._id), { rating: 5, review: 'QA review' });
    await fixture.db.collection('notifications').insertOne({ userId: reader, type: 'NEW_CHAPTER', title: story.title, message: 'QA chapter', storyId: story._id, chapterId: chapter._id, isRead: false });
    await fixture.db.collection('notifications').insertOne({ userId: reader, type: 'REPLY', title: story.title, message: 'QA reply', storyId: story._id, chapterId: chapter._id, isRead: false });
    await stories.updateMyStory(author, String(story._id), { visibility: StoryVisibility.PRIVATE });

    for (const userId of [undefined, reader]) {
      await expect(chapters.getChapterDetail(String(chapter._id), userId)).rejects.toThrow();
      await expect(chapters.getChaptersByStory(userId, { storyId: String(story._id) })).rejects.toThrow();
      await expect(chapters.checkChapterUnlockStatus(String(chapter._id), userId)).rejects.toThrow();
    }
    await request(fixture.app.getHttpServer()).get(`/api/chapters/story/${story.slug}/chapter/1`).expect(404);
    await expect(stories.getStoryBySlug(story.slug)).rejects.toThrow();
    await expect(chapters.unlockChapter(String(chapter._id), String(reader))).rejects.toThrow();
    await expect(history.findOneForStory(String(reader), String(story._id))).rejects.toThrow();
    await expect(history.recordChapter(String(reader), String(chapter._id))).rejects.toThrow();
    await expect(follows.follow(String(moderator), FollowTargetType.STORY, String(story._id))).rejects.toThrow();
    await expect(ratings.rateStory(String(reader), String(story._id), { rating: 1 })).rejects.toThrow();
    await expect(ratings.getStoryRatings(String(story._id), new QueryRatingsDto())).rejects.toThrow();
    await expect(ratings.getRatingSummary(String(story._id))).rejects.toThrow();
    expect((await stories.filterStories(new FilterStoriesDto())).pagination.totalItems).toBe(0);
    expect(await stories.getTopViews()).toEqual([]);
    expect((await history.findAllForUser(String(reader), historyQuery())).items).toEqual([]);
    expect((await follows.getFollowedStories(String(reader), new QueryFollowedStoriesDto())).items).toEqual([]);
    expect((await chapters.getPurchasedChapterIds(reader)).purchasedChapterIds).toEqual([]);
    expect((await notifications.findAllForUser(String(reader), new QueryNotificationsDto())).items).toEqual([]);
    expect(await notifications.countUnread(String(reader))).toEqual({ unreadCount: 0 });
    const pushed: unknown[] = [];
    const subscription = notifications.getNotificationStream(String(reader)).subscribe(event => pushed.push(event));
    try {
      const hiddenNotice = await notifications.create({ userId: String(reader), type: NotificationType.REPLY, title: story.title, message: 'QA hidden reply', storyId: String(story._id) });
      await new Promise(resolve => setImmediate(resolve));
      expect(pushed).toEqual([]);
      await expect(notifications.markOneAsRead(String(hiddenNotice._id), String(reader))).rejects.toThrow();
    } finally { subscription.unsubscribe(); }
    expect((await chapters.getChapterPurchaseHistory(reader, { search: story.title })).items).toEqual([]);
    const receipt = await chapters.getChapterPurchaseHistory(reader);
    expect(receipt.items[0]).toMatchObject({ coinPrice: 5, chapter: null, story: null });
    expect(receipt.summary.totalCoinsSpent).toBe(5);
    expect((await chapters.getChapterDetail(String(chapter._id), author)).title).toBe('QA Chương');
    expect(await fixture.db.collection('chapter_unlocks').countDocuments()).toBe(1);

    await stories.updateMyStory(author, String(story._id), { visibility: StoryVisibility.PUBLIC });
    expect((await chapters.getChapterDetail(String(chapter._id), reader)).isUnlocked).toBe(true);
    expect((await history.findAllForUser(String(reader), historyQuery())).items).toHaveLength(1);
    expect((await chapters.getPurchasedChapterIds(reader)).purchasedChapterIds).toContain(String(chapter._id));
    await expect(stories.deleteMyStory(author, String(story._id))).rejects.toThrow('đã từng xuất bản');
    await adminStories.unpublishStory(String(story._id), String(moderator));
    expect((await stories.getMyStories(author, new QueryMyStoriesDto())).items[0].hasBeenPublished).toBe(true);
    await expect(stories.deleteMyStory(author, String(story._id))).rejects.toThrow('đã từng xuất bản');
  });

  it('keeps drafts private, approves in order, and returns real reader content and navigation', async () => {
    const story = await newStory();
    await expect(stories.getStoryBySlug(story.slug)).rejects.toThrow();
    const first = await newChapter(story._id, undefined, ChapterAction.DRAFT);
    const second = await newChapter(story._id, undefined, ChapterAction.DRAFT);
    await adminStories.approveStory(String(story._id), String(moderator));
    await chapters.bulkSubmitChapters(author, [String(first._id), String(second._id)]);
    await adminChapters.approveChapter(String(first._id), String(moderator));
    await adminChapters.approveChapter(String(second._id), String(moderator));
    const response = await request(fixture.app.getHttpServer()).get(`/api/chapters/story/${story.slug}/chapter/1`).expect(200);
    expect(response.body.success).toBe(true);
    expect(JSON.stringify(response.body.data)).toContain('Một hai ba bốn năm.');
    expect((await chapters.getChaptersByStory(undefined, { storyId: String(story._id) })).items).toHaveLength(2);
    const detail = await chapters.getChapterDetail(String(first._id));
    expect(detail).toMatchObject({ title: 'QA Chương', isUnlocked: true, wordCount: 5 });
    const owned = await chapters.getChaptersByStory(author, { storyId: String(story._id), page: 1, limit: 1 });
    expect(owned.total).toBe(2); expect(owned.items).toHaveLength(1);
    expect(owned.stats).toMatchObject({ totalChapters: 2, published: 2, totalWords: 10 });
    expect(await chapters.getStoryChaptersStats(author, String(story._id))).toBeDefined();
  });

  it('rejects foreign authors, skipped numbers, oversized content, and invalid prices without saving', async () => {
    const story = await published();
    const dto = { storyId: String(story._id), title: 'QA', content: 'QA' };
    await expect(chapters.createChapter(reader, dto)).rejects.toThrow();
    await expect(chapters.createChapter(author, { ...dto, chapterNumber: 2 })).rejects.toThrow('Số thứ tự chương phải là 1');
    await expect(chapters.createChapter(author, { ...dto, content: 'từ '.repeat(3001) })).rejects.toThrow('3.000');
    await expect(chapters.createChapter(author, { ...dto, isFree: false, coinPrice: 0 })).rejects.toThrow();
    expect(await fixture.db.model('Chapter').countDocuments()).toBe(0);
    const free = await chapters.createChapter(author, { ...dto, isFree: true, coinPrice: 100, requirePreviousChapter: true });
    expect(free).toMatchObject({ coinPrice: 0, requirePreviousChapter: false, status: 'DRAFT' });
  });

  it('supports the 3000-word boundary and stops publication at the first unreleased chapter', async () => {
    const story = await published();
    const first = await chapters.createChapter(author, { storyId: String(story._id), title: 'QA', content: 'từ '.repeat(3000) });
    expect(first.wordCount).toBe(3000);
    const second = await newChapter(story._id, undefined, ChapterAction.DRAFT);
    await expect(chapters.updateChapter(author, String(second._id), { action: ChapterAction.SUBMIT })).rejects.toThrow('Chương 1');
    await expect(chapters.getChapterDetail(String(second._id))).rejects.toThrow();
    expect((await chapters.getChaptersByStory(undefined, { storyId: String(story._id) })).items).toEqual([]);
    await expect(chapters.getChapterDetail(String(first._id), reader)).rejects.toThrow();
    expect((await chapters.getChapterDetail(String(first._id), author)).content).toContain('từ');
  });

  it('backfills legacy word counts, excludes draft gaps, and ignores retired schedule dates', async () => {
    const story = await published();
    const secondId = new Types.ObjectId();
    await fixture.db.collection('chapters').insertMany([
      { storyId: story._id, chapterNumber: 1, title: 'QA Legacy', content: '<p>Một hai ba</p>', status: 'PUBLISHED', isFree: true },
      { _id: secondId, storyId: story._id, chapterNumber: 2, title: 'QA Pending', content: '<p>Bốn năm</p>', wordCount: 2, status: 'PENDING_REVIEW', isFree: true, revisions: [] },
      { storyId: story._id, chapterNumber: 3, title: 'QA Future', content: '<p>Sáu bảy tám</p>', wordCount: 3, status: 'PUBLISHED', isFree: true, scheduledAt: new Date('2099-01-01') },
    ]);
    await newChapter(story._id);
    expect((await fixture.db.model('Story').findById(story._id))!.stats).toMatchObject({ chapterCount: 1, wordCount: 3 });
    expect((await fixture.db.collection('chapters').findOne({ storyId: story._id, chapterNumber: 1 }))!.wordCount).toBe(3);
    await adminChapters.approveChapter(String(secondId), String(moderator));
    expect((await fixture.db.model('Story').findById(story._id))!.stats).toMatchObject({ chapterCount: 3, wordCount: 8 });
  });

  it('preserves content until chapter revision approval and keeps revision history', async () => {
    const story = await published();
    const chapter = await newChapter(story._id);
    await adminChapters.approveChapter(String(chapter._id), String(moderator));
    await chapters.updateChapter(author, String(chapter._id), { title: 'QA Bản sửa', content: '<p>Nội dung mới.</p>', action: ChapterAction.SUBMIT });
    expect((await chapters.getChapterDetail(String(chapter._id))).title).toBe('QA Chương');
    expect((await chapters.getChapterDetail(String(chapter._id), author)).pendingRevision.title).toBe('QA Bản sửa');
    await adminChapters.approveChapter(String(chapter._id), String(moderator));
    expect((await chapters.getChapterDetail(String(chapter._id))).title).toBe('QA Bản sửa');
    const history = await chapters.getChapterUpdatesHistory(String(chapter._id), author);
    const all = await chapters.getAllChapterUpdatesHistory(author, undefined, { storyId: String(story._id) });
    for (const entries of [history, all.items]) {
      expect(entries).toHaveLength(2);
      for (const entry of entries) {
        expect(entry.reviewerId).toMatchObject({ _id: moderator, displayName: 'QA Manager' });
        expect(entry.reviewerId.email).toBeUndefined();
        expect(entry.reviewedAt).toBeInstanceOf(Date);
      }
    }
  });

  it('reorders and deletes only drafts, retaining contiguous chapter numbers', async () => {
    const story = await published();
    const first = await newChapter(story._id, undefined, ChapterAction.DRAFT);
    const second = await newChapter(story._id, undefined, ChapterAction.DRAFT);
    await chapters.reorderChapters(author, String(story._id), { orders: [{ chapterId: String(first._id), chapterNumber: 2 }, { chapterId: String(second._id), chapterNumber: 1 }] });
    expect((await fixture.db.model('Chapter').findById(first._id))!.chapterNumber).toBe(2);
    await expect(chapters.reorderChapters(author, String(story._id), { orders: [] })).rejects.toThrow();
    await chapters.deleteChapter(author, String(second._id));
    expect((await fixture.db.model('Chapter').findById(first._id))!.chapterNumber).toBe(1);
    expect(await fixture.db.model('Chapter').countDocuments()).toBe(1);
  });

  it('deduplicates immediate rereads, groups actual log entries, and isolates readers', async () => {
    const story = await published();
    const first = await newChapter(story._id);
    const second = await newChapter(story._id);
    await adminChapters.approveChapter(String(first._id), String(moderator));
    await adminChapters.approveChapter(String(second._id), String(moderator));
    const saved = await history.recordChapter(String(reader), String(first._id));
    expect(saved.recorded).toBe(true);
    expect((await history.recordChapter(String(reader), String(first._id))).recorded).toBe(false);
    const detail = await history.findOneForStory(String(reader), String(story._id));
    expect(detail).toMatchObject({ chaptersReadCount: 1, totalChapters: 2, progressPercent: 50, readCount: 1 });
    expect(detail!.currentChapter!._id).toEqual(first._id);
    expect(await history.findOneForStory(String(author), String(story._id))).toBeNull();
    await history.recordChapter(String(reader), String(second._id));
    expect(await history.findOneForStory(String(reader), String(story._id))).toMatchObject({ progressPercent: 100, readCount: 2 });
    const all = await history.findAllForUser(String(reader), historyQuery({ sortBy: ReadingHistorySortOption.TITLE, status: ReadingStatusFilter.COMPLETED, search: 'QA' }));
    expect(all.items).toHaveLength(1);
    expect(all.items[0]).toMatchObject({ progressPercent: 100, readCount: 2 });
    expect(all.items[0].recentChapters).toHaveLength(2);
    expect((await history.findAllForUser(String(reader), historyQuery({ status: ReadingStatusFilter.READING }))).items).toEqual([]);
    expect((await history.findAllForUser(String(author), historyQuery())).items).toEqual([]);
  });

  it('handles missing chapters, malformed IDs, empty history, and unknown genres', async () => {
    await expect(history.recordChapter('bad', 'bad')).rejects.toThrow();
    await expect(history.recordChapter(String(reader), String(new Types.ObjectId()))).rejects.toThrow();
    await expect(history.findOneForStory(String(reader), 'bad')).rejects.toThrow();
    await expect(history.findOneForStory(String(reader), String(new Types.ObjectId()))).rejects.toThrow();
    expect((await history.findAllForUser(String(reader), historyQuery({ genre: 'unknown', page: 2, limit: 3 }))).items).toEqual([]);
    expect((await history.findAllForUser(String(reader), historyQuery({ genre: String(new Types.ObjectId()), sortBy: ReadingHistorySortOption.PROGRESS, from: '2020-01-01', to: '2030-01-01', minChapterNumber: 1 }))).items).toEqual([]);
    await request(fixture.app.getHttpServer()).get('/api/reading-history').expect(401);
    await request(fixture.app.getHttpServer()).get('/api/chapters/invalid').expect(400);
  });

  it('registers via OTP, rotates refresh tokens, and revokes the current session on logout', async () => {
    const auth = fixture.app.get(AuthService);
    const mail = fixture.app.get(MailService);
    const email = 'qa-session@example.invalid';
    const password = 'QA_password_123!';
    await auth.register({ email, password, displayName: 'QA Session' });
    await auth.resendOtp({ email });
    const otp = vi.spyOn(mail, 'sendResendOtp').mock.calls.at(-1)![1];
    const registered = await auth.verifyRegister({ email, otp });
    expect(registered.data.user).toMatchObject({ email, role: 'USER', status: 'ACTIVE' });
    const login = await auth.login({ email, password });
    expect(login.data.accessToken).toEqual(expect.any(String));
    const rotated = await auth.refreshToken({ refreshToken: login.data.refreshToken });
    expect(rotated.data.refreshToken).not.toBe(login.data.refreshToken);
    await expect(auth.refreshToken({ refreshToken: login.data.refreshToken })).rejects.toThrow();
    const user = await fixture.db.model('User').findOne({ email });
    await auth.logout(user, rotated.data.accessToken, { refreshToken: rotated.data.refreshToken });
    await expect(auth.refreshToken({ refreshToken: rotated.data.refreshToken })).rejects.toThrow();
    await request(fixture.app.getHttpServer()).get('/api/reading-history').set('Authorization', 'Bearer ' + rotated.data.accessToken).expect(401);
    await expect(auth.login({ email, password: 'wrong' })).rejects.toThrow();
    await expect(auth.login({ email: 'missing@example.invalid', password })).rejects.toThrow();
    await expect(auth.refreshToken({ refreshToken: '' })).rejects.toThrow();
    await expect(auth.refreshToken({ refreshToken: 'invalid' })).rejects.toThrow();
  });

  it('logs out all devices and preserves registration and mail-error responses', async () => {
    const auth = fixture.app.get(AuthService);
    const mail = fixture.app.get(MailService);
    const email = 'qa-all@example.invalid';
    const password = 'QA_password_123!';
    await auth.register({ email, password, displayName: 'QA All' });
    const otp = vi.spyOn(mail, 'sendRegisterOtp').mock.calls.at(-1)![2];
    await auth.verifyRegister({ email, otp });
    const first = await auth.login({ email, password });
    const second = await auth.login({ email, password });
    const user = await fixture.db.model('User').findOne({ email });
    await request(fixture.app.getHttpServer())
      .post('/api/auth/logout')
      .set('Authorization', 'Bearer ' + first.data.accessToken)
      .send({ allDevices: true, refreshToken: first.data.refreshToken })
      .expect(200);
    expect((await fixture.db.model('User').findById(user!._id))!.versionToken).toBe(1);
    for (const tokens of [first, second]) {
      await expect(auth.refreshToken({ refreshToken: tokens.data.refreshToken })).rejects.toThrow();
      await request(fixture.app.getHttpServer()).get('/api/reading-history').set('Authorization', 'Bearer ' + tokens.data.accessToken).expect(401);
    }
    await expect(auth.register({ email, password, displayName: 'QA' })).rejects.toThrow();
    await expect(auth.resendOtp({ email })).rejects.toThrow();
    await expect(auth.resendOtp({ email: 'missing@example.invalid' })).rejects.toThrow();
    vi.spyOn(mail, 'sendRegisterOtp').mockRejectedValueOnce(new Error('QA mail offline'));
    await expect(auth.register({ email: 'qa-mail-error@example.invalid', password, displayName: 'QA' })).rejects.toThrow();
    await expect(auth.verifyRegister({ email: 'qa-mail-error@example.invalid', otp: '123456' })).rejects.toThrow();
  });

  it('rejects banned users, expired persisted refresh credentials, and accounts without passwords', async () => {
    const auth = fixture.app.get(AuthService);
    const mail = fixture.app.get(MailService);
    const email = 'qa-expired@example.invalid';
    const password = 'QA_password_123!';
    await auth.register({ email, password, displayName: 'QA Expired' });
    await auth.verifyRegister({ email, otp: vi.spyOn(mail, 'sendRegisterOtp').mock.calls.at(-1)![2] });
    const login = await auth.login({ email, password });
    const user = await fixture.db.model('User').findOne({ email });
    await fixture.db.model('User').updateOne({ _id: user!._id }, { $set: { status: 'BANNED' } });
    await expect(auth.login({ email, password })).rejects.toThrow();
    await expect(auth.refreshToken({ refreshToken: login.data.refreshToken })).rejects.toThrow();
    await fixture.db.model('User').updateOne({ _id: user!._id }, { $set: { status: 'ACTIVE' } });
    await fixture.db.model('RefreshToken').updateMany({ userId: user!._id }, { $set: { expiresAt: new Date('2000-01-01') } });
    await expect(auth.refreshToken({ refreshToken: login.data.refreshToken })).rejects.toThrow();
    await fixture.db.model('User').updateOne({ _id: user!._id }, { $unset: { passwordHash: 1 } });
    await expect(auth.login({ email, password })).rejects.toThrow();
    await fixture.db.model('User').deleteOne({ _id: user!._id });
    await expect(auth.forgotPassword({ email })).rejects.toThrow();
  });
});
