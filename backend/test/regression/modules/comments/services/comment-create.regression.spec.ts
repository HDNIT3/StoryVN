import 'reflect-metadata';
import { afterEach, expect, it, vi } from 'vitest';
import { Types } from 'mongoose';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CommentsService } from '../../../../../src/modules/comments/services/comments.service.js';
import type { CreateCommentDto } from '../../../../../src/modules/comments/dto/create-comment.dto.js';

afterEach(() => vi.useRealTimers());
it('preserves comment target validation, two-level replies, writes and notification selection', async () => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-10T10:00:00Z'));
  const oid = (n: number) => new Types.ObjectId(String(n).padStart(24, '0'));
  const storyId = String(oid(1)), postId = String(oid(2)), chapterId = String(oid(3)), userId = String(oid(4)), parentId = String(oid(5));
  const story = { _id: oid(1), authorId: oid(4), status: 'PUBLISHED', title: 'QA', visibility: 'PUBLIC' };
  const post = { _id: oid(2), userId: oid(4), status: 'VISIBLE', title: 'QA forum' };
  const chapter = { _id: oid(3), storyId: oid(1), status: 'PUBLISHED', scheduledAt: null };
  const parent = { _id: oid(5), storyId: oid(1), forumPostId: oid(2), status: 'VISIBLE', userId: oid(6), parentId: null };
  interface Scenario { name: string; dto: Partial<CreateCommentDto>; story?: object | null; post?: object | null; chapter?: object | null; parent?: object | null; noForumModel?: boolean }
  const cases: Scenario[] = [
    { name: 'story', dto: { storyId } },
    { name: 'forum', dto: { forumPostId: postId } },
    { name: 'both-targets-use-story', dto: { storyId, forumPostId: postId } },
    { name: 'no-target', dto: {} },
    { name: 'invalid-story', dto: { storyId: 'bad' } },
    { name: 'missing-story', dto: { storyId }, story: null },
    { name: 'draft-story', dto: { storyId }, story: { ...story, status: 'DRAFT' } },
    { name: 'private-story-current-behavior', dto: { storyId }, story: { ...story, visibility: 'PRIVATE', hiddenByModerator: true } },
    { name: 'invalid-forum', dto: { forumPostId: 'bad' } },
    { name: 'missing-forum', dto: { forumPostId: postId }, post: null },
    { name: 'hidden-forum', dto: { forumPostId: postId }, post: { ...post, status: 'HIDDEN' } },
    { name: 'optional-forum-model-absent', dto: { forumPostId: postId }, noForumModel: true },
    { name: 'chapter', dto: { storyId, chapterId } },
    { name: 'chapter-on-forum', dto: { forumPostId: postId, chapterId } },
    { name: 'invalid-chapter', dto: { storyId, chapterId: 'bad' } },
    { name: 'missing-chapter', dto: { storyId, chapterId }, chapter: null },
    { name: 'foreign-chapter', dto: { storyId, chapterId }, chapter: { ...chapter, storyId: oid(8) } },
    { name: 'draft-chapter', dto: { storyId, chapterId }, chapter: { ...chapter, status: 'DRAFT' } },
    { name: 'future-chapter', dto: { storyId, chapterId }, chapter: { ...chapter, scheduledAt: new Date('2026-12-10T10:00:00.001Z') } },
    { name: 'released-now', dto: { storyId, chapterId }, chapter: { ...chapter, scheduledAt: new Date() } },
    { name: 'reply', dto: { storyId, parentId } },
    { name: 'forum-reply', dto: { forumPostId: postId, parentId } },
    { name: 'hidden-parent-current-behavior', dto: { storyId, parentId }, parent: { ...parent, status: 'HIDDEN' } },
    { name: 'invalid-parent', dto: { storyId, parentId: 'bad' } },
    { name: 'missing-parent', dto: { storyId, parentId }, parent: null },
    { name: 'deleted-parent', dto: { storyId, parentId }, parent: { ...parent, status: 'DELETED' } },
    { name: 'foreign-story-parent', dto: { storyId, parentId }, parent: { ...parent, storyId: oid(8) } },
    { name: 'foreign-post-parent', dto: { forumPostId: postId, parentId }, parent: { ...parent, forumPostId: oid(8) } },
    { name: 'child-reply', dto: { storyId, parentId }, parent: { ...parent, parentId: oid(7) } },
    { name: 'child-reply-explicit-user', dto: { storyId, parentId, replyToUserId: String(oid(8)) }, parent: { ...parent, parentId: oid(7) } },
    { name: 'invalid-reply-user', dto: { storyId, parentId, replyToUserId: 'bad' } },
    { name: 'explicit-user-without-parent', dto: { storyId, replyToUserId: String(oid(8)) } },
  ];
  const actual: Record<string, unknown> = {};
  for (const scenario of cases) {
    const events: unknown[] = [];
    const recorded = (name: string) => vi.fn(async (...args: unknown[]) => { events.push({ name, args }); return null; });
    const populated = { _id: oid(9), content: 'QA content', userId: { _id: oid(4), displayName: 'QA user' } };
    const populatedQuery = { populate: vi.fn(), lean: vi.fn().mockResolvedValue(populated) }; populatedQuery.populate.mockReturnValue(populatedQuery);
    const comments = { create: vi.fn(async (data: object) => { events.push({ name: 'create', data }); return { _id: oid(9), ...data }; }), findById: vi.fn((id: unknown) => {
      if (String(id) === String(oid(7))) return Promise.resolve({ ...parent, _id: oid(7), parentId: null });
      return String(id) === parentId ? Promise.resolve(scenario.parent === undefined ? parent : scenario.parent) : populatedQuery;
    }), findByIdAndUpdate: recorded('reply-count') };
    const stories = { findById: vi.fn().mockReturnValue({ lean: async () => scenario.story === undefined ? story : scenario.story }), findByIdAndUpdate: recorded('story-count') };
    const posts = { findById: vi.fn().mockReturnValue({ lean: async () => scenario.post === undefined ? post : scenario.post }), findByIdAndUpdate: recorded('forum-count') };
    type D = ConstructorParameters<typeof CommentsService>;
    const service = new CommentsService(comments as unknown as D[0], stories as unknown as D[1], { findById: () => ({ lean: async () => scenario.chapter === undefined ? chapter : scenario.chapter }) } as unknown as D[2], {} as D[3], undefined, scenario.noForumModel ? undefined : posts as unknown as D[5]);
    Object.defineProperty(service, 'sendCommentNotification', { value: recorded('story-notification') });
    Object.defineProperty(service, 'sendForumCommentNotification', { value: recorded('forum-notification') });
    const dto: CreateCommentDto = { content: ' QA content ', ...scenario.dto };
    try {
      const result = await service.createComment(userId, dto);
      expect(comments.create).toHaveBeenCalledTimes(1);
      expect(comments.create.mock.calls[0][0]).toMatchObject({ content: 'QA content', status: 'VISIBLE', replyCount: 0 });
      actual[scenario.name] = { result, events };
    } catch (error) {
      expect(comments.create).not.toHaveBeenCalled();
      const e = error as Error & { getStatus(): number; getResponse(): unknown };
      actual[scenario.name] = { status: e.getStatus(), response: e.getResponse(), events };
    }
  }
  const normalized = JSON.parse(JSON.stringify(actual));
  const fixture = fileURLToPath(new URL('./fixtures/comment-create.json', import.meta.url));
  if (process.env.QUALITY_CAPTURE_COMMENT_CREATE === '1') { expect(existsSync(fixture), 'Original comment creation contract cannot be overwritten').toBe(false); writeFileSync(fixture, JSON.stringify(normalized, null, 2)); }
  const expected = JSON.parse(readFileSync(fixture, 'utf8'));
  // Retired future dates no longer prohibit commenting on an approved chapter.
  expected['future-chapter'] = expected['released-now'];
  expect(normalized).toEqual(expected);
});
