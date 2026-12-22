import { describe, expect, it, vi } from 'vitest';
import { Types } from 'mongoose';
import { ReportsService } from '../../../../../src/modules/reports/services/reports.service.js';
import { ContentReportTargetType as Target } from '../../../../../src/modules/reports/schemas/content-report.schema.js';
import { AdminQueryReportsDto } from '../../../../../src/modules/reports/dto/reports.dto.js';

const userId = String(new Types.ObjectId());
const ids = { post: new Types.ObjectId(), story: new Types.ObjectId(), chapter: new Types.ObjectId(), comment: new Types.ObjectId() };
function query(value: unknown) {
  return { select: vi.fn().mockReturnThis(), populate: vi.fn().mockReturnThis(), sort: vi.fn().mockReturnThis(), skip: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(), lean: vi.fn().mockResolvedValue(value) };
}
function fixture(items: unknown[] = []) {
  const reports = { find: vi.fn(() => query(items)), countDocuments: vi.fn().mockResolvedValue(items.length), create: vi.fn().mockResolvedValue({}) };
  const posts = { findOne: vi.fn(() => query({ _id: ids.post })), exists: vi.fn().mockResolvedValue({}), find: vi.fn(() => query([{ _id: ids.post, title: 'Bài QA', slug: 'bai-qa' }])) };
  const stories = { findById: vi.fn(() => query({ title: 'QA' })), findOne: vi.fn(() => query({ _id: ids.story })), exists: vi.fn().mockResolvedValue({}), find: vi.fn(() => query([{ _id: ids.story, title: 'Truyện QA', slug: 'truyen-qa' }])) };
  const chapters = { findOne: vi.fn(() => query({ _id: ids.chapter })), exists: vi.fn().mockResolvedValue({}), find: vi.fn(() => query([{ _id: ids.chapter, title: 'Chương QA', chapterNumber: 3, storyId: { title: 'Truyện QA', slug: 'truyen-qa' } }])) };
  const comments = { findOne: vi.fn(() => query({ _id: ids.comment })), exists: vi.fn().mockResolvedValue({}), find: vi.fn(() => query([{ _id: ids.comment, content: 'QA bình luận', storyId: { title: 'Truyện QA', slug: 'truyen-qa' }, chapterId: { chapterNumber: 3 } }])) };
  const service = new ReportsService(reports as never, posts as never, stories as never, chapters as never, comments as never, {} as never);
  return { service, reports, posts, stories, chapters, comments };
}

describe('report URL resolution and display metadata', () => {
  it.each([
    [Target.STORY, 'https://example.invalid/truyen/Truyen%20Moi?tab=chapters#top', ids.story],
    [Target.STORY, '  /truyen/Truyen%20Moi?tab=chapters#top  ', ids.story],
    [Target.FORUM_POST, '/dien-dan/Bai%20Moi', ids.post],
    [Target.FORUM_POST, `/dien-dan/${String(ids.post)}`, ids.post],
    [Target.CHAPTER, '/truyen/Truyen%20Moi/chuong/003?tab=comments', ids.chapter],
    [Target.COMMENT, `/truyen/truyen-qa#comment-${String(ids.comment)}`, ids.comment],
    [Target.COMMENT, `/dien-dan/bai-qa?commentId=${String(ids.comment)}`, ids.comment],
  ] as const)('resolves %s URL %s to the same public report target', async (targetType, targetUrl, id) => {
    const f = fixture();
    expect(await f.service.submit(userId, { targetType, targetUrl, reason: ' QA lý do ' })).toEqual({ reported: true });
    expect(f.reports.create).toHaveBeenCalledWith(expect.objectContaining({ targetType, targetId: id, userId: new Types.ObjectId(userId), reason: 'QA lý do' }));
    if (targetType === Target.STORY || targetType === Target.CHAPTER) expect(f.stories.findOne).toHaveBeenCalledWith({ slug: 'truyen moi', status: 'PUBLISHED', visibility: 'PUBLIC' });
    if (targetType === Target.CHAPTER) expect(f.chapters.findOne).toHaveBeenCalledWith({ storyId: ids.story, chapterNumber: 3, status: 'PUBLISHED' });
    if (targetType === Target.FORUM_POST && !targetUrl.includes(String(ids.post))) expect(f.posts.findOne).toHaveBeenCalledWith({ slug: 'bai moi', status: 'VISIBLE' });
  });

  it.each([
    [Target.STORY, '   ', 400], [Target.STORY, '/', 400], [Target.FORUM_POST, '/', 400],
    [Target.CHAPTER, '/truyen/qa/chuong/not-a-number', 400], [Target.COMMENT, '/truyen/qa', 400],
  ] as const)('keeps invalid %s URL errors and never writes a report', async (targetType, targetUrl, status) => {
    const f = fixture();
    await expect(f.service.submit(userId, { targetType, targetUrl, reason: 'QA' })).rejects.toMatchObject({ status });
    expect(f.reports.create).not.toHaveBeenCalled();
  });

  it('preserves unavailable lookup and missing-story/chapter error responses', async () => {
    const f = fixture();
    f.stories.findOne.mockReturnValue(query(null));
    await expect(f.service.submit(userId, { targetType: Target.CHAPTER, targetUrl: '/truyen/qa/chuong/1', reason: 'QA' })).rejects.toThrow('Không tìm thấy truyện của chương này');
    f.stories.findOne.mockReturnValue(query({ _id: ids.story }));
    f.chapters.findOne.mockReturnValue(query(null));
    await expect(f.service.submit(userId, { targetType: Target.CHAPTER, targetUrl: '/truyen/qa/chuong/1', reason: 'QA' })).rejects.toThrow('Không tìm thấy chương truyện tương ứng');
    const service = new ReportsService(f.reports as never, { exists: f.posts.exists } as never, f.stories as never, {} as never, {} as never, {} as never);
    await expect(service.submit(userId, { targetType: Target.FORUM_POST, targetUrl: '/dien-dan/qa', reason: 'QA' })).rejects.toThrow('Report target not found');
    expect(f.reports.create).not.toHaveBeenCalled();
  });

  it('keeps encoded-path failures observable without creating a report', async () => {
    const f = fixture();
    await expect(f.service.submit(userId, { targetType: Target.STORY, targetUrl: '/truyen/%invalid', reason: 'QA' })).rejects.toBeInstanceOf(URIError);
    expect(f.reports.create).not.toHaveBeenCalled();
  });

  it('enriches all target types in order without mutating report fields', async () => {
    const items = [
      { _id: 'r1', targetType: Target.FORUM_POST, targetId: ids.post, reason: 'QA' },
      { _id: 'r2', targetType: Target.STORY, targetId: ids.story, reason: 'QA' },
      { _id: 'r3', targetType: Target.CHAPTER, targetId: ids.chapter, reason: 'QA' },
      { _id: 'r4', targetType: Target.COMMENT, targetId: ids.comment, reason: 'QA' },
      { _id: 'r5', targetType: Target.STORY, targetId: new Types.ObjectId(), reason: 'QA missing' },
    ];
    const f = fixture(items);
    const result = await f.service.list(new AdminQueryReportsDto());
    expect(result.items.map(item => item._id)).toEqual(['r1', 'r2', 'r3', 'r4', 'r5']);
    expect(result.items.map(item => item.targetMeta)).toEqual([
      { title: 'Bài QA', subtitle: 'Bài viết cộng đồng', url: '/dien-dan/bai-qa' },
      { title: 'Truyện QA', subtitle: 'Tác phẩm truyện', url: '/truyen/truyen-qa' },
      { title: 'Chương 3: Chương QA', subtitle: 'Truyện: Truyện QA', url: '/truyen/truyen-qa/chuong/3' },
      { title: '"QA bình luận"', subtitle: 'Tại truyện: Truyện QA', url: `/truyen/truyen-qa/chuong/3#comment-${String(ids.comment)}` },
      undefined,
    ]);
    expect(items.every(item => !('targetMeta' in item))).toBe(true);
  });

  it('preserves comment text truncation, forum fallback and missing relations', async () => {
    const item = { targetType: Target.COMMENT, targetId: ids.comment };
    const f = fixture([item]);
    f.comments.find.mockReturnValue(query([{ _id: ids.comment, content: 'x'.repeat(91), forumPostId: { _id: ids.post, title: 'Bài QA' } }]));
    let result = await f.service.list(new AdminQueryReportsDto());
    expect(result.items[0].targetMeta).toEqual({ title: '"' + 'x'.repeat(90) + '…"', subtitle: 'Tại bài viết: Bài QA', url: `/dien-dan/${String(ids.post)}#comment-${String(ids.comment)}` });
    f.comments.find.mockReturnValue(query([{ _id: ids.comment, content: '' }]));
    result = await f.service.list(new AdminQueryReportsDto());
    expect(result.items[0].targetMeta).toEqual({ title: 'Bình luận độc giả', subtitle: undefined, url: undefined });
  });
});
