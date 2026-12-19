import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RevisionStatus } from '../../../common/enums/revision-status.enum.js';
import { ChapterStatus } from '../schemas/chapter.schema.js';
import { AdminChaptersService } from './admin-chapters.service.js';

function createChainQuery(result: any) {
  const q: any = Promise.resolve(result);
  q.select = vi.fn().mockReturnValue(q);
  q.sort = vi.fn().mockReturnValue(q);
  q.populate = vi.fn().mockReturnValue(q);
  q.lean = vi.fn().mockReturnValue(q);
  q.exec = vi.fn().mockResolvedValue(result);
  return q;
}

describe('AdminChaptersService - Follower Release Notification Trigger', () => {
  let service: AdminChaptersService;
  let mockChapterModel: any;
  let mockStoryModel: any;
  let mockNotificationsService: any;
  let mockChapterReleaseService: any;

  const reviewerId = new Types.ObjectId('507f1f77bcf86cd799439001').toString();
  const authorId = new Types.ObjectId('507f1f77bcf86cd799439002');
  const storyId = new Types.ObjectId('507f1f77bcf86cd799439003');
  const chapterId = new Types.ObjectId('507f1f77bcf86cd799439004');

  function setupReset(revisions: unknown[], status = ChapterStatus.DRAFT) {
    const chapter = {
      _id: chapterId, storyId, chapterNumber: 1, title: 'QA_TEST_RESET',
      status, rejectReason: 'Previous rejection', revisions,
      save: vi.fn().mockResolvedValue(undefined),
    };
    mockChapterModel.findById.mockReturnValue(createChainQuery(chapter));
    mockStoryModel.findById.mockResolvedValue({ _id: storyId, authorId, title: 'QA_TEST_STORY', status: 'PUBLISHED', visibility: 'PUBLIC' });
    const stats = vi.spyOn(service as unknown as { updateStoryStats: (id: Types.ObjectId) => Promise<unknown> }, 'updateStoryStats').mockResolvedValue({ chapterCount: 0, wordCount: 0 });
    vi.spyOn(service, 'findById').mockResolvedValue(chapter);
    return { chapter, stats };
  }

  beforeEach(() => {
    mockChapterModel = {
      findById: vi.fn(),
      hydrate: vi.fn((document: unknown) => document),
      findOne: vi.fn(),
      find: vi.fn(),
      countDocuments: vi.fn(),
      bulkWrite: vi.fn().mockResolvedValue({}),
    };

    mockStoryModel = {
      findById: vi.fn(),
      updateOne: vi.fn().mockResolvedValue({}),
    };

    mockNotificationsService = {
      create: vi.fn().mockResolvedValue({}),
    };

    mockChapterReleaseService = {
      releaseAndNotifyStoryChapters: vi.fn().mockResolvedValue(2),
    };

    service = new AdminChaptersService(
      mockChapterModel,
      mockStoryModel,
      mockNotificationsService,
      mockChapterReleaseService,
    );
  });

  it('does not report success or notify when an approved chapter has no rejected revision to resubmit', async () => {
    const { chapter, stats } = setupReset([{ status: RevisionStatus.APPROVED }]);
    await expect(service.resetPendingChapter(String(chapterId), reviewerId)).rejects.toThrow('Không có bản chỉnh sửa bị từ chối');
    expect(chapter.status).toBe(ChapterStatus.DRAFT);
    expect(chapter.save).not.toHaveBeenCalled();
    expect(stats).not.toHaveBeenCalled();
    expect(mockNotificationsService.create).not.toHaveBeenCalled();
  });

  it('still returns a rejected revision to review without changing the published chapter', async () => {
    const rejected = { status: RevisionStatus.REJECTED, rejectReason: 'QA_TEST', updatedAt: new Date() };
    const { chapter } = setupReset([{ status: RevisionStatus.APPROVED }, rejected], ChapterStatus.PUBLISHED);
    await service.resetPendingChapter(String(chapterId), reviewerId);
    expect(rejected.status).toBe(RevisionStatus.PENDING_REVIEW);
    expect(rejected.rejectReason).toBeNull();
    expect(chapter.status).toBe(ChapterStatus.PUBLISHED);
    expect(chapter.save).toHaveBeenCalledOnce();
  });

  it('still returns a rejected initial chapter to review', async () => {
    const { chapter } = setupReset([], ChapterStatus.REJECTED);
    await service.resetPendingChapter(String(chapterId), reviewerId);
    expect(chapter.status).toBe(ChapterStatus.PENDING_REVIEW);
    expect(chapter.rejectReason).toBeNull();
  });

  it('duyệt bản chỉnh sửa (revision) KHÔNG kích hoạt thông báo chương mới tới người theo dõi', async () => {
    const chapterDoc: any = {
      _id: chapterId,
      storyId,
      chapterNumber: 1,
      title: 'Chương 1 cũ',
      content: 'Nội dung cũ',
      isFree: false,
      coinPrice: 80,
      requirePreviousChapter: false,
      status: ChapterStatus.PUBLISHED,
      scheduledAt: new Date('2026-11-01T10:00:00.000Z'),
      revisions: [
        {
          _id: new Types.ObjectId(),
          status: RevisionStatus.PENDING_REVIEW,
          snapshot: {
            title: 'Chương 1 đã sửa chính tả',
            content: 'Nội dung mới đã sửa',
            isFree: true,
            coinPrice: 0,
            requirePreviousChapter: true,
          },
        },
      ],
      save: vi.fn().mockResolvedValue(true),
    };

    mockChapterModel.findById = vi
      .fn()
      .mockImplementationOnce(() => ({
        select: vi.fn().mockReturnValue({ lean: async () => chapterDoc }),
      }))
      .mockImplementationOnce(() => createChainQuery(chapterDoc));

    mockStoryModel.findById.mockResolvedValue({
      _id: storyId,
      title: 'Truyện Kiểm Thử',
      status: 'PUBLISHED', visibility: 'PUBLIC',
      authorId,
    });

    // updateStoryStats
    mockChapterModel.findOne.mockReturnValue(createChainQuery(null));
    mockChapterModel.find.mockReturnValue(
      createChainQuery([{ _id: chapterId, wordCount: 5 }]),
    );

    const pendingSnapshot = chapterDoc.revisions[0].snapshot;
    await service.approveChapter(chapterId.toString(), reviewerId);

    expect(chapterDoc.isFree).toBe(false);
    expect(chapterDoc.coinPrice).toBe(80);
    expect(chapterDoc.requirePreviousChapter).toBe(false);
    expect(pendingSnapshot.requirePreviousChapter).toBe(false);
    expect(chapterDoc.notifyFollowersPending).toBeUndefined();
    expect(
      mockChapterReleaseService.releaseAndNotifyStoryChapters,
    ).not.toHaveBeenCalled();
  });

  it('duyệt chương mới đặt notifyFollowersPending = true và gọi ChapterReleaseService', async () => {
    const chapterDoc: any = {
      _id: chapterId,
      storyId,
      chapterNumber: 1,
      title: 'Chương 1 mới',
      content: 'Nội dung chương một có nhiều từ ngữ phong phú.',
      isFree: true,
      coinPrice: 0,
      requirePreviousChapter: false,
      status: ChapterStatus.PENDING_REVIEW,
      scheduledAt: null,
      followerNotifiedAt: null,
      notifyFollowersPending: false,
      revisions: [],
      save: vi.fn().mockResolvedValue(true),
    };

    mockChapterModel.findById = vi
      .fn()
      .mockImplementationOnce(() => ({
        select: vi.fn().mockReturnValue({ lean: async () => chapterDoc }),
      }))
      .mockImplementationOnce(() => createChainQuery(chapterDoc));

    mockStoryModel.findById.mockResolvedValue({
      _id: storyId,
      title: 'Truyện Mới Duyệt',
      status: 'PUBLISHED', visibility: 'PUBLIC',
      authorId,
    });

    // check chương trước đó
    mockChapterModel.findOne
      .mockReturnValueOnce(createChainQuery(null))
      .mockReturnValueOnce(createChainQuery(null)); // updateStoryStats

    mockChapterModel.countDocuments.mockResolvedValue(0);
    mockChapterModel.find.mockReturnValue(
      createChainQuery([{ _id: chapterId, wordCount: 10 }]),
    );

    await service.approveChapter(chapterId.toString(), reviewerId);

    expect(chapterDoc.notifyFollowersPending).toBe(true);
    expect(chapterDoc.save).toHaveBeenCalled();
    expect(
      mockChapterReleaseService.releaseAndNotifyStoryChapters,
    ).toHaveBeenCalledWith(
      storyId,
      expect.objectContaining({ bumpStoryUpdatedAt: true }),
    );
  });
});
