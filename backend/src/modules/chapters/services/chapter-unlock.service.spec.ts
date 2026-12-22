import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UserRole } from '../../users/schemas/user.schema.js';
import { ChapterStatus } from '../schemas/chapter.schema.js';
import { ChaptersService } from './chapters.service.js';

function createChainQuery(result: any) {
  const q: any = {
    select: vi.fn().mockReturnThis(),
    sort: vi.fn().mockReturnThis(),
    skip: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    populate: vi.fn().mockReturnThis(),
    lean: vi.fn().mockImplementation(() => q),
    exec: vi.fn().mockResolvedValue(result),
    then: (resolve: any, reject: any) =>
      Promise.resolve(result).then(resolve, reject),
  };
  return q;
}

describe('ChaptersService - Task 1: Mua & Mở khóa chương bằng Xu', () => {
  let service: ChaptersService;
  let mockChapterModel: any;
  let mockStoryModel: any;
  let mockStoryDailyViewModel: any;
  let mockNotificationsService: any;
  let mockChapterUnlockModel: any;
  let mockWalletService: any;

  const storyId = new Types.ObjectId('507f1f77bcf86cd799439011');
  const authorId = new Types.ObjectId('507f1f77bcf86cd799439012');
  const readerId = new Types.ObjectId('507f1f77bcf86cd799439013');
  const chapter1Id = new Types.ObjectId('507f1f77bcf86cd799439021');
  const chapter2Id = new Types.ObjectId('507f1f77bcf86cd799439022');
  const unlockRecordId = new Types.ObjectId('507f1f77bcf86cd799439099');
  const session = { transaction: true };

  beforeEach(() => {
    mockChapterModel = {
      findById: vi.fn(),
      findOne: vi.fn(),
      find: vi.fn(),
      countDocuments: vi.fn(),
      updateOne: vi.fn().mockResolvedValue({}),
    };

    mockStoryModel = {
      findById: vi.fn(() => createChainQuery({ _id: storyId, authorId, status: 'PUBLISHED', visibility: 'PUBLIC' })),
      findOne: vi.fn(),
      updateOne: vi.fn().mockResolvedValue({}),
    };

    mockStoryDailyViewModel = {
      updateOne: vi.fn().mockResolvedValue({}),
    };

    mockNotificationsService = {
      notifyModerationToModerators: vi.fn(),
    };

    mockChapterUnlockModel = {
      db: { transaction: vi.fn(async (callback: (value: unknown) => unknown) => callback(session)) },
      findOne: vi.fn(),
      find: vi.fn().mockImplementation(() => createChainQuery([])),
      countDocuments: vi.fn(),
      aggregate: vi.fn(),
      create: vi.fn(),
      deleteOne: vi.fn().mockResolvedValue({ deletedCount: 1 }),
    };

    mockWalletService = {
      getMyWallet: vi.fn(),
      debit: vi.fn(),
      debitInSession: vi.fn(),
    };

    service = new ChaptersService(
      mockChapterModel,
      mockStoryModel,
      mockStoryDailyViewModel,
      mockNotificationsService,
      mockChapterUnlockModel,
      mockWalletService,
    );
  });

  it('mở khóa chương trả phí thành công, trừ đúng số Xu và trả về nội dung chương', async () => {
    const unlockedAt = new Date('2026-11-10T05:00:00.000Z');

    mockChapterModel.findById.mockResolvedValue({
      _id: chapter1Id,
      storyId,
      chapterNumber: 1,
      title: 'Chương 1 VIP',
      content: '<p>Nội dung chương VIP bí mật</p>',
      wordCount: 6,
      viewCount: 10,
      status: ChapterStatus.PUBLISHED,
      isFree: false,
      coinPrice: 20,
      requirePreviousChapter: false,
      scheduledAt: null,
    });

    mockStoryModel.findById.mockReturnValue(
      createChainQuery({
        _id: storyId,
        status: 'PUBLISHED',
        visibility: 'PUBLIC',
        authorId,
        title: 'Truyện Kiếm Hiệp',
      }),
    );

    // Không có chương trước chưa phát hành
    mockChapterModel.findOne.mockReturnValue(createChainQuery(null));
    // Chưa từng mở khóa trước đó
    mockChapterUnlockModel.findOne.mockReturnValue(createChainQuery(null));

    mockWalletService.getMyWallet.mockResolvedValue({
      userId: readerId.toString(),
      balance: 100,
      totalSpent: 0,
      createdAt: unlockedAt,
      updatedAt: unlockedAt,
    });

    mockChapterUnlockModel.create.mockResolvedValue([{
      _id: unlockRecordId,
      userId: readerId,
      chapterId: chapter1Id,
      coinPrice: 20,
      unlockedAt,
    }]);

    mockWalletService.debitInSession.mockResolvedValue({
      userId: readerId.toString(),
      balance: 80,
      totalSpent: 20,
      createdAt: unlockedAt,
      updatedAt: unlockedAt,
    });

    const result = await service.unlockChapter(
      readerId.toString(),
      chapter1Id.toString(),
      UserRole.USER,
    );

    expect(mockChapterUnlockModel.create).toHaveBeenCalledTimes(1);
    expect(mockChapterUnlockModel.create).toHaveBeenCalledWith(
      [expect.objectContaining({
        userId: readerId,
        chapterId: chapter1Id,
        coinPrice: 20,
      })], { session },
    );
    expect(mockWalletService.debitInSession).toHaveBeenCalledTimes(1);
    expect(mockWalletService.debitInSession).toHaveBeenCalledWith(
      readerId.toString(),
      20,
      session,
    );
    expect(result.wallet.balance).toBe(80);
    expect(result.wallet.totalSpent).toBe(20);
    expect(result.chapter.isUnlocked).toBe(true);
    expect(result.chapter.content).toContain('Nội dung chương VIP bí mật');
  });

  it('đảm bảo mỗi chương chỉ tính phí 1 lần: từ chối nếu người dùng đã mở khóa trước đó', async () => {
    mockChapterModel.findById.mockResolvedValue({
      _id: chapter1Id,
      storyId,
      chapterNumber: 1,
      title: 'Chương 1 VIP',
      content: '<p>Nội dung</p>',
      status: ChapterStatus.PUBLISHED,
      isFree: false,
      coinPrice: 20,
      requirePreviousChapter: false,
      scheduledAt: null,
    });

    mockStoryModel.findById.mockReturnValue(
      createChainQuery({ _id: storyId, authorId, status: 'PUBLISHED', visibility: 'PUBLIC' }),
    );
    mockChapterModel.findOne.mockReturnValue(createChainQuery(null));

    // Đã có bản ghi mở khóa trong DB
    mockChapterUnlockModel.findOne.mockReturnValue(
      createChainQuery({ _id: unlockRecordId }),
    );

    await expect(
      service.unlockChapter(
        readerId.toString(),
        chapter1Id.toString(),
        UserRole.USER,
      ),
    ).rejects.toThrow(ConflictException);

    expect(mockWalletService.debit).not.toHaveBeenCalled();
    expect(mockChapterUnlockModel.create).not.toHaveBeenCalled();
  });

  it('xử lý giao dịch đồng thời (Concurrency): 10 request cùng lúc chỉ trừ ví đúng 1 lần duy nhất', async () => {
    mockChapterModel.findById.mockResolvedValue({
      _id: chapter1Id,
      storyId,
      chapterNumber: 1,
      title: 'Chương 1 VIP',
      content: '<p>Nội dung</p>',
      status: ChapterStatus.PUBLISHED,
      isFree: false,
      coinPrice: 25,
      requirePreviousChapter: false,
      scheduledAt: null,
    });

    mockStoryModel.findById.mockReturnValue(
      createChainQuery({ _id: storyId, authorId, status: 'PUBLISHED', visibility: 'PUBLIC' }),
    );
    mockChapterModel.findOne.mockReturnValue(createChainQuery(null));
    mockChapterUnlockModel.findOne.mockReturnValue(createChainQuery(null));

    mockWalletService.getMyWallet.mockResolvedValue({
      userId: readerId.toString(),
      balance: 25,
      totalSpent: 0,
    });

    mockChapterUnlockModel.create.mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 20));
      return [{
        _id: unlockRecordId,
        userId: readerId,
        chapterId: chapter1Id,
        coinPrice: 25,
        unlockedAt: new Date(),
      }];
    });

    mockWalletService.debitInSession.mockResolvedValue({
      userId: readerId.toString(),
      balance: 0,
      totalSpent: 25,
    });

    // Bắn 10 request mua cùng 1 chương đồng thời
    const requests = Array.from({ length: 10 }, () =>
      service.unlockChapter(
        readerId.toString(),
        chapter1Id.toString(),
        UserRole.USER,
      ),
    );

    const results = await Promise.allSettled(requests);
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(9);
    expect(mockChapterUnlockModel.create).toHaveBeenCalledTimes(1);
    expect(mockWalletService.debitInSession).toHaveBeenCalledTimes(1);
  });

  it('xử lý trùng khóa Unique Index (E11000) từ DB khi đa tiến trình cạnh tranh: không trừ ví lần 2', async () => {
    mockChapterModel.findById.mockResolvedValue({
      _id: chapter1Id,
      storyId,
      chapterNumber: 1,
      title: 'Chương 1 VIP',
      content: '<p>Nội dung</p>',
      status: ChapterStatus.PUBLISHED,
      isFree: false,
      coinPrice: 15,
      requirePreviousChapter: false,
      scheduledAt: null,
    });

    mockStoryModel.findById.mockReturnValue(
      createChainQuery({ _id: storyId, authorId, status: 'PUBLISHED', visibility: 'PUBLIC' }),
    );
    mockChapterModel.findOne.mockReturnValue(createChainQuery(null));
    mockChapterUnlockModel.findOne.mockReturnValue(createChainQuery(null));

    mockWalletService.getMyWallet.mockResolvedValue({
      userId: readerId.toString(),
      balance: 50,
      totalSpent: 0,
    });

    // Giả lập MongoDB ném lỗi E11000 do Unique Index { userId: 1, chapterId: 1 }
    mockChapterUnlockModel.create.mockRejectedValue({ code: 11000 });

    await expect(
      service.unlockChapter(
        readerId.toString(),
        chapter1Id.toString(),
        UserRole.USER,
      ),
    ).rejects.toThrow(ConflictException);

    expect(mockWalletService.debit).not.toHaveBeenCalled();
  });

  it('hoàn tác (rollback) bản ghi chapter_unlocks nếu bước trừ ví nguyên tử thất bại', async () => {
    mockChapterModel.findById.mockResolvedValue({
      _id: chapter1Id,
      storyId,
      chapterNumber: 1,
      title: 'Chương 1 VIP',
      content: '<p>Nội dung</p>',
      status: ChapterStatus.PUBLISHED,
      isFree: false,
      coinPrice: 30,
      requirePreviousChapter: false,
      scheduledAt: null,
    });

    mockStoryModel.findById.mockReturnValue(
      createChainQuery({ _id: storyId, authorId, status: 'PUBLISHED', visibility: 'PUBLIC' }),
    );
    mockChapterModel.findOne.mockReturnValue(createChainQuery(null));
    mockChapterUnlockModel.findOne.mockReturnValue(createChainQuery(null));

    mockWalletService.getMyWallet.mockResolvedValue({
      userId: readerId.toString(),
      balance: 30,
      totalSpent: 0,
    });

    mockChapterUnlockModel.create.mockResolvedValue([{
      _id: unlockRecordId,
      userId: readerId,
      chapterId: chapter1Id,
      coinPrice: 30,
      unlockedAt: new Date(),
    }]);

    // Giả lập ví bị giao dịch khác trừ mất ngay trước tích tắc debit
    mockWalletService.debitInSession.mockRejectedValue(
      new BadRequestException('Số dư không đủ'),
    );

    await expect(
      service.unlockChapter(
        readerId.toString(),
        chapter1Id.toString(),
        UserRole.USER,
      ),
    ).rejects.toThrow(BadRequestException);

    expect(mockChapterUnlockModel.db.transaction).toHaveBeenCalledTimes(1);
    expect(mockChapterUnlockModel.deleteOne).not.toHaveBeenCalled();
  });

  it('chặn mở khóa nếu chương bật requirePreviousChapter mà chương trả phí gần nhất chưa mở khóa', async () => {
    mockChapterModel.findById.mockResolvedValue({
      _id: chapter2Id,
      storyId,
      chapterNumber: 2,
      title: 'Chương 2 VIP',
      content: '<p>Nội dung chương 2</p>',
      status: ChapterStatus.PUBLISHED,
      isFree: false,
      coinPrice: 20,
      requirePreviousChapter: true,
      scheduledAt: null,
    });

    mockStoryModel.findById.mockReturnValue(
      createChainQuery({ _id: storyId, authorId, status: 'PUBLISHED', visibility: 'PUBLIC' }),
    );

    // Lần 1: unreleasedPrev = null; Lần 2: prevChapter = Chương 1 trả phí
    mockChapterModel.findOne
      .mockReturnValueOnce(createChainQuery(null))
      .mockReturnValueOnce(
        createChainQuery({
          _id: chapter1Id,
          chapterNumber: 1,
          title: 'Chương 1 VIP',
          isFree: false,
          coinPrice: 15,
        }),
      );

    // Chưa mở khóa Chương 1
    mockChapterUnlockModel.findOne.mockReturnValue(createChainQuery(null));

    await expect(
      service.unlockChapter(
        readerId.toString(),
        chapter2Id.toString(),
        UserRole.USER,
      ),
    ).rejects.toThrow(BadRequestException);

    expect(mockWalletService.debit).not.toHaveBeenCalled();
  });

  it.each([
    { previous: 2, unlocked: false, required: true, blocked: true },
    { previous: 2, unlocked: true, required: true, blocked: false },
    { previous: null, unlocked: false, required: true, blocked: false },
    { previous: 2, unlocked: false, required: false, blocked: false },
  ])('mua chương 4 sau chương 3 miễn phí: %o', async ({ previous, unlocked, required, blocked }) => {
    const id = new Types.ObjectId();
    mockChapterModel.findById.mockResolvedValue({
      _id: id, storyId, chapterNumber: 4, status: ChapterStatus.PUBLISHED,
      isFree: false, coinPrice: 20, requirePreviousChapter: required, content: 'Nội dung',
    });
    const nearest = createChainQuery(previous ? {
      _id: chapter2Id, chapterNumber: previous, title: 'Ngày trở về',
    } : null);
    mockChapterModel.findOne.mockReturnValueOnce(createChainQuery(null)).mockReturnValueOnce(nearest);
    mockChapterUnlockModel.findOne.mockImplementation(({ chapterId }: { chapterId: Types.ObjectId }) =>
      createChainQuery(unlocked && chapterId.equals(chapter2Id) ? { _id: unlockRecordId } : null),
    );
    mockWalletService.getMyWallet.mockResolvedValue({ balance: 100 });
    mockChapterUnlockModel.create.mockResolvedValue([{ _id: unlockRecordId, chapterId: id }]);
    mockWalletService.debitInSession.mockResolvedValue({ balance: 80 });

    const purchase = service.unlockChapter(readerId, String(id), UserRole.USER);
    if (blocked) {
      await expect(purchase).rejects.toThrow('Chương 2');
      expect(mockWalletService.debitInSession).not.toHaveBeenCalled();
      expect(mockChapterUnlockModel.create).not.toHaveBeenCalled();
    } else {
      await expect(purchase).resolves.toMatchObject({ chapter: { isUnlocked: true } });
      expect(mockWalletService.debitInSession).toHaveBeenCalledTimes(1);
    }
    if (required) {
      expect(mockChapterModel.findOne).toHaveBeenNthCalledWith(2, {
        storyId, chapterNumber: { $lt: 4 }, status: ChapterStatus.PUBLISHED,
        isFree: false, coinPrice: { $gt: 0 },
      });
      expect(nearest.sort).toHaveBeenCalledWith({ chapterNumber: -1 });
    } else {
      expect(mockChapterModel.findOne).toHaveBeenCalledTimes(1);
    }
  });

  it('ẩn nội dung chương trả phí trên API đọc chương khi độc giả chưa mở khóa', async () => {
    mockStoryModel.findOne.mockReturnValue(
      createChainQuery({
        _id: storyId,
        status: 'PUBLISHED',
        visibility: 'PUBLIC',
        title: 'Truyện VIP',
        slug: 'truyen-vip',
        authorId: { _id: authorId, displayName: 'Tác giả A' },
      }),
    );

    mockChapterModel.findOne
      // Tìm chương cần đọc
      .mockResolvedValueOnce({
        _id: chapter1Id,
        storyId,
        chapterNumber: 1,
        title: 'Chương 1 VIP',
        content: '<p>Nội dung trả phí không được lộ</p>',
        wordCount: 7,
        viewCount: 5,
        status: ChapterStatus.PUBLISHED,
        isFree: false,
        coinPrice: 20,
        requirePreviousChapter: false,
        scheduledAt: null,
      })
      // unreleasedPrev
      .mockReturnValueOnce(createChainQuery(null))
      // firstUnreleasedForNav
      .mockReturnValueOnce(createChainQuery(null))
      // prevChapter
      .mockReturnValueOnce(createChainQuery(null))
      // nextChapter
      .mockReturnValueOnce(createChainQuery(null));

    mockChapterModel.find.mockReturnValue(createChainQuery([]));
    // Chưa mở khóa
    mockChapterUnlockModel.findOne.mockReturnValue(createChainQuery(null));

    const data = await service.getChapterByStorySlugAndNumber(
      'truyen-vip',
      1,
      readerId,
      UserRole.USER,
    );

    expect(data.isUnlocked).toBe(false);
    expect(data.content).toBe('');
    expect(mockChapterModel.updateOne).not.toHaveBeenCalled();
  });

  it.each([
    [ChapterStatus.DRAFT, null],
    [ChapterStatus.HIDDEN, null],
    [ChapterStatus.PUBLISHED, new Date('2999-01-01')],
  ])('giữ giới hạn nav trước chương bị chặn (%s, %s)', async (status, scheduledAt) => {
    mockStoryModel.findOne.mockReturnValue(createChainQuery({
      _id: storyId, status: 'PUBLISHED', visibility: 'PUBLIC',
      title: 'Truyện test', slug: 'truyen-test',
      authorId: { _id: authorId, displayName: 'Tác giả' },
    }));
    mockChapterModel.findOne
      .mockReturnValueOnce(createChainQuery({
        _id: chapter1Id, storyId, chapterNumber: 1, status: ChapterStatus.PUBLISHED,
        isFree: true, content: 'Chương 1', viewCount: 0,
      }))
      .mockReturnValueOnce(createChainQuery(null))
      .mockReturnValueOnce(createChainQuery({ chapterNumber: 2, status, scheduledAt }))
      .mockReturnValueOnce(createChainQuery(null))
      .mockReturnValueOnce(createChainQuery(null));
    mockChapterModel.find.mockReturnValue(createChainQuery([]));

    const data = await service.getChapterByStorySlugAndNumber('truyen-test', 1);

    expect(mockChapterModel.findOne.mock.calls[4][0]).toMatchObject({
      chapterNumber: { $gt: 1, $lt: 2 },
    });
    expect(mockChapterModel.find.mock.calls[0][0]).toMatchObject({
      chapterNumber: { $lt: 2 },
    });
    expect(data.nextChapter).toBeNull();
    expect(data.story.authorId).toBe(authorId.toString());
  });

  it('lấy danh sách ID các chương đã mua cho user (getPurchasedChapterIds)', async () => {
    mockChapterUnlockModel.aggregate.mockResolvedValue(
      [
        { chapterId: chapter1Id },
        { chapterId: chapter2Id },
      ],
    );

    const result = await service.getPurchasedChapterIds(readerId);
    expect(result.total).toBe(2);
    expect(result.purchasedChapterIds).toContain(chapter1Id.toString());
    expect(result.purchasedChapterIds).toContain(chapter2Id.toString());
    expect(mockChapterUnlockModel.aggregate).toHaveBeenCalledWith(expect.arrayContaining([
      { $match: { 'story.status': 'PUBLISHED', 'story.visibility': 'PUBLIC', 'story.hiddenByModerator': { $ne: true } } },
    ]));
  });

  it('kiểm tra trạng thái mở khóa chương (checkChapterUnlockStatus)', async () => {
    mockChapterModel.findOne.mockReturnValue(createChainQuery(null));
    // 1. Chương miễn phí -> luôn isUnlocked: true
    mockChapterModel.findById.mockReturnValueOnce(
      createChainQuery({
        _id: chapter1Id,
        chapterNumber: 1,
        status: 'PUBLISHED',
        storyId,
        isFree: true,
        coinPrice: 0,
        requirePreviousChapter: false,
      }),
    );
    const freeRes = await service.checkChapterUnlockStatus(chapter1Id.toString(), readerId);
    expect(freeRes.isUnlocked).toBe(true);
    expect(freeRes.isFree).toBe(true);

    // 2. Chương trả phí, tác giả sở hữu -> isUnlocked: true
    mockChapterModel.findById.mockReturnValueOnce(
      createChainQuery({
        _id: chapter2Id,
        chapterNumber: 2,
        status: 'PUBLISHED',
        storyId,
        isFree: false,
        coinPrice: 15,
        requirePreviousChapter: false,
      }),
    );
    mockStoryModel.findById.mockReturnValueOnce(
      createChainQuery({
        _id: storyId,
        status: 'PUBLISHED',
        visibility: 'PUBLIC',
        authorId,
      }),
    );
    const authorRes = await service.checkChapterUnlockStatus(chapter2Id.toString(), authorId);
    expect(authorRes.isUnlocked).toBe(true);

    // 3. Chương trả phí, độc giả đã mua -> isUnlocked: true
    mockChapterModel.findById.mockReturnValueOnce(
      createChainQuery({
        _id: chapter2Id,
        chapterNumber: 2,
        status: 'PUBLISHED',
        storyId,
        isFree: false,
        coinPrice: 15,
        requirePreviousChapter: false,
      }),
    );
    mockStoryModel.findById.mockReturnValueOnce(
      createChainQuery({
        _id: storyId,
        status: 'PUBLISHED',
        visibility: 'PUBLIC',
        authorId,
      }),
    );
    mockChapterUnlockModel.findOne.mockReturnValueOnce(
      createChainQuery({
        unlockedAt: new Date('2026-11-10T12:00:00.000Z'),
        coinPrice: 15,
      }),
    );
    const unlockedRes = await service.checkChapterUnlockStatus(chapter2Id.toString(), readerId);
    expect(unlockedRes.isUnlocked).toBe(true);
    expect(unlockedRes.unlockedAt).toBeDefined();

    // 4. Chương trả phí, độc giả chưa mua -> isUnlocked: false
    mockChapterModel.findById.mockReturnValueOnce(
      createChainQuery({
        _id: chapter2Id,
        chapterNumber: 2,
        status: 'PUBLISHED',
        storyId,
        isFree: false,
        coinPrice: 15,
        requirePreviousChapter: false,
      }),
    );
    mockStoryModel.findById.mockReturnValueOnce(
      createChainQuery({
        _id: storyId,
        status: 'PUBLISHED',
        visibility: 'PUBLIC',
        authorId,
      }),
    );
    mockChapterUnlockModel.findOne.mockReturnValueOnce(createChainQuery(null));
    const lockedRes = await service.checkChapterUnlockStatus(chapter2Id.toString(), readerId);
    expect(lockedRes.isUnlocked).toBe(false);
  });

  it('lấy lịch sử mua chương của người dùng kèm phân trang và thống kê (getChapterPurchaseHistory)', async () => {
    mockChapterUnlockModel.countDocuments.mockResolvedValue(1);
    mockChapterUnlockModel.find.mockReturnValue(
      createChainQuery([
        {
          _id: unlockRecordId,
          coinPrice: 20,
          unlockedAt: new Date('2026-11-10T08:00:00.000Z'),
          chapterId: {
            _id: chapter1Id,
            chapterNumber: 1,
            title: 'Chương 1 VIP',
            coinPrice: 20,
            isFree: false,
            storyId: {
              _id: storyId,
        status: 'PUBLISHED',
        visibility: 'PUBLIC',
              title: 'Truyện Thần Thoại',
              slug: 'truyen-than-thoai',
              coverUrl: 'https://example.com/cover.jpg',
              authorId: {
                displayName: 'Tác giả VIP',
              },
            },
          },
        },
      ]),
    );
    mockChapterUnlockModel.aggregate.mockResolvedValue([
      { totalUnlocked: 1, totalCoinsSpent: 20 },
    ]);

    const history = await service.getChapterPurchaseHistory(readerId, { page: 1, limit: 10 });
    expect(history.total).toBe(1);
    expect(history.items).toHaveLength(1);
    expect(history.items[0].coinPrice).toBe(20);
    expect(history.items[0].chapter?.title).toBe('Chương 1 VIP');
    expect(history.items[0].story?.title).toBe('Truyện Thần Thoại');
    expect(history.summary.totalUnlocked).toBe(1);
    expect(history.summary.totalCoinsSpent).toBe(20);
  });

  it('lấy danh sách chương theo slug kèm đồng bộ trạng thái isUnlocked (getChaptersBySlug)', async () => {
    mockStoryModel.findOne.mockReturnValue(
      createChainQuery({
        _id: storyId,
        status: 'PUBLISHED',
        visibility: 'PUBLIC',
        title: 'Truyện Hay',
        slug: 'truyen-hay',
        authorId,
      }),
    );
    mockChapterModel.findOne.mockReturnValue(createChainQuery(null));
    mockChapterModel.countDocuments.mockResolvedValue(2);
    mockChapterModel.find.mockReturnValue(
      createChainQuery([
        {
          _id: chapter1Id,
          chapterNumber: 1,
          title: 'Chương 1 Free',
          isFree: true,
          coinPrice: 0,
        },
        {
          _id: chapter2Id,
          chapterNumber: 2,
          title: 'Chương 2 VIP',
          isFree: false,
          coinPrice: 20,
        },
      ]),
    );
    // Reader đã mở khóa chapter2
    mockChapterUnlockModel.find.mockReturnValue(
      createChainQuery([{ chapterId: chapter2Id }]),
    );

    const res = await service.getChaptersBySlug('truyen-hay', { order: 'asc' }, readerId, UserRole.USER);
    expect(res.items).toHaveLength(2);
    expect(res.items[0].isUnlocked).toBe(true); // Free
    expect(res.items[1].isUnlocked).toBe(true); // Đã mua
  });
});

