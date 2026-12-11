import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { ErrorCode } from '../../../common/enums/error-code.enum.js';
import { RevisionStatus } from '../../../common/enums/revision-status.enum.js';
import { countChapterWords as countWords, chapterContentError } from '../chapter-writing.js';
import {
  getActiveRevision,
  hasRevisionWithStatus,
  toRevisionView,
  trimRevisions,
} from '../../../common/utils/revision.util.js';
import { NotificationsService } from '../../notifications/notifications.service.js';
import { UserRole } from '../../users/schemas/user.schema.js';
import {
  Story,
  StoryDocument,
  StoryStatus,
  StoryVisibility,
} from '../../stories/schemas/story.schema.js';
import {
  StoryDailyView,
  StoryDailyViewDocument,
} from '../../stories/schemas/story-daily-view.schema.js';
import { updateStoryChapterStats } from './chapter-release.service.js';
import { WalletService } from '../../wallet/services/wallet.service.js';
import {
  Chapter,
  ChapterDocument,
  ChapterStatus,
} from '../schemas/chapter.schema.js';
import {
  ChapterUnlock,
  ChapterUnlockDocument,
} from '../schemas/chapter-unlock.schema.js';
import { ChapterAction, CreateChapterDto } from '../dto/create-chapter.dto.js';
import { QueryChaptersDto } from '../dto/query-chapters.dto.js';
import { ReorderChaptersDto } from '../dto/reorder-chapters.dto.js';
import { UpdateChapterDto } from '../dto/update-chapter.dto.js';

function initialChapterPricing(dto: CreateChapterDto) {
  const isFree = dto.isFree ?? true;
  let coinPrice = dto.coinPrice ?? 0;
  let requirePreviousChapter = dto.requirePreviousChapter ?? false;

  if (!isFree) {
    if (!coinPrice || coinPrice <= 0) {
      throw new BadRequestException(ErrorCode.CHAPTER_COIN_INVALID);
    }
  } else {
    coinPrice = 0;
    requirePreviousChapter = false;
  }

  return { isFree, coinPrice, requirePreviousChapter };
}

@Injectable()
export class ChaptersService {
  private assertWritingContent(title: string, content: string): void {
    if (!title?.trim() || title.trim().length > 255) throw new BadRequestException("Tiêu đề chương phải từ 1 đến 255 ký tự");
    const error = chapterContentError(content);
    if (error) throw new BadRequestException(error);
  }

  private readonly inFlightUnlocks = new Set<string>();

  private assertStoryReadable(
    story: {
      authorId: unknown;
      status: StoryStatus;
      visibility: StoryVisibility;
      hiddenByModerator?: boolean;
    },
    userId?: string | Types.ObjectId,
    userRole?: string,
  ) {
    const author = story.authorId as {
      _id?: Types.ObjectId;
      toString(): string;
    };
    const ownerId = author?._id?.toString() ?? author?.toString();
    if (
      (userId && ownerId === userId.toString()) ||
      userRole === UserRole.ADMIN ||
      userRole === UserRole.MANAGER
    )
      return;
    if (
      story.status !== StoryStatus.PUBLISHED ||
      story.visibility !== StoryVisibility.PUBLIC ||
      story.hiddenByModerator
    ) {
      throw new NotFoundException(ErrorCode.STORY_NOT_FOUND);
    }
  }

  constructor(
    @InjectModel(Chapter.name)
    private readonly chapterModel: Model<ChapterDocument>,
    @InjectModel(Story.name)
    private readonly storyModel: Model<StoryDocument>,
    @InjectModel(StoryDailyView.name)
    private readonly storyDailyViewModel: Model<StoryDailyViewDocument>,
    private readonly notificationsService: NotificationsService,
    @Optional()
    @InjectModel(ChapterUnlock.name)
    private readonly chapterUnlockModel?: Model<ChapterUnlockDocument>,
    @Optional()
    private readonly walletService?: WalletService,
  ) {}

  /**
   * Lấy ngày hiện tại theo giờ Việt Nam, định dạng YYYY-MM-DD
   */
  private getTodayDateKey(): string {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  }

  /**
   * Helper kiểm tra quyền sở hữu truyện của tác giả
   */
  private async verifyStoryOwnership(
    userId: string | Types.ObjectId,
    storyId: string | Types.ObjectId,
    userRole?: string,
  ): Promise<StoryDocument> {
    if (!Types.ObjectId.isValid(storyId)) {
      throw new BadRequestException(ErrorCode.INVALID_OBJECT_ID);
    }

    const story = await this.storyModel.findById(storyId);
    if (!story) {
      throw new NotFoundException(ErrorCode.CHAPTER_STORY_NOT_FOUND);
    }

    const isOwner = story.authorId.toString() === userId.toString();
    const isAdmin = userRole === UserRole.ADMIN;

    if (!isOwner && !isAdmin) {
      throw new ForbiddenException(ErrorCode.CHAPTER_FORBIDDEN);
    }

    return story;
  }

  private async notifyChapterSubmitted(
    story: StoryDocument,
    chapter: ChapterDocument,
    actorId: string | Types.ObjectId,
    chapterTitle?: string,
  ): Promise<void> {
    await this.notificationsService.notifyModerationToModerators(
      'Chương mới chờ kiểm duyệt',
      `Chương ${chapter.chapterNumber}: "${chapterTitle || chapter.title}" của truyện "${story.title}" vừa được gửi duyệt và đang chờ kiểm duyệt.`,
      {
        storyId: story._id.toString(),
        chapterId: chapter._id.toString(),
        actorId: actorId.toString(),
      },
    );
  }

  /**
   * Helper cập nhật thống kê hiển thị cho độc giả trong Story:
   * - stats.chapterCount: số chương PUBLISHED đã được duyệt.
   * - stats.wordCount: tổng số từ của các chương đang hiển thị cho độc giả.
   * Đồng thời điền wordCount cho các chương cũ chưa từng được tính.
   */
  private async updateStoryStats(
    storyId: Types.ObjectId,
  ): Promise<{ chapterCount: number; wordCount: number }> {
    return updateStoryChapterStats(this.chapterModel, this.storyModel, storyId);
  }

  private countChapterWords(htmlContent: string): number {
    return countWords(htmlContent);
  }

  private cloneRevisionSnapshot(snapshot: any): Record<string, any> {
    const plain = snapshot?.toObject
      ? snapshot.toObject()
      : { ...(snapshot || {}) };
    delete plain._id;
    return plain;
  }

  private chapterHasOfficialVersion(chapter: ChapterDocument): boolean {
    return (
      chapter.status === ChapterStatus.PUBLISHED ||
      chapter.status === ChapterStatus.HIDDEN ||
      hasRevisionWithStatus(chapter.revisions, RevisionStatus.APPROVED)
    );
  }

  private buildChapterSnapshotFromDoc(
    chapter: ChapterDocument,
  ): Record<string, any> {
    return {
      title: chapter.title,
      content: chapter.content,
      isFree: chapter.isFree,
      coinPrice: chapter.coinPrice,
      requirePreviousChapter: chapter.requirePreviousChapter,
    };
  }

  private mergeChapterSnapshot(
    base: Record<string, any>,
    dto: UpdateChapterDto,
  ): Record<string, any> {
    const merged = {
      title: dto.title !== undefined ? dto.title.trim() : base.title,
      content: dto.content !== undefined ? dto.content : base.content,
      isFree: dto.isFree !== undefined ? dto.isFree : base.isFree,
      coinPrice: dto.coinPrice !== undefined ? dto.coinPrice : base.coinPrice,
      requirePreviousChapter:
        dto.requirePreviousChapter !== undefined
          ? dto.requirePreviousChapter
          : base.requirePreviousChapter,
    };

    if (merged.isFree) {
      merged.coinPrice = 0;
      merged.requirePreviousChapter = false;
    } else if (!merged.coinPrice || merged.coinPrice <= 0) {
      throw new BadRequestException(ErrorCode.CHAPTER_COIN_INVALID);
    }

    return merged;
  }

  /**
   * Chuyển revision nhúng thành object phẳng cho API (tương thích payload cũ).
   */
  private mapChapterRevision(revision: any, chapter: any): any {
    if (!revision) return null;
    const snapshot = revision.snapshot || {};
    return toRevisionView(revision, {
      chapterId: chapter._id,
      storyId: chapter.storyId,
      wordCount: countWords(snapshot.content || ''),
      reviewerId: revision.reviewerId ?? null,
      reviewedAt: revision.reviewedAt ?? null,
    });
  }

  private async buildChapterResponse(
    chapterId: Types.ObjectId | string,
  ): Promise<any> {
    const chapter: any = await this.chapterModel
      .findById(chapterId)
      .select('+revisions')
      .lean();

    if (!chapter) {
      throw new NotFoundException(ErrorCode.CHAPTER_NOT_FOUND);
    }

    const activeRevision = getActiveRevision(chapter.revisions);
    const pendingRevision = this.mapChapterRevision(activeRevision, chapter);
    delete chapter.revisions;

    return {
      ...chapter,
      pendingRevision,
    };
  }

  /**
   * UC-14 & UC-15: Tạo chương mới
   */
  async createChapter(
    userId: string | Types.ObjectId,
    dto: CreateChapterDto,
    userRole?: string,
  ): Promise<ChapterDocument> {
    const story = await this.verifyStoryOwnership(
      userId,
      dto.storyId,
      userRole,
    );

    this.assertWritingContent(dto.title, dto.content);

    // Nội dung đã được kiểm tra chung cho mọi thao tác lưu/gửi.
    const wordCount = this.countChapterWords(dto.content);

    // Xác định số thứ tự chương (chapterNumber) — bắt buộc liên tục, không nhảy cóc
    const highest = await this.chapterModel
      .findOne({ storyId: story._id })
      .sort({ chapterNumber: -1 })
      .select('chapterNumber')
      .lean();
    const nextValidNumber = (highest?.chapterNumber || 0) + 1;
    let chapterNumber = dto.chapterNumber;

    if (chapterNumber === undefined || chapterNumber === null) {
      chapterNumber = nextValidNumber;
    } else {
      if (chapterNumber !== nextValidNumber) {
        throw new BadRequestException(
          `Số thứ tự chương phải là ${nextValidNumber}. Không được nhảy cóc hoặc trùng lặp.`,
        );
      }
    }

    // Cấu hình xu (UC-15)
    const { isFree, coinPrice, requirePreviousChapter } =
      initialChapterPricing(dto);

    // Xác định trạng thái (UC-14)
    const action = dto.action || ChapterAction.DRAFT;
    const status =
      action === ChapterAction.SUBMIT
        ? ChapterStatus.PENDING_REVIEW
        : ChapterStatus.DRAFT;

    if (action === ChapterAction.SUBMIT) {
      await this.assertBulkChapterContinuity(String(story._id), [{ storyId: story._id, chapterNumber, status: ChapterStatus.DRAFT } as ChapterDocument]);
    }
    const chapter = new this.chapterModel({
      storyId: story._id,
      chapterNumber,
      title: dto.title.trim(),
      content: dto.content,
      wordCount,
      status,
      isFree,
      coinPrice,
      requirePreviousChapter,
      viewCount: 0,

    });

    const saved = await chapter.save();

    // Cập nhật stats.chapterCount + stats.wordCount trên truyện
    await this.updateStoryStats(story._id);

    if (status === ChapterStatus.PENDING_REVIEW) {
      await this.notifyChapterSubmitted(story, saved, userId);
    }

    return saved;
  }

  /**
   * UC-16: Lấy danh sách chương của một truyện
   */
  private async applyChapterListFilter(
    filter: Record<string, any>,
    storyId: Types.ObjectId,
    status: ChapterStatus | undefined,
    canManage: boolean,
  ): Promise<void> {
    // Nếu không phải tác giả truyện và không phải Quản lý, chỉ cho xem chương PUBLISHED và đã đến giờ phát hành liên tục
    if (!canManage) {
      const firstUnreleased = await this.chapterModel
        .findOne({
          storyId,
          $or: [
            { status: { $ne: ChapterStatus.PUBLISHED } },
          ],
        })
        .sort({ chapterNumber: 1 })
        .lean();

      filter.status = ChapterStatus.PUBLISHED;

      if (firstUnreleased) {
        filter.chapterNumber = { $lt: firstUnreleased.chapterNumber };
      }
    } else if (status) {
      // Với tác giả/quản lý: gộp cả bản sửa đang chờ duyệt / bị từ chối của
      // chương đã xuất bản để khớp với số liệu thống kê.
      if (status === ChapterStatus.PENDING_REVIEW) {
        filter.$or = [
          { status: ChapterStatus.PENDING_REVIEW },
          { 'revisions.status': RevisionStatus.PENDING_REVIEW },
        ];
      } else if (status === ChapterStatus.REJECTED) {
        filter.$or = [
          { status: ChapterStatus.REJECTED },
          { 'revisions.status': RevisionStatus.REJECTED },
        ];
      } else {
        filter.status = status;
      }
    }
  }

  async getChaptersByStory(
    userId?: string | Types.ObjectId,
    query?: QueryChaptersDto,
    userRole?: string,
  ) {
    if (!query?.storyId || !Types.ObjectId.isValid(query.storyId)) {
      throw new BadRequestException(ErrorCode.INVALID_OBJECT_ID);
    }

    const story = await this.storyModel.findById(query.storyId);
    if (!story) {
      throw new NotFoundException(ErrorCode.STORY_NOT_FOUND);
    }
    this.assertStoryReadable(story, userId, userRole);

    const isOwner = userId && story.authorId.toString() === userId.toString();
    const isAdminOrManager =
      userRole === UserRole.ADMIN || userRole === UserRole.MANAGER;

    const filter: Record<string, any> = {
      storyId: new Types.ObjectId(query.storyId),
    };

    await this.applyChapterListFilter(
      filter,
      story._id,
      query.status,
      Boolean(isOwner || isAdminOrManager),
    );

    const sortBy = query.sortBy || 'chapterNumber';
    const sortOrder = query.order === 'desc' ? -1 : 1;
    const sortObj: Record<string, any> = { [sortBy]: sortOrder };

    // Tổng số chương khớp filter
    const total = await this.chapterModel.countDocuments(filter);

    const canManage = isOwner || isAdminOrManager;

    let queryBuilder = this.chapterModel
      .find(filter)
      // Trừ nội dung khi lấy danh sách để tối ưu băng thông
      .select(canManage ? '-content +revisions' : '-content')
      .sort(sortObj);

    if (query.page && query.limit) {
      const skip = (query.page - 1) * query.limit;
      queryBuilder = queryBuilder.skip(skip).limit(query.limit);
    }

    const rawItems = await queryBuilder.lean().exec();
    let items: any[] = rawItems;

    // Thống kê nhanh cho tác giả nếu là chủ truyện
    let stats = null;
    if (canManage) {
      items = rawItems.map((item: any) => {
        const pendingRevision = this.mapChapterRevision(
          getActiveRevision(item.revisions),
          item,
        );
        delete item.revisions;
        return {
          ...item,
          pendingRevision,
        };
      });

      const allStoryChapters = await this.chapterModel
        .find({ storyId: story._id })
        .select('chapterNumber status viewCount wordCount isFree coinPrice')
        .lean();

      const blockedAt = allStoryChapters.filter(c => c.status !== ChapterStatus.PUBLISHED)
        .sort((a, b) => a.chapterNumber - b.chapterNumber)[0]?.chapterNumber;
      items = items.map(item => ({ ...item, waitingForChapter: blockedAt && blockedAt < item.chapterNumber ? blockedAt : null }));

      // Chương PUBLISHED/HIDDEN có bản chỉnh sửa chờ duyệt (không trùng với status PENDING_REVIEW)
      const pendingRevisionCount = await this.chapterModel.countDocuments({
        storyId: story._id,
        status: { $ne: ChapterStatus.PENDING_REVIEW },
        'revisions.status': RevisionStatus.PENDING_REVIEW,
      });

      stats = {
        totalChapters: allStoryChapters.length,
        published: allStoryChapters.filter(
          (c) => c.status === ChapterStatus.PUBLISHED,
        ).length,
        pending:
          allStoryChapters.filter(
            (c) => c.status === ChapterStatus.PENDING_REVIEW,
          ).length + pendingRevisionCount,
        draft: allStoryChapters.filter((c) => c.status === ChapterStatus.DRAFT)
          .length,
        rejected: allStoryChapters.filter(
          (c) => c.status === ChapterStatus.REJECTED,
        ).length,
        totalViews: allStoryChapters.reduce(
          (sum, c) => sum + (c.viewCount || 0),
          0,
        ),
        totalWords: allStoryChapters.reduce(
          (sum, c) => sum + (c.wordCount || 0),
          0,
        ),
      };
    }

    // Kiểm tra trạng thái mở khóa cho các chương trả phí
    let unlockedChapterIdSet = new Set<string>();
    if (this.chapterUnlockModel && userId && Types.ObjectId.isValid(userId)) {
      const chapterIds = items.map((c: any) => c._id);
      const unlocks = await this.chapterUnlockModel
        .find({
          userId: new Types.ObjectId(userId.toString()),
          chapterId: { $in: chapterIds },
        })
        .select('chapterId')
        .lean();
      unlockedChapterIdSet = new Set(
        unlocks.map((u: any) => u.chapterId.toString()),
      );
    }

    const mappedItems = items.map((item: any) => ({
      ...item,
      isUnlocked:
        canManage ||
        Boolean(item.isFree) ||
        unlockedChapterIdSet.has(item._id.toString()),
    }));

    return {
      items: mappedItems,
      total,
      page: query.page || 1,
      limit: query.limit || total,
      story: {
        _id: story._id,
        authorId: (story.authorId as any)?._id || story.authorId,
        title: story.title,
        slug: story.slug,
        status: story.status,
      },
      stats,
    };
  }

  /**
   * UC-16: Lấy chi tiết một chương truyện
   */
  private async assertChapterReleased(
    chapter: ChapterDocument,
    storyId: Types.ObjectId,
    canManage: boolean,
    chapterNumber: number,
  ): Promise<void> {
    // Nếu chương không phải PUBLISHED, cần quyền sở hữu hoặc Manager/Admin
    if (chapter.status !== ChapterStatus.PUBLISHED) {
      if (!canManage) {
        throw new ForbiddenException(ErrorCode.CHAPTER_FORBIDDEN);
      }
    }

    // Độc giả không được xem nếu bất kỳ chương trước đó chưa được phát hành tới độc giả
    if (!canManage) {
      const unreleasedPrev = await this.chapterModel
        .findOne({
          storyId,
          chapterNumber: { $lt: chapterNumber },
          $or: [
            { status: { $ne: ChapterStatus.PUBLISHED } },
          ],
        })
        .sort({ chapterNumber: 1 })
        .lean();

      if (unreleasedPrev) {
        throw new NotFoundException(
          `Chương này chưa thể xem vì Chương ${unreleasedPrev.chapterNumber} trước đó chưa được phát hành.`,
        );
      }
    }
  }

  async getChapterDetail(
    chapterId: string,
    userId?: string | Types.ObjectId,
    userRole?: string,
  ): Promise<any> {
    if (!Types.ObjectId.isValid(chapterId)) {
      throw new BadRequestException(ErrorCode.INVALID_OBJECT_ID);
    }

    const chapter = await this.chapterModel.findById(chapterId);
    if (!chapter) {
      throw new NotFoundException(ErrorCode.CHAPTER_NOT_FOUND);
    }

    const story = await this.storyModel.findById(chapter.storyId);
    if (!story) {
      throw new NotFoundException(ErrorCode.STORY_NOT_FOUND);
    }
    this.assertStoryReadable(story, userId, userRole);

    const isOwner = userId && story.authorId.toString() === userId.toString();
    const isAdminOrManager =
      userRole === UserRole.ADMIN || userRole === UserRole.MANAGER;

    await this.assertChapterReleased(
      chapter,
      story._id,
      Boolean(isOwner || isAdminOrManager),
      chapter.chapterNumber,
    );

    const chapterObj: any = chapter.toObject();
    chapterObj.wordCount = this.countChapterWords(chapterObj.content);

    // Kiểm tra trạng thái mở khóa đối với chương trả phí
    if (
      !chapter.isFree &&
      chapter.coinPrice > 0 &&
      !isOwner &&
      !isAdminOrManager
    ) {
      const unlocked = await this.isChapterUnlockedByUser(chapter._id, userId);
      chapterObj.isUnlocked = unlocked;
      if (!unlocked) {
        chapterObj.content = '';
      }
    } else {
      chapterObj.isUnlocked = true;
    }

    // Nếu là tác giả hoặc quản trị viên, đính kèm bản chỉnh sửa đang mở (nếu có)
    if (isOwner || isAdminOrManager) {
      const withRevisions: any = await this.chapterModel
        .findById(chapter._id)
        .select('+revisions')
        .lean();

      chapterObj.pendingRevision = this.mapChapterRevision(
        getActiveRevision(withRevisions?.revisions),
        chapter,
      );
    }

    return chapterObj;
  }

  /**
   * UC-15 & UC-16: Chỉnh sửa chương truyện
   */
  async updateChapter(
    userId: string | Types.ObjectId,
    chapterId: string,
    dto: UpdateChapterDto,
    userRole?: string,
  ): Promise<any> {
    if (!Types.ObjectId.isValid(chapterId)) {
      throw new BadRequestException(ErrorCode.INVALID_OBJECT_ID);
    }

    const chapter = await this.chapterModel
      .findById(chapterId)
      .select('+revisions');
    if (!chapter) {
      throw new NotFoundException(ErrorCode.CHAPTER_NOT_FOUND);
    }

    chapter.$where = { status: chapter.status, updatedAt: chapter.updatedAt };
    const story = await this.verifyStoryOwnership(
      userId,
      chapter.storyId,
      userRole,
    );

    // Chương chưa từng có bản chính thức: chỉnh sửa trực tiếp như bản nháp
    if (!this.chapterHasOfficialVersion(chapter)) {
      return this.updateDraftChapter(chapter, dto, story, userId);
    }

    return this.updateOfficialChapter(chapter, dto, story, userId);
  }

  /**
   * Chỉnh sửa trực tiếp chương chưa từng xuất bản (DRAFT/REJECTED/PENDING lần đầu).
   */
  private updateDraftPricing(
    chapter: ChapterDocument,
    dto: UpdateChapterDto,
  ): void {
    // Cấu hình xu (UC-15)
    if (dto.isFree !== undefined) {
      chapter.isFree = dto.isFree;
    }

    if (!chapter.isFree) {
      if (dto.coinPrice !== undefined) {
        if (dto.coinPrice <= 0) {
          throw new BadRequestException(ErrorCode.CHAPTER_COIN_INVALID);
        }
        chapter.coinPrice = dto.coinPrice;
      } else if (chapter.coinPrice <= 0) {
        throw new BadRequestException(ErrorCode.CHAPTER_COIN_INVALID);
      }

      if (dto.requirePreviousChapter !== undefined) {
        chapter.requirePreviousChapter = dto.requirePreviousChapter;
      }
    } else {
      chapter.coinPrice = 0;
      chapter.requirePreviousChapter = false;
    }
  }

  private updateDraftContent(
    chapter: ChapterDocument,
    dto: UpdateChapterDto,
  ): void {
    // Không cho phép đổi số thứ tự chương trực tiếp trong form chỉnh sửa
    if (
      dto.chapterNumber !== undefined &&
      dto.chapterNumber !== chapter.chapterNumber
    ) {
      throw new BadRequestException(
        'Không thể thay đổi trực tiếp số thứ tự chương khi chỉnh sửa. Vui lòng sử dụng chức năng Sắp xếp thứ tự ở danh sách chương.',
      );
    }

    if (dto.title !== undefined) {
      chapter.title = dto.title.trim();
    }

    if (dto.content !== undefined) {
      const wordCount = this.countChapterWords(dto.content);
      chapter.content = dto.content;
      chapter.wordCount = wordCount;
    }

    this.updateDraftPricing(chapter, dto);
  }

  private async updateDraftChapter(
    chapter: ChapterDocument,
    dto: UpdateChapterDto,
    story: StoryDocument,
    userId: string | Types.ObjectId,
  ): Promise<any> {
    if (dto.action === ChapterAction.DISCARD_UPDATE) {
      return chapter;
    }

    if (dto.action === ChapterAction.WITHDRAW && chapter.status !== ChapterStatus.PENDING_REVIEW) {
      throw new ConflictException("Trạng thái chương đã thay đổi. Vui lòng tải lại trước khi rút yêu cầu duyệt.");
    }
    if (chapter.status === ChapterStatus.PENDING_REVIEW && dto.action === ChapterAction.DRAFT) {
      throw new ConflictException("Vui lòng rút yêu cầu duyệt trước khi lưu lại thành bản nháp.");
    }
    if (dto.action !== ChapterAction.WITHDRAW || dto.title !== undefined || dto.content !== undefined) {
      this.assertWritingContent(dto.title ?? chapter.title, dto.content ?? chapter.content);
    }
    if (dto.action === ChapterAction.SUBMIT) {
      await this.assertBulkChapterContinuity(String(chapter.storyId), [chapter]);
    }
    this.updateDraftContent(chapter, dto);

    // Luồng cập nhật trạng thái (UC-14, UC-16)
    if (dto.action === ChapterAction.SUBMIT) {
      chapter.status = ChapterStatus.PENDING_REVIEW;
      chapter.rejectReason = null;
    } else if (
      dto.action === ChapterAction.WITHDRAW &&
      chapter.status === ChapterStatus.PENDING_REVIEW
    ) {
      chapter.status = ChapterStatus.DRAFT;
      chapter.rejectReason = null;
    }

    const updated = await this.saveChapterEdit(chapter);
    await this.updateStoryStats(chapter.storyId);

    if (dto.action === ChapterAction.SUBMIT) {
      await this.notifyChapterSubmitted(story, updated, userId);
    }

    return updated;
  }

  /**
   * Chỉnh sửa chương đã có bản chính thức: giữ nguyên bản chính cho độc giả,
   * mọi thay đổi nội dung được lưu vào bản chỉnh sửa (revision) chờ duyệt.
   */
  private assertOfficialChapterIdentity(
    chapter: ChapterDocument,
    dto: UpdateChapterDto,
  ): void {
    // Không cho đổi số thứ tự / lịch phát hành sau khi đã xuất bản
    if (
      dto.chapterNumber !== undefined &&
      dto.chapterNumber !== chapter.chapterNumber
    ) {
      throw new BadRequestException(
        'Không thể thay đổi số thứ tự của chương đã xuất bản',
      );
    }
  }

  private withdrawChapterRevision(
    activeRevision: any,
    revisions: any[],
    merged: Record<string, any>,
    contentChanged: boolean,
    now: Date,
  ): void {
    if (
      activeRevision &&
      activeRevision.status === RevisionStatus.PENDING_REVIEW
    ) {
      activeRevision.status = RevisionStatus.DRAFT;
      activeRevision.updatedAt = now;
    }
    if (contentChanged) {
      if (activeRevision) {
        activeRevision.snapshot = merged as any;
        activeRevision.status = RevisionStatus.DRAFT;
        activeRevision.rejectReason = null;
        activeRevision.updatedAt = now;
      } else {
        revisions.push({
          snapshot: merged,
          status: RevisionStatus.DRAFT,
          createdAt: now,
          updatedAt: now,
        } as any);
      }
    }
  }

  private stageChapterRevision(
    activeRevision: any,
    revisions: any[],
    merged: Record<string, any>,
    contentChanged: boolean,
    action: UpdateChapterDto['action'],
    now: Date,
  ): boolean {
    let submittedForReview = false;
    if (contentChanged) {
      if (activeRevision) {
        activeRevision.snapshot = merged as any;
        activeRevision.status =
          action === ChapterAction.SUBMIT
            ? RevisionStatus.PENDING_REVIEW
            : RevisionStatus.DRAFT;
        activeRevision.rejectReason = null;
        activeRevision.updatedAt = now;
      } else {
        revisions.push({
          snapshot: merged,
          status:
            action === ChapterAction.SUBMIT
              ? RevisionStatus.PENDING_REVIEW
              : RevisionStatus.DRAFT,
          createdAt: now,
          updatedAt: now,
        } as any);
      }

      if (action === ChapterAction.SUBMIT) {
        submittedForReview = true;
      }
    } else if (
      action === ChapterAction.SUBMIT &&
      activeRevision &&
      (activeRevision.status === RevisionStatus.DRAFT ||
        activeRevision.status === RevisionStatus.REJECTED)
    ) {
      activeRevision.status = RevisionStatus.PENDING_REVIEW;
      activeRevision.rejectReason = null;
      activeRevision.updatedAt = now;
      submittedForReview = true;
    }

    return submittedForReview;
  }

  private hasPendingChapterReview(
    activeRevision: any,
    contentChanged: boolean,
    action: UpdateChapterDto['action'],
  ): boolean {
    if (
      activeRevision &&
      activeRevision.status === RevisionStatus.PENDING_REVIEW &&
      !(contentChanged && action === ChapterAction.SUBMIT)
    ) {
      if (contentChanged || action === ChapterAction.SUBMIT) {
        throw new ConflictException(
          'Chương đang có bản chỉnh sửa chờ duyệt. Vui lòng rút bản đó (WITHDRAW) trước khi chỉnh sửa hoặc gửi duyệt lại.',
        );
      }
      return true;
    }

    return false;
  }

  private async updateOfficialChapter(
    chapter: ChapterDocument,
    dto: UpdateChapterDto,
    story: StoryDocument,
    userId: string | Types.ObjectId,
  ): Promise<any> {
    const revisions = (chapter.revisions || []) as any[];
    const activeRevision = getActiveRevision(revisions);

    // Hủy bản đang chỉnh sửa
    if (dto.action === ChapterAction.DISCARD_UPDATE) {
      if (activeRevision) {
        const index = revisions.findIndex(
          (r) => r._id?.toString() === activeRevision._id?.toString(),
        );
        if (index >= 0) revisions.splice(index, 1);
      }
      trimRevisions(revisions);
      await this.saveChapterEdit(chapter);
      return this.buildChapterResponse(chapter._id);
    }

    this.assertOfficialChapterIdentity(chapter, dto);

    const base = activeRevision
      ? this.cloneRevisionSnapshot(activeRevision.snapshot)
      : this.buildChapterSnapshotFromDoc(chapter);
    // Use the live unlock settings even when a content revision is pending.
    base.isFree = chapter.isFree;
    base.coinPrice = chapter.coinPrice;
    base.requirePreviousChapter =
      !chapter.isFree && Boolean(chapter.requirePreviousChapter);
    const merged = this.mergeChapterSnapshot(base, dto);
    if (dto.action !== ChapterAction.WITHDRAW || dto.title !== undefined || dto.content !== undefined) this.assertWritingContent(merged.title, merged.content);


    const contentChanged =
      merged.title !== base.title || merged.content !== base.content;

    // Keep the active revision in sync with the settings shown to readers.
    chapter.isFree = merged.isFree;
    chapter.coinPrice = merged.coinPrice;
    chapter.requirePreviousChapter = merged.requirePreviousChapter;
    if (activeRevision) {
      activeRevision.snapshot.isFree = merged.isFree;
      activeRevision.snapshot.coinPrice = merged.coinPrice;
      activeRevision.snapshot.requirePreviousChapter =
        merged.requirePreviousChapter;
    }
    const now = new Date();
    // Rút bản đang chờ duyệt (có thể kèm chỉnh sửa)
    if (dto.action === ChapterAction.WITHDRAW) {
      if (activeRevision?.status !== RevisionStatus.PENDING_REVIEW) throw new ConflictException("Bản sửa không còn chờ duyệt. Vui lòng tải lại.");
      this.withdrawChapterRevision(
        activeRevision,
        revisions,
        merged,
        contentChanged,
        now,
      );
      trimRevisions(revisions);
      await this.saveChapterEdit(chapter);
      return this.buildChapterResponse(chapter._id);
    }

    if (
      this.hasPendingChapterReview(activeRevision, contentChanged, dto.action)
    ) {
      await this.saveChapterEdit(chapter);
      return this.buildChapterResponse(chapter._id);
    }

    const submittedForReview = this.stageChapterRevision(
      activeRevision,
      revisions,
      merged,
      contentChanged,
      dto.action,
      now,
    );

    trimRevisions(revisions);
    await this.saveChapterEdit(chapter);

    if (submittedForReview) {
      const pendingTitle =
        getActiveRevision(revisions)?.snapshot?.title || chapter.title;
      await this.notifyChapterSubmitted(story, chapter, userId, pendingTitle);
    }

    return this.buildChapterResponse(chapter._id);
  }

  private async saveChapterEdit(chapter: ChapterDocument): Promise<ChapterDocument> {
    try {
      return await chapter.save();
    } catch (error) {
      if (['DocumentNotFoundError', 'VersionError'].includes((error as Error).name)) {
        throw new ConflictException(
          'Chương vừa được cập nhật ở nơi khác. Vui lòng tải lại trang trước khi tiếp tục.',
        );
      }
      throw error;
    }
  }

  /**
   * Gửi duyệt hàng loạt các chương truyện (Tác giả)
   */
  private async assertBulkChapterContinuity(
    sId: string,
    chapters: ChapterDocument[],
  ): Promise<void> {
    const storyObjectId = new Types.ObjectId(sId);
    const submittingChapters = chapters
      .filter((c) => c.storyId.toString() === sId)
      .filter(
        (c) =>
          c.status === ChapterStatus.DRAFT ||
          c.status === ChapterStatus.REJECTED,
      )
      .sort((a, b) => a.chapterNumber - b.chapterNumber);

    if (submittingChapters.length === 0) return;

    // Lấy tất cả chương đã PUBLISHED hoặc PENDING_REVIEW của truyện này
    const existingApprovedNumbers = await this.chapterModel
      .find({
        storyId: storyObjectId,
        status: {
          $in: [ChapterStatus.PUBLISHED, ChapterStatus.PENDING_REVIEW],
        },
      })
      .select('chapterNumber')
      .lean();
    const approvedSet = new Set(
      existingApprovedNumbers.map((c) => c.chapterNumber),
    );

    // Thêm các chương đang gửi vào tập hợp để kiểm tra liên tục
    const submittingSet = new Set(
      submittingChapters.map((c) => c.chapterNumber),
    );

    for (const ch of submittingChapters) {
      // Mọi chương trước chương này phải đã có trong approved hoặc trong mẻ gửi
      for (let num = 1; num < ch.chapterNumber; num++) {
        if (!approvedSet.has(num) && !submittingSet.has(num)) {
          throw new BadRequestException(
            `Không thể gửi duyệt Chương ${ch.chapterNumber} vì Chương ${num} chưa được duyệt, chưa chờ duyệt hoặc chưa nằm trong danh sách gửi.`,
          );
        }
      }
    }
  }

  private async saveChapterBatch(chapters: ChapterDocument[]): Promise<void> {
    try {
      await this.chapterModel.db.transaction(async session => {
        for (const chapter of chapters) await chapter.save({ session });
      });
    } catch (error) {
      if (["DocumentNotFoundError", "VersionError"].includes((error as Error).name)) throw new ConflictException("Trạng thái chương đã thay đổi. Chưa lưu nhóm chương; vui lòng tải lại.");
      throw error;
    }
  }

  async bulkWithdrawChapters(userId: string | Types.ObjectId, chapterIds: string[], userRole?: string) {
    if (!chapterIds?.length || chapterIds.some(id => !Types.ObjectId.isValid(id)) || new Set(chapterIds).size !== chapterIds.length) {
      throw new BadRequestException("Danh sách chương không hợp lệ");
    }
    const chapters = await this.chapterModel.find({ _id: { $in: chapterIds } }).select('+revisions');
    if (chapters.length !== chapterIds.length) throw new NotFoundException("Có chương không tồn tại");
    for (const chapter of chapters) {
      await this.verifyStoryOwnership(userId, chapter.storyId, userRole);
      const revision = getActiveRevision(chapter.revisions);
      const pending = this.chapterHasOfficialVersion(chapter) ? revision?.status === RevisionStatus.PENDING_REVIEW : chapter.status === ChapterStatus.PENDING_REVIEW;
      if (!pending) throw new ConflictException(`Chương ${chapter.chapterNumber} không còn chờ duyệt. Vui lòng tải lại.`);
    }
    for (const chapter of chapters) {
      chapter.$where = { status: chapter.status, updatedAt: chapter.updatedAt };
      if (this.chapterHasOfficialVersion(chapter)) {
        const revision = getActiveRevision(chapter.revisions)!;
        revision.status = RevisionStatus.DRAFT;
        revision.updatedAt = new Date();
      } else { chapter.status = ChapterStatus.DRAFT; chapter.rejectReason = null; }
    }
    await this.saveChapterBatch(chapters);
    for (const storyId of new Set(chapters.map(chapter => String(chapter.storyId)))) await this.updateStoryStats(new Types.ObjectId(storyId));
    return { withdrawnCount: chapters.length, message: `Đã rút yêu cầu duyệt ${chapters.length} chương. Các chương sau vẫn chờ và phải đợi các chương trước được duyệt.` };
  }

  private stageBulkChapter(chapter: ChapterDocument, now: Date): boolean {
    let changed = false;

    // 1. Chương chưa xuất bản: gửi duyệt trực tiếp
    if (
      chapter.status === ChapterStatus.DRAFT ||
      chapter.status === ChapterStatus.REJECTED
    ) {
      chapter.status = ChapterStatus.PENDING_REVIEW;
      chapter.rejectReason = null;
      changed = true;
    } else {
      // 2. Chương đã xuất bản: gửi duyệt bản chỉnh sửa đang nháp/bị từ chối
      const activeRevision = getActiveRevision(chapter.revisions);
      if (
        activeRevision &&
        (activeRevision.status === RevisionStatus.DRAFT ||
          activeRevision.status === RevisionStatus.REJECTED)
      ) {
        activeRevision.status = RevisionStatus.PENDING_REVIEW;
        activeRevision.rejectReason = null;
        activeRevision.updatedAt = now;
        changed = true;
        }
    }

    return changed;
  }

  private assertBulkSubmissionContent(chapters: ChapterDocument[]) {
    for (const chapter of chapters) {
      const revision = getActiveRevision(chapter.revisions);
      const snapshot = this.chapterHasOfficialVersion(chapter) ? revision?.snapshot : chapter;
      if (!snapshot || (this.chapterHasOfficialVersion(chapter) && ![RevisionStatus.DRAFT, RevisionStatus.REJECTED].includes(revision!.status))) {
        throw new BadRequestException(`Chương ${chapter.chapterNumber} không ở trạng thái có thể gửi duyệt`);
      }
      try { this.assertWritingContent(snapshot.title, snapshot.content); }
      catch (error) { throw new BadRequestException(`Chương ${chapter.chapterNumber}: ${(error as Error).message}`); }
    }
    for (const chapter of chapters) {
      if (!this.chapterHasOfficialVersion(chapter) && ![ChapterStatus.DRAFT, ChapterStatus.REJECTED].includes(chapter.status)) {
        throw new BadRequestException(`Chương ${chapter.chapterNumber} không ở trạng thái có thể gửi duyệt`);
      }
    }
  }

  async bulkSubmitChapters(
    userId: string | Types.ObjectId,
    chapterIds: string[],
    userRole?: string,
  ): Promise<{ submittedCount: number; message: string }> {
    if (!chapterIds || chapterIds.length === 0) {
      throw new BadRequestException('Danh sách chương không được để trống');
    }

    const validIds = chapterIds.filter((id) => Types.ObjectId.isValid(id));
    if (validIds.length === 0) {
      throw new BadRequestException('Danh sách ID chương không hợp lệ');
    }

    const objectIds = validIds.map((id) => new Types.ObjectId(id));
    const chapters = await this.chapterModel
      .find({ _id: { $in: objectIds } })
      .select('+revisions');

    if (chapters.length === 0) {
      throw new NotFoundException('Không tìm thấy chương truyện nào hợp lệ');
    }

    // Xác thực quyền sở hữu cho từng câu chuyện
    const storyIds = [...new Set(chapters.map((c) => c.storyId.toString()))];
    const storyMap = new Map<string, StoryDocument>();
    for (const sId of storyIds) {
      storyMap.set(sId, await this.verifyStoryOwnership(userId, sId, userRole));
    }

    if (new Set(validIds).size !== chapterIds.length || chapters.length !== validIds.length) {
      throw new BadRequestException("Danh sách chương không hợp lệ hoặc có chương không tồn tại");
    }
    this.assertBulkSubmissionContent(chapters);
    // Kiểm tra thứ tự liên tục: đối với mỗi truyện, các chương gửi duyệt phải liên tục
    // và các chương trước đó phải đã PUBLISHED/PENDING_REVIEW hoặc nằm trong mẻ gửi
    for (const sId of storyIds) {
      await this.assertBulkChapterContinuity(sId, chapters);
    }

    let submittedCount = 0;
    const submittedByStory = new Map<string, number>();
    const now = new Date();

    for (const chapter of chapters) {
      chapter.$where = { status: chapter.status, updatedAt: chapter.updatedAt };
      const changed = this.stageBulkChapter(chapter, now);

      if (changed) {
        submittedCount++;
        const storyId = chapter.storyId.toString();
        submittedByStory.set(storyId, (submittedByStory.get(storyId) || 0) + 1);
      }
    }

    await this.saveChapterBatch(chapters);

    for (const [storyId, count] of submittedByStory) {
      const story = storyMap.get(storyId);
      if (!story) continue;

      await this.notificationsService.notifyModerationToModerators(
        'Chương mới chờ kiểm duyệt',
        `${count} chương của truyện "${story.title}" vừa được gửi duyệt và đang chờ kiểm duyệt.`,
        { storyId, actorId: userId.toString() },
      );
    }

    return {
      submittedCount,
      message: `Đã gửi yêu cầu phê duyệt thành công ${submittedCount} chương`,
    };
  }

  /**
   * UC-16: Xóa chương truyện theo điều kiện nghiệp vụ
   */
  async deleteChapter(
    userId: string | Types.ObjectId,
    chapterId: string,
    userRole?: string,
  ): Promise<{ success: boolean; message: string }> {
    if (!Types.ObjectId.isValid(chapterId)) {
      throw new BadRequestException(ErrorCode.INVALID_OBJECT_ID);
    }

    const chapter = await this.chapterModel.findById(chapterId);
    if (!chapter) {
      throw new NotFoundException(ErrorCode.CHAPTER_NOT_FOUND);
    }

    await this.verifyStoryOwnership(userId, chapter.storyId, userRole);

    // 1. Ràng buộc: Chương đã PUBLISHED tuyệt đối không được xóa
    if (chapter.status === ChapterStatus.PUBLISHED) {
      throw new BadRequestException(
        'Không thể xóa chương đã xuất bản. Bạn chỉ có thể gỡ duyệt hoặc tạm ẩn chương.',
      );
    }

    // 2. Ràng buộc: Nếu có chương phía sau đã xuất bản thì không được xóa chương trước
    const publishedLaterChapter = await this.chapterModel
      .findOne({
        storyId: chapter.storyId,
        chapterNumber: { $gt: chapter.chapterNumber },
        status: ChapterStatus.PUBLISHED,
      })
      .sort({ chapterNumber: 1 })
      .lean();

    if (publishedLaterChapter) {
      throw new BadRequestException(
        `Không thể xóa Chương ${chapter.chapterNumber} vì Chương ${publishedLaterChapter.chapterNumber} phía sau đã được xuất bản. Vui lòng gỡ duyệt các chương sau trước.`,
      );
    }

    const storyId = chapter.storyId;
    const deletedChapterNumber = chapter.chapterNumber;

    if (
      this.chapterUnlockModel &&
      (await this.chapterUnlockModel.exists({ chapterId: chapter._id }))
    ) {
      throw new BadRequestException(
        'Không thể xóa chương đã có lượt mua vì cần giữ lịch sử doanh thu. Vui lòng tạm ẩn chương.',
      );
    }

    // 3. Xóa chương (lịch sử chỉnh sửa nhúng đi kèm)
    await this.chapterModel.deleteOne({ _id: chapter._id });

    // 4. Tự động dồn thứ tự các chương phía sau lên 1 bậc (dồn lên)
    const laterChapters = await this.chapterModel
      .find({
        storyId,
        chapterNumber: { $gt: deletedChapterNumber },
      })
      .sort({ chapterNumber: 1 });

    for (const laterCh of laterChapters) {
      await this.chapterModel.updateOne(
        { _id: laterCh._id },
        { $set: { chapterNumber: laterCh.chapterNumber - 1 } },
      );
    }

    // 5. Cập nhật lại stats.chapterCount + stats.wordCount trên Story
    await this.updateStoryStats(storyId);

    const message =
      laterChapters.length > 0
        ? `Xóa chương truyện thành công. Đã tự động dồn thứ tự cho ${laterChapters.length} chương phía sau.`
        : 'Xóa chương truyện thành công';

    return {
      success: true,
      message,
    };
  }

  /**
   * UC-16: Sắp xếp lại thứ tự chương
   */
  private lockedChapterBoundary(existingChapters: ChapterDocument[]): number {
    // Xác định ranh giới khóa: vị trí chương cuối cùng đã từng xuất bản
    let maxLockedChapterNumber = 0;
    for (const ch of existingChapters) {
      if (
        this.chapterHasOfficialVersion(ch) &&
        ch.chapterNumber > maxLockedChapterNumber
      ) {
        maxLockedChapterNumber = ch.chapterNumber;
      }
    }

    return maxLockedChapterNumber;
  }

  private assertChapterOrders(
    orders: ReorderChaptersDto['orders'],
    chapterMap: Map<string, ChapterDocument>,
    chapterCount: number,
    maxLockedChapterNumber: number,
  ): void {
    const seenIds = new Set<string>();
    const seenNumbers = new Set<number>();

    for (const item of orders) {
      const ch = chapterMap.get(item.chapterId);
      if (!ch) {
        throw new BadRequestException(
          'Có chương không thuộc tác phẩm này trong danh sách sắp xếp.',
        );
      }
      if (seenIds.has(item.chapterId)) {
        throw new BadRequestException(
          'Danh sách sắp xếp có chương bị lặp lại.',
        );
      }
      if (
        item.chapterNumber < 1 ||
        item.chapterNumber > chapterCount ||
        seenNumbers.has(item.chapterNumber)
      ) {
        throw new BadRequestException(
          `Số thứ tự chương phải liên tục từ 1 đến ${chapterCount} và không được trùng lặp.`,
        );
      }

      seenIds.add(item.chapterId);
      seenNumbers.add(item.chapterNumber);

      // Các chương nằm trong vùng đã xuất bản (<= maxLockedChapterNumber) phải giữ nguyên vị trí
      const isLocked =
        this.chapterHasOfficialVersion(ch) ||
        ch.chapterNumber <= maxLockedChapterNumber;

      if (isLocked && item.chapterNumber !== ch.chapterNumber) {
        throw new BadRequestException(
          `Không thể thay đổi vị trí của Chương ${ch.chapterNumber} ("${ch.title}") vì chương này đã xuất bản hoặc nằm trước chương đã xuất bản.`,
        );
      }

      if (!isLocked && item.chapterNumber <= maxLockedChapterNumber) {
        throw new BadRequestException(
          `Không thể di chuyển chương chưa xuất bản ("${ch.title}") lên trước Chương ${maxLockedChapterNumber} đã xuất bản.`,
        );
      }
    }
  }

  async reorderChapters(
    userId: string | Types.ObjectId,
    storyId: string,
    dto: ReorderChaptersDto,
    userRole?: string,
  ): Promise<{ success: boolean; message: string }> {
    const story = await this.verifyStoryOwnership(userId, storyId, userRole);

    const existingChapters = await this.chapterModel
      .find({ storyId: story._id })
      .select('+revisions')
      .sort({ chapterNumber: 1 });

    if (dto.orders.length !== existingChapters.length) {
      throw new BadRequestException(
        'Danh sách sắp xếp phải bao gồm đầy đủ tất cả các chương của truyện.',
      );
    }

    const chapterMap = new Map<string, ChapterDocument>();
    for (const ch of existingChapters) {
      chapterMap.set(ch._id.toString(), ch);
    }

    const maxLockedChapterNumber = this.lockedChapterBoundary(existingChapters);

    this.assertChapterOrders(
      dto.orders,
      chapterMap,
      existingChapters.length,
      maxLockedChapterNumber,
    );

    // Chỉ cập nhật các chương thực sự thay đổi số thứ tự
    const changedOrders = dto.orders.filter((item) => {
      const ch = chapterMap.get(item.chapterId)!;
      return ch.chapterNumber !== item.chapterNumber;
    });

    if (changedOrders.length === 0) {
      return {
        success: true,
        message: 'Thứ tự chương không có thay đổi',
      };
    }

    // Tạm thời gán số âm để tránh xung đột unique index { storyId: 1, chapterNumber: 1 }
    const bulkTempOps = changedOrders.map((item, index) => ({
      updateOne: {
        filter: { _id: new Types.ObjectId(item.chapterId), storyId: story._id },
        update: { $set: { chapterNumber: -(index + 1) } },
      },
    }));

    await this.chapterModel.bulkWrite(bulkTempOps);

    // Gán lại số thứ tự mới chính thức
    const bulkFinalOps = changedOrders.map((item) => ({
      updateOne: {
        filter: { _id: new Types.ObjectId(item.chapterId), storyId: story._id },
        update: { $set: { chapterNumber: item.chapterNumber } },
      },
    }));

    await this.chapterModel.bulkWrite(bulkFinalOps);

    // Cập nhật lại thống kê hiển thị (số chương + số từ) sau khi đổi thứ tự
    await this.updateStoryStats(story._id);

    return {
      success: true,
      message: 'Cập nhật thứ tự chương thành công',
    };
  }

  /**
   * UC-16: Thống kê chi tiết các chương trong truyện
   */
  async getStoryChaptersStats(
    userId: string | Types.ObjectId,
    storyId: string,
    userRole?: string,
  ) {
    const story = await this.verifyStoryOwnership(userId, storyId, userRole);

    const chapters = await this.chapterModel
      .find({ storyId: story._id })
      .select(
        'chapterNumber title status viewCount wordCount isFree coinPrice createdAt',
      )
      .sort({ chapterNumber: 1 })
      .lean();

    const totalChapters = chapters.length;
    const published = chapters.filter(
      (c) => c.status === ChapterStatus.PUBLISHED,
    ).length;
    const pendingRevisionCount = await this.chapterModel.countDocuments({
      storyId: story._id,
      status: { $ne: ChapterStatus.PENDING_REVIEW },
      'revisions.status': RevisionStatus.PENDING_REVIEW,
    });
    const pending =
      chapters.filter((c) => c.status === ChapterStatus.PENDING_REVIEW).length +
      pendingRevisionCount;
    const draft = chapters.filter(
      (c) => c.status === ChapterStatus.DRAFT,
    ).length;
    const rejected = chapters.filter(
      (c) => c.status === ChapterStatus.REJECTED,
    ).length;
    const totalViews = chapters.reduce((sum, c) => sum + (c.viewCount || 0), 0);
    const totalWords = chapters.reduce((sum, c) => sum + (c.wordCount || 0), 0);
    const paidCount = chapters.filter((c) => !c.isFree).length;
    const freeCount = chapters.filter((c) => c.isFree).length;

    return {
      totalChapters,
      published,
      pending,
      draft,
      rejected,
      totalViews,
      totalWords,
      paidCount,
      freeCount,
      topViewed: [...chapters]
        .sort((a, b) => (b.viewCount || 0) - (a.viewCount || 0))
        .slice(0, 5),
    };
  }

  /**
   * Lấy danh sách chương theo slug truyện (công khai, mọi role).
   * Trả về TẤT CẢ chương kể cả chưa được duyệt.
   */
  async getChaptersBySlug(
    slug: string,
    options?: { page?: number; limit?: number; order?: 'asc' | 'desc' },
    userId?: string | Types.ObjectId,
    userRole?: string,
  ) {
    const story = await this.storyModel.findOne({ slug }).lean();
    if (!story) {
      throw new NotFoundException(ErrorCode.STORY_NOT_FOUND);
    }
    this.assertStoryReadable(story, userId, userRole);

    // Chỉ hiển thị chương PUBLISHED đã được duyệt cho độc giả
    // BẢO VỆ TÍNH LIÊN TỤC: Tìm chương đầu tiên chưa phát hành tới độc giả (để không bị miss chương)
    const firstUnreleased = await this.chapterModel
      .findOne({
        storyId: story._id,
        $or: [
          { status: { $ne: ChapterStatus.PUBLISHED } },
        ],
      })
      .sort({ chapterNumber: 1 })
      .lean();

    const filter: Record<string, any> = {
      storyId: story._id,
      status: ChapterStatus.PUBLISHED,

    };

    if (firstUnreleased) {
      filter.chapterNumber = { $lt: firstUnreleased.chapterNumber };
    }
    const sortOrder = options?.order === 'desc' ? -1 : 1;

    const total = await this.chapterModel.countDocuments(filter);

    let queryBuilder = this.chapterModel
      .find(filter)
      .select(
        'chapterNumber title wordCount viewCount isFree coinPrice createdAt updatedAt',
      )
      .sort({ chapterNumber: sortOrder });

    if (options?.page && options?.limit) {
      const skip = (options.page - 1) * options.limit;
      queryBuilder = queryBuilder.skip(skip).limit(options.limit);
    }

    const rawItems = await queryBuilder.lean();

    const isOwner = Boolean(
      userId &&
      story.authorId &&
      story.authorId.toString() === userId.toString(),
    );
    const isAdminOrManager =
      userRole === UserRole.ADMIN || userRole === UserRole.MANAGER;
    const canManage = isOwner || isAdminOrManager;

    let unlockedChapterIdSet = new Set<string>();
    if (this.chapterUnlockModel && userId && Types.ObjectId.isValid(userId)) {
      const chapterIds = rawItems.map((c: any) => c._id);
      const unlocks = await this.chapterUnlockModel
        .find({
          userId: new Types.ObjectId(userId.toString()),
          chapterId: { $in: chapterIds },
        })
        .select('chapterId')
        .lean();
      unlockedChapterIdSet = new Set(
        unlocks.map((u: any) => u.chapterId.toString()),
      );
    }

    const items = rawItems.map((item: any) => ({
      ...item,
      isUnlocked:
        canManage ||
        Boolean(item.isFree) ||
        unlockedChapterIdSet.has(item._id.toString()),
    }));

    return {
      items,
      total,
      page: options?.page || 1,
      limit: options?.limit || total,
      story: {
        _id: story._id,
        title: story.title,
        slug: story.slug,
      },
    };
  }

  /**
   * Lấy chi tiết một chương truyện để đọc (Công khai)
   * Kèm tăng view, tính số từ, lấy thông tin chương trước / chương sau
   */
  private async chapterNavigationFilter(
    storyId: Types.ObjectId,
    canManage: boolean,
  ) {
    const readerNavFilter: any = {
      storyId,
      status: ChapterStatus.PUBLISHED,

    };

    // Tìm chương đầu tiên chưa phát hành tới độc giả để chặn nav nhảy cóc
    if (!canManage) {
      const firstUnreleasedForNav = await this.chapterModel
        .findOne({
          storyId,
          $or: [
            { status: { $ne: ChapterStatus.PUBLISHED } },
          ],
        })
        .sort({ chapterNumber: 1 })
        .lean();

      if (firstUnreleasedForNav) {
        readerNavFilter.chapterNumber = {
          $lt: firstUnreleasedForNav.chapterNumber,
        };
      }
    }

    return canManage ? { storyId } : readerNavFilter;
  }

  async getChapterByStorySlugAndNumber(
    slug: string,
    chapterNumber: number,
    userId?: string | Types.ObjectId,
    userRole?: string,
  ) {
    const story = await this.storyModel
      .findOne({ slug })
      .select(
        'title slug coverUrl authorId status visibility hiddenByModerator',
      )
      .populate('authorId', 'displayName')
      .lean();

    if (!story) {
      throw new NotFoundException(ErrorCode.STORY_NOT_FOUND);
    }
    this.assertStoryReadable(story, userId, userRole);

    const chapter = await this.chapterModel.findOne({
      storyId: story._id,
      chapterNumber,
    });

    if (!chapter) {
      throw new NotFoundException(ErrorCode.CHAPTER_NOT_FOUND);
    }

    const isOwner =
      userId && (story.authorId as any)?._id?.toString() === userId.toString();
    const isAdminOrManager =
      userRole === UserRole.ADMIN || userRole === UserRole.MANAGER;

    await this.assertChapterReleased(
      chapter,
      story._id,
      Boolean(isOwner || isAdminOrManager),
      chapterNumber,
    );

    // Kiểm tra quyền đọc nội dung chương trả phí (UC-15)
    let isUnlocked = true;
    if (
      !chapter.isFree &&
      chapter.coinPrice > 0 &&
      !isOwner &&
      !isAdminOrManager
    ) {
      isUnlocked = await this.isChapterUnlockedByUser(chapter._id, userId);
    }

    // Chỉ tăng lượt đọc khi người dùng thực sự được xem nội dung chương
    if (isUnlocked) {
      await this.chapterModel.updateOne(
        { _id: chapter._id },
        { $inc: { viewCount: 1 } },
        { timestamps: false },
      );
      await this.storyModel.updateOne(
        { _id: story._id },
        { $inc: { 'stats.viewCount': 1 } },
        { timestamps: false },
      );
      await this.storyDailyViewModel
        .updateOne(
          { storyId: story._id, date: this.getTodayDateKey() },
          { $inc: { views: 1 } },
          { upsert: true },
        )
        .catch(() => undefined);
    }

    const navFilter = await this.chapterNavigationFilter(
      story._id,
      Boolean(isOwner || isAdminOrManager),
    );

    const [prevChapter, nextChapter, allChaptersList] = await Promise.all([
      this.chapterModel
        .findOne({
          ...navFilter,
          chapterNumber: { ...navFilter.chapterNumber, $lt: chapterNumber },
        })
        .sort({ chapterNumber: -1 })
        .select('chapterNumber title')
        .lean(),
      this.chapterModel
        .findOne({
          ...navFilter,
          chapterNumber: { ...navFilter.chapterNumber, $gt: chapterNumber },
        })
        .sort({ chapterNumber: 1 })
        .select('chapterNumber title')
        .lean(),
      this.chapterModel
        .find(navFilter)
        .sort({ chapterNumber: 1 })
        .select('_id chapterNumber title isFree coinPrice')
        .lean(),
    ]);

    let unlockedNavSet = new Set<string>();
    if (this.chapterUnlockModel && userId && Types.ObjectId.isValid(userId)) {
      const navIds = allChaptersList.map((c) => c._id);
      const unlockedNav = await this.chapterUnlockModel
        .find({
          userId: new Types.ObjectId(userId.toString()),
          chapterId: { $in: navIds },
        })
        .select('chapterId')
        .lean();
      unlockedNavSet = new Set(
        unlockedNav.map((u: any) => u.chapterId.toString()),
      );
    }

    const wordCount =
      typeof chapter.wordCount === 'number'
        ? chapter.wordCount
        : this.countChapterWords(chapter.content);

    return {
      _id: chapter._id,
      chapterNumber: chapter.chapterNumber,
      title: chapter.title,
      content: isUnlocked ? chapter.content : '',
      viewCount: isUnlocked
        ? (chapter.viewCount || 0) + 1
        : chapter.viewCount || 0,
      wordCount,
      isFree: chapter.isFree,
      coinPrice: chapter.coinPrice,
      requirePreviousChapter: Boolean(chapter.requirePreviousChapter),
      isUnlocked,
      createdAt: chapter.createdAt,
      updatedAt: chapter.updatedAt,
      story: {
        _id: story._id,
        title: story.title,
        slug: story.slug,
        coverUrl: story.coverUrl,
        authorId: (story.authorId as any)?._id?.toString(),
        author: (story.authorId as any)?.displayName || 'Tác giả',
      },
      prevChapter: prevChapter
        ? { chapterNumber: prevChapter.chapterNumber, title: prevChapter.title }
        : null,
      nextChapter: nextChapter
        ? { chapterNumber: nextChapter.chapterNumber, title: nextChapter.title }
        : null,
      chaptersList: allChaptersList.map((c) => ({
        chapterNumber: c.chapterNumber,
        title: c.title,
        isFree: c.isFree,
        coinPrice: c.coinPrice,
        isUnlocked:
          isOwner ||
          isAdminOrManager ||
          Boolean(c.isFree) ||
          unlockedNavSet.has(c._id.toString()),
      })),
    };
  }

  /**
   * Kiểm tra một người dùng đã mở khóa chương trả phí này hay chưa
   */
  private async isChapterUnlockedByUser(
    chapterId: Types.ObjectId | string,
    userId?: Types.ObjectId | string,
  ): Promise<boolean> {
    if (!userId || !this.chapterUnlockModel) return false;
    if (!Types.ObjectId.isValid(userId) || !Types.ObjectId.isValid(chapterId)) {
      return false;
    }

    const found = await this.chapterUnlockModel
      .findOne({
        userId: new Types.ObjectId(userId.toString()),
        chapterId: new Types.ObjectId(chapterId.toString()),
      })
      .select('_id')
      .lean();

    return Boolean(found);
  }

  /**
   * Task 1: Xử lý mua / mở khóa chương bằng Xu.
   * Đảm bảo mỗi chương chỉ bị tính phí 1 lần cho mỗi người dùng và an toàn trước giao dịch đồng thời.
   */
  private async assertPreviousChapterUnlocked(
    chapter: ChapterDocument,
    storyId: Types.ObjectId,
    userObjectId: Types.ObjectId,
  ): Promise<void> {
    // Kiểm tra ràng buộc phải mua chương trả phí liền trước (UC-15: requirePreviousChapter)
    if (chapter.requirePreviousChapter && chapter.chapterNumber > 1) {
      const prevChapter = await this.chapterModel
        .findOne({
          storyId,
          chapterNumber: chapter.chapterNumber - 1,
          status: ChapterStatus.PUBLISHED,
        })
        .select('_id chapterNumber title isFree coinPrice')
        .lean();

      if (prevChapter && !prevChapter.isFree && prevChapter.coinPrice > 0) {
        const prevUnlocked = await this.isChapterUnlockedByUser(
          prevChapter._id,
          userObjectId,
        );
        if (!prevUnlocked) {
          throw new BadRequestException({
            error: ErrorCode.CHAPTER_PREVIOUS_REQUIRED.error,
            message: `Bạn cần mở khóa Chương ${prevChapter.chapterNumber}: "${prevChapter.title}" trước khi mở khóa chương này.`,
          });
        }
      }
    }

    // Khóa đồng thời trong tiến trình (chặn spam / double-click tức thời trên cùng cặp userId + chapterId)
  }

  async unlockChapter(
    userId: string | Types.ObjectId,
    chapterId: string,
    userRole?: string,
  ) {
    if (
      !userId ||
      !Types.ObjectId.isValid(userId) ||
      !Types.ObjectId.isValid(chapterId)
    ) {
      throw new BadRequestException(ErrorCode.INVALID_OBJECT_ID);
    }

    if (!this.chapterUnlockModel || !this.walletService) {
      throw new BadRequestException(ErrorCode.INTERNAL_SERVER_ERROR);
    }

    const userObjectId = new Types.ObjectId(userId.toString());
    const chapterObjectId = new Types.ObjectId(chapterId);

    const chapter = await this.chapterModel.findById(chapterObjectId);
    if (!chapter) {
      throw new NotFoundException(ErrorCode.CHAPTER_NOT_FOUND);
    }

    const story = await this.storyModel.findById(chapter.storyId).lean();
    if (!story) {
      throw new NotFoundException(ErrorCode.STORY_NOT_FOUND);
    }
    this.assertStoryReadable(story, userId, userRole);

    const isOwner = story.authorId.toString() === userObjectId.toString();
    const isAdminOrManager =
      userRole === UserRole.ADMIN || userRole === UserRole.MANAGER;

    if (isOwner || isAdminOrManager) {
      throw new BadRequestException(ErrorCode.CHAPTER_AUTHOR_NO_NEED_UNLOCK);
    }

    if (
      chapter.status !== ChapterStatus.PUBLISHED
    ) {
      throw new NotFoundException(ErrorCode.CHAPTER_NOT_FOUND);
    }

    // Kiểm tra chương trước chưa phát hành tới độc giả
    const unreleasedPrev = await this.chapterModel
      .findOne({
        storyId: story._id,
        chapterNumber: { $lt: chapter.chapterNumber },
        $or: [
          { status: { $ne: ChapterStatus.PUBLISHED } },
        ],
      })
      .sort({ chapterNumber: 1 })
      .select('chapterNumber')
      .lean();

    if (unreleasedPrev) {
      throw new NotFoundException(
        `Chương này chưa thể mở khóa vì Chương ${unreleasedPrev.chapterNumber} trước đó chưa được phát hành.`,
      );
    }

    if (chapter.isFree || !chapter.coinPrice || chapter.coinPrice <= 0) {
      throw new BadRequestException(ErrorCode.CHAPTER_IS_FREE);
    }

    await this.assertPreviousChapterUnlocked(chapter, story._id, userObjectId);

    const lockKey = `${userObjectId.toString()}:${chapterObjectId.toString()}`;
    if (this.inFlightUnlocks.has(lockKey)) {
      throw new ConflictException(ErrorCode.CHAPTER_ALREADY_UNLOCKED);
    }

    this.inFlightUnlocks.add(lockKey);
    try {
      const existingUnlock = await this.chapterUnlockModel
        .findOne({
          userId: userObjectId,
          chapterId: chapterObjectId,
        })
        .select('_id')
        .lean();

      if (existingUnlock) {
        throw new ConflictException(ErrorCode.CHAPTER_ALREADY_UNLOCKED);
      }

      // Kiểm tra số dư ví trước khi ghi khóa
      const currentWallet = await this.walletService.getMyWallet(
        userObjectId.toString(),
      );
      if (currentWallet.balance < chapter.coinPrice) {
        throw new BadRequestException(ErrorCode.WALLET_INSUFFICIENT_BALANCE);
      }

      // Commit unlock and reader debit together. Financial readers must never
      // observe an unlock whose wallet debit can still fail or be rolled back.
      const unlockModel = this.chapterUnlockModel;
      const walletService = this.walletService;
      const purchase = await unlockModel.db.transaction(
        async (session) => {
          try {
            const [createdUnlock] = await unlockModel.create(
              [
                {
                  userId: userObjectId,
                  chapterId: chapterObjectId,
                  coinPrice: chapter.coinPrice,
                  unlockedAt: new Date(),
                },
              ],
              { session },
            );
            const updatedWallet = await walletService.debitInSession(
              userObjectId.toString(),
              chapter.coinPrice,
              session,
            );
            return { createdUnlock, updatedWallet };
          } catch (error) {
            if ((error as { code?: number }).code === 11000)
              throw new ConflictException(ErrorCode.CHAPTER_ALREADY_UNLOCKED);
            throw error;
          }
        },
        { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } },
      );
      const { createdUnlock, updatedWallet } = purchase;

      // Bước 3: Tăng lượt đọc khi mở khóa thành công
      await this.chapterModel
        .updateOne(
          { _id: chapter._id },
          { $inc: { viewCount: 1 } },
          { timestamps: false },
        )
        .catch(() => undefined);
      await this.storyModel
        .updateOne(
          { _id: story._id },
          { $inc: { 'stats.viewCount': 1 } },
          { timestamps: false },
        )
        .catch(() => undefined);
      await this.storyDailyViewModel
        .updateOne(
          { storyId: story._id, date: this.getTodayDateKey() },
          { $inc: { views: 1 } },
          { upsert: true },
        )
        .catch(() => undefined);

      const wordCount =
        typeof chapter.wordCount === 'number'
          ? chapter.wordCount
          : this.countChapterWords(chapter.content);

      return {
        unlock: {
          _id: createdUnlock._id,
          userId: createdUnlock.userId,
          chapterId: createdUnlock.chapterId,
          coinPrice: createdUnlock.coinPrice,
          unlockedAt: createdUnlock.unlockedAt,
        },
        wallet: updatedWallet,
        chapter: {
          _id: chapter._id,
          chapterNumber: chapter.chapterNumber,
          title: chapter.title,
          content: chapter.content,
          wordCount,
          viewCount: (chapter.viewCount || 0) + 1,
          isFree: chapter.isFree,
          coinPrice: chapter.coinPrice,
          requirePreviousChapter: Boolean(chapter.requirePreviousChapter),
          isUnlocked: true,
        },
      };
    } finally {
      this.inFlightUnlocks.delete(lockKey);
    }
  }

  /**
   * Lấy danh sách ID các chương mà người dùng đã mua / mở khóa
   */
  async getPurchasedChapterIds(
    userId: string | Types.ObjectId,
    storyId?: string,
  ): Promise<{ purchasedChapterIds: string[]; total: number }> {
    if (!userId || !Types.ObjectId.isValid(userId)) {
      throw new BadRequestException(ErrorCode.INVALID_OBJECT_ID);
    }

    if (!this.chapterUnlockModel) {
      return { purchasedChapterIds: [], total: 0 };
    }

    const userObjectId = new Types.ObjectId(userId.toString());
    const filter: Record<string, any> = { userId: userObjectId };

    if (storyId) {
      if (!Types.ObjectId.isValid(storyId)) {
        throw new BadRequestException(ErrorCode.INVALID_OBJECT_ID);
      }
      const storyChapters = await this.chapterModel
        .find({ storyId: new Types.ObjectId(storyId) })
        .select('_id')
        .lean();
      const chapterIds = storyChapters.map((c) => c._id);
      filter.chapterId = { $in: chapterIds };
    }

    const unlocks = await this.chapterUnlockModel
      .find(filter)
      .select('chapterId')
      .lean();

    const purchasedChapterIds = unlocks.map((u) => u.chapterId.toString());

    return {
      purchasedChapterIds,
      total: purchasedChapterIds.length,
    };
  }

  /**
   * Kiểm tra trạng thái mở khóa của một chương truyện
   */
  async checkChapterUnlockStatus(
    chapterId: string,
    userId?: string | Types.ObjectId,
    userRole?: string,
  ): Promise<{
    chapterId: string;
    isUnlocked: boolean;
    isFree: boolean;
    coinPrice: number;
    requirePreviousChapter: boolean;
    unlockedAt?: Date | null;
  }> {
    if (!Types.ObjectId.isValid(chapterId)) {
      throw new BadRequestException(ErrorCode.INVALID_OBJECT_ID);
    }

    const chapter = await this.chapterModel.findById(chapterId).lean();
    if (!chapter) {
      throw new NotFoundException(ErrorCode.CHAPTER_NOT_FOUND);
    }

    const story = await this.storyModel.findById(chapter.storyId).lean();
    if (!story) throw new NotFoundException(ErrorCode.STORY_NOT_FOUND);
    this.assertStoryReadable(story, userId, userRole);

    if (chapter.isFree || chapter.coinPrice === 0) {
      return {
        chapterId: chapter._id.toString(),
        isUnlocked: true,
        isFree: true,
        coinPrice: chapter.coinPrice || 0,
        requirePreviousChapter: Boolean(chapter.requirePreviousChapter),
        unlockedAt: null,
      };
    }

    if (!userId || !Types.ObjectId.isValid(userId)) {
      return {
        chapterId: chapter._id.toString(),
        isUnlocked: false,
        isFree: false,
        coinPrice: chapter.coinPrice,
        requirePreviousChapter: Boolean(chapter.requirePreviousChapter),
        unlockedAt: null,
      };
    }

    const userObjectId = new Types.ObjectId(userId.toString());
    const isOwner =
      story && story.authorId?.toString() === userObjectId.toString();
    const isAdminOrManager =
      userRole === UserRole.ADMIN || userRole === UserRole.MANAGER;

    if (isOwner || isAdminOrManager) {
      return {
        chapterId: chapter._id.toString(),
        isUnlocked: true,
        isFree: false,
        coinPrice: chapter.coinPrice,
        requirePreviousChapter: Boolean(chapter.requirePreviousChapter),
        unlockedAt: null,
      };
    }

    if (!this.chapterUnlockModel) {
      return {
        chapterId: chapter._id.toString(),
        isUnlocked: false,
        isFree: false,
        coinPrice: chapter.coinPrice,
        requirePreviousChapter: Boolean(chapter.requirePreviousChapter),
        unlockedAt: null,
      };
    }

    const unlock = await this.chapterUnlockModel
      .findOne({
        userId: userObjectId,
        chapterId: chapter._id,
      })
      .select('unlockedAt coinPrice')
      .lean();

    return {
      chapterId: chapter._id.toString(),
      isUnlocked: Boolean(unlock),
      isFree: false,
      coinPrice: chapter.coinPrice,
      requirePreviousChapter: Boolean(chapter.requirePreviousChapter),
      unlockedAt: unlock?.unlockedAt || null,
    };
  }

  /**
   * Lấy lịch sử mua / mở khóa chương truyện của người dùng (kèm phân trang, tìm kiếm)
   */
  async getChapterPurchaseHistory(
    userId: string | Types.ObjectId,
    options?: {
      page?: number;
      limit?: number;
      search?: string;
      storyId?: string;
    },
  ) {
    if (!userId || !Types.ObjectId.isValid(userId)) {
      throw new BadRequestException(ErrorCode.INVALID_OBJECT_ID);
    }

    if (!this.chapterUnlockModel) {
      return {
        items: [],
        total: 0,
        page: 1,
        limit: 10,
        totalPages: 0,
        summary: { totalUnlocked: 0, totalCoinsSpent: 0 },
      };
    }

    const userObjectId = new Types.ObjectId(userId.toString());
    const page = Math.max(1, options?.page || 1);
    const limit = Math.max(1, Math.min(100, options?.limit || 10));
    const skip = (page - 1) * limit;

    const filter: Record<string, any> = { userId: userObjectId };

    if (options?.storyId && Types.ObjectId.isValid(options.storyId)) {
      const storyChapters = await this.chapterModel
        .find({ storyId: new Types.ObjectId(options.storyId) })
        .select('_id')
        .lean();
      filter.chapterId = { $in: storyChapters.map((c) => c._id) };
    }

    if (options?.search && options.search.trim()) {
      const keyword = options.search.trim();
      const matchingStories = await this.storyModel
        .find({ title: { $regex: keyword, $options: 'i' } })
        .select('_id')
        .lean();
      const matchingStoryIds = matchingStories.map((s) => s._id);

      const chapterFilter: Record<string, any>[] = [
        { title: { $regex: keyword, $options: 'i' } },
      ];
      if (matchingStoryIds.length > 0) {
        chapterFilter.push({ storyId: { $in: matchingStoryIds } });
      }
      if (!isNaN(Number(keyword))) {
        chapterFilter.push({ chapterNumber: Number(keyword) });
      }

      const matchingChapters = await this.chapterModel
        .find({ $or: chapterFilter })
        .select('_id')
        .lean();

      const matchingChapterIds = matchingChapters.map((c) => c._id);
      if (filter.chapterId?.$in) {
        const existingSet = new Set(
          filter.chapterId.$in.map((id: any) => id.toString()),
        );
        filter.chapterId = {
          $in: matchingChapterIds.filter((id) =>
            existingSet.has(id.toString()),
          ),
        };
      } else {
        filter.chapterId = { $in: matchingChapterIds };
      }
    }

    const total = await this.chapterUnlockModel.countDocuments(filter);
    const totalPages = Math.ceil(total / limit) || 1;

    const rawUnlocks = await this.chapterUnlockModel
      .find(filter)
      .sort({ unlockedAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate({
        path: 'chapterId',
        select: 'chapterNumber title isFree coinPrice storyId status',
        populate: {
          path: 'storyId',
          select: 'title slug coverUrl authorId',
          populate: {
            path: 'authorId',
            select: 'displayName',
          },
        },
      })
      .lean();

    const items = rawUnlocks
      .filter((u: any) => u.chapterId)
      .map((u: any) => {
        const chapter = u.chapterId;
        const story = chapter?.storyId;
        return {
          _id: u._id,
          coinPrice: u.coinPrice,
          unlockedAt: u.unlockedAt,
          chapter: chapter
            ? {
                _id: chapter._id,
                chapterNumber: chapter.chapterNumber,
                title: chapter.title,
                coinPrice: chapter.coinPrice,
                isFree: chapter.isFree,
              }
            : null,
          story: story
            ? {
                _id: story._id,
                title: story.title,
                slug: story.slug,
                coverUrl: story.coverUrl,
                authorName: story.authorId?.displayName || 'Tác giả',
              }
            : null,
        };
      });

    // Thống kê tổng số chương đã mua và tổng xu đã tiêu của user
    const stats = await this.chapterUnlockModel.aggregate([
      { $match: { userId: userObjectId } },
      {
        $group: {
          _id: null,
          totalCoinsSpent: { $sum: '$coinPrice' },
          totalUnlocked: { $sum: 1 },
        },
      },
    ]);

    const summary = {
      totalUnlocked: stats[0]?.totalUnlocked || 0,
      totalCoinsSpent: stats[0]?.totalCoinsSpent || 0,
    };

    return {
      items,
      total,
      page,
      limit,
      totalPages,
      summary,
    };
  }

  private buildRevisionHistoryItem(
    revision: any,
    chapter: any,
    story: any,
    activeRevisionId?: string | null,
  ): any {
    const snapshot = revision.snapshot || {};
    const storyDoc = story && story.title !== undefined ? story : null;

    return {
      _id: revision._id,
      isActive: Boolean(
        activeRevisionId && revision._id?.toString() === activeRevisionId,
      ),
      chapterId: {
        _id: chapter._id,
        chapterNumber: chapter.chapterNumber,
        title: chapter.title,
        status: chapter.status,
      },
      storyId: storyDoc
        ? {
            _id: storyDoc._id,
            title: storyDoc.title,
            slug: storyDoc.slug,
            coverUrl: storyDoc.coverUrl ?? null,
            authorId: storyDoc.authorId ?? null,
          }
        : chapter.storyId,
      authorId: storyDoc?.authorId ?? null,
      title: snapshot.title,
      content: snapshot.content,
      isFree: snapshot.isFree,
      coinPrice: snapshot.coinPrice,
      requirePreviousChapter: snapshot.requirePreviousChapter,
      wordCount: countWords(snapshot.content || ''),
      status: revision.status,
      rejectReason: revision.rejectReason ?? null,
      reviewerId: revision.reviewerId ?? null,
      reviewedAt: revision.reviewedAt ?? null,
      createdAt: revision.createdAt,
      updatedAt: revision.updatedAt,
    };
  }

  /**
   * Xem toàn bộ lịch sử các bản sửa đổi của chương (UC-15 & UC-16)
   */
  async getChapterUpdatesHistory(
    chapterId: string,
    userId: string | Types.ObjectId,
    userRole?: string,
  ): Promise<any[]> {
    if (!Types.ObjectId.isValid(chapterId)) {
      throw new BadRequestException(ErrorCode.INVALID_OBJECT_ID);
    }

    const chapter = await this.chapterModel
      .findById(chapterId)
      .select('+revisions');
    if (!chapter) {
      throw new NotFoundException(ErrorCode.CHAPTER_NOT_FOUND);
    }

    await this.verifyStoryOwnership(userId, chapter.storyId, userRole);

    const story: any = await this.storyModel
      .findById(chapter.storyId)
      .select('title slug coverUrl authorId')
      .populate('authorId', 'displayName avatarUrl')
      .lean();

    const activeRevisionId = getActiveRevision(
      (chapter.revisions || []) as any[],
    )?._id?.toString();

    return [...((chapter.revisions || []) as any[])]
      .reverse()
      .map((revision) =>
        this.buildRevisionHistoryItem(
          revision,
          chapter,
          story,
          activeRevisionId,
        ),
      );
  }

  /**
   * Xem danh sách tất cả lịch sử sửa đổi của các chương (UC-15 & UC-16)
   * Tác giả xem tất cả các bản chỉnh sửa thuộc truyện của mình, có thể lọc theo storyId, chapterId, status, search
   */
  private chapterRevisionHistory(
    chapter: any,
    status: string | undefined,
    search: string | undefined,
  ): any[] {
    const records: any[] = [];
    const story = chapter.storyId;
    const activeRevisionId = getActiveRevision(
      (chapter.revisions || []) as any[],
    )?._id?.toString();
    for (const revision of (chapter.revisions || []) as any[]) {
      if (status && revision.status !== status) continue;

      const snapshot = revision.snapshot || {};
      if (
        search &&
        !String(snapshot.title || '')
          .toLowerCase()
          .includes(search)
      ) {
        continue;
      }

      records.push(
        this.buildRevisionHistoryItem(
          revision,
          chapter,
          story,
          activeRevisionId,
        ),
      );
    }
    return records;
  }

  private async resolveHistoryStoryId(
    storyId: string,
  ): Promise<Types.ObjectId | null> {
    if (Types.ObjectId.isValid(storyId)) {
      return new Types.ObjectId(storyId);
    } else {
      const foundStory = await this.storyModel
        .findOne({ slug: storyId.trim() })
        .select('_id')
        .lean();
      if (foundStory) {
        return foundStory._id as Types.ObjectId;
      }
    }
    return null;
  }

  private async applyHistoryChapterFilter(
    chapterFilter: any,
    chapterId: string,
  ): Promise<boolean> {
    if (Types.ObjectId.isValid(chapterId)) {
      chapterFilter._id = new Types.ObjectId(chapterId);
    } else if (!isNaN(Number(chapterId))) {
      const foundCh = await this.chapterModel
        .findOne({
          ...(chapterFilter.storyId ? { storyId: chapterFilter.storyId } : {}),
          chapterNumber: Number(chapterId),
        })
        .select('_id')
        .lean();
      if (!foundCh) return false;
      chapterFilter._id = foundCh._id;
    }
    return true;
  }

  async getAllChapterUpdatesHistory(
    userId: string | Types.ObjectId,
    userRole?: string,
    query?: {
      storyId?: string;
      chapterId?: string;
      status?: string;
      search?: string;
      page?: number;
      limit?: number;
    },
  ) {
    const isAdmin =
      userRole === UserRole.ADMIN || userRole === UserRole.MANAGER;

    const page = Math.max(1, query?.page || 1);
    const limit = Math.min(100, Math.max(1, query?.limit || 20));
    const skip = (page - 1) * limit;

    const emptyResult = {
      items: [],
      total: 0,
      page,
      limit,
      totalPages: 1,
    };

    const chapterFilter: any = { 'revisions.0': { $exists: true } };

    let restrictedStoryIds: Types.ObjectId[] | null = null;
    if (!isAdmin) {
      const ownedStories = await this.storyModel
        .find({ authorId: new Types.ObjectId(userId.toString()) })
        .select('_id')
        .lean();
      restrictedStoryIds = ownedStories.map((s) => s._id as Types.ObjectId);
    }

    let resolvedStoryId: Types.ObjectId | null = null;
    if (query?.storyId) {
      resolvedStoryId = await this.resolveHistoryStoryId(query.storyId);
      if (!resolvedStoryId) return emptyResult;
    }

    if (restrictedStoryIds) {
      if (resolvedStoryId) {
        const owned = restrictedStoryIds.some(
          (id) => id.toString() === resolvedStoryId!.toString(),
        );
        if (!owned) return emptyResult;
        chapterFilter.storyId = resolvedStoryId;
      } else {
        chapterFilter.storyId = { $in: restrictedStoryIds };
      }
    } else if (resolvedStoryId) {
      chapterFilter.storyId = resolvedStoryId;
    }

    if (
      query?.chapterId &&
      !(await this.applyHistoryChapterFilter(chapterFilter, query.chapterId))
    )
      return emptyResult;

    const chapters: any[] = await this.chapterModel
      .find(chapterFilter)
      .select('+revisions chapterNumber title status storyId')
      .populate({
        path: 'storyId',
        select: 'title slug coverUrl authorId',
        populate: {
          path: 'authorId',
          select: 'displayName avatarUrl',
        },
      })
      .lean();

    const search = query?.search?.trim().toLowerCase();

    const records = chapters.flatMap((chapter) =>
      this.chapterRevisionHistory(chapter, query?.status, search),
    );

    records.sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );

    const total = records.length;

    return {
      items: records.slice(skip, skip + limit),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
    };
  }

  /**
   * Khôi phục một bản chỉnh sửa cũ thành bản nháp mới (phải qua duyệt lại).
   */
  async restoreChapterRevision(
    userId: string | Types.ObjectId,
    chapterId: string,
    revisionId: string,
    userRole?: string,
  ): Promise<any> {
    if (
      !Types.ObjectId.isValid(chapterId) ||
      !Types.ObjectId.isValid(revisionId)
    ) {
      throw new BadRequestException(ErrorCode.INVALID_OBJECT_ID);
    }

    const chapter = await this.chapterModel
      .findById(chapterId)
      .select('+revisions');
    if (!chapter) {
      throw new NotFoundException(ErrorCode.CHAPTER_NOT_FOUND);
    }

    await this.verifyStoryOwnership(userId, chapter.storyId, userRole);

    const revisions = (chapter.revisions || []) as any[];
    const target = revisions.find(
      (revision) => revision._id?.toString() === revisionId,
    );
    if (!target) {
      throw new NotFoundException('Không tìm thấy bản chỉnh sửa cần khôi phục');
    }

    if (getActiveRevision(revisions)) {
      throw new ConflictException(
        'Đang có bản chỉnh sửa khác. Vui lòng hủy hoặc rút bản đó trước khi khôi phục bản cũ.',
      );
    }

    this.assertWritingContent(target.snapshot.title, target.snapshot.content);
    const now = new Date();
    revisions.push({
      snapshot: this.cloneRevisionSnapshot(target.snapshot),
      status: RevisionStatus.DRAFT,
      createdAt: now,
      updatedAt: now,
    } as any);

    trimRevisions(revisions);
    await chapter.save();

    return this.buildChapterResponse(chapter._id);
  }
}
