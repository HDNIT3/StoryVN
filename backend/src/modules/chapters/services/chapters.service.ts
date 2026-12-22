import {
  isPublicStory,
  PUBLIC_STORY_FILTER,
} from '../../stories/services/story-access.js';
import { assertStoryAllowsChapterReview } from './chapter-review-policy.js';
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
import {
  countChapterWords as countWords,
  chapterContentError,
} from '../chapter-writing.js';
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
import {
  checkRevisionSchedule,
  prepareSchedule,
  checkSubmissionDate,
  futureDate,
} from '../chapter-schedule.js';
import {
  ChapterReleaseService,
  updateStoryChapterStats,
} from './chapter-release.service.js';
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
import type { PublicChaptersQueryDto } from '../dto/public-chapters-query.dto.js';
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
    if (!title?.trim() || title.trim().length > 255)
      throw new BadRequestException('Tiêu đề chương phải từ 1 đến 255 ký tự');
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
    @Optional() private readonly releaseService?: ChapterReleaseService,
  ) {}

  private getTodayDateKey(): string {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  }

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

    const wordCount = this.countChapterWords(dto.content);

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

    const { isFree, coinPrice, requirePreviousChapter } =
      initialChapterPricing(dto);

    const action = dto.action || ChapterAction.DRAFT;
    if (action === ChapterAction.SUBMIT) assertStoryAllowsChapterReview(story);
    const status =
      action === ChapterAction.SUBMIT
        ? ChapterStatus.PENDING_REVIEW
        : ChapterStatus.DRAFT;

    if (action === ChapterAction.SUBMIT) {
      await this.assertBulkChapterContinuity(String(story._id), [
        {
          storyId: story._id,
          chapterNumber,
          status: ChapterStatus.DRAFT,
        } as ChapterDocument,
      ]);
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
      ...(dto.publishAt === undefined
        ? {}
        : { publishAt: futureDate(dto.publishAt) }),
      viewCount: 0,
    });

    const saved = await this.storyModel.db.transaction(async (session) => {
      const parent = await this.storyModel.updateOne(
        { _id: story._id },
        { $inc: { __v: 1 } },
        { session, timestamps: false },
      );
      if (!parent.matchedCount)
        throw new NotFoundException(ErrorCode.STORY_NOT_FOUND);
      return chapter.save({ session });
    });

    await this.updateStoryStats(story._id);

    if (status === ChapterStatus.PENDING_REVIEW) {
      await this.notifyChapterSubmitted(story, saved, userId);
    }

    return saved;
  }

  private async applyChapterListFilter(
    filter: Record<string, any>,
    storyId: Types.ObjectId,
    status: ChapterStatus | undefined,
    canManage: boolean,
  ): Promise<void> {
    if (!canManage) {
      const firstUnreleased = await this.chapterModel
        .findOne({
          storyId,
          $or: [{ status: { $ne: ChapterStatus.PUBLISHED } }],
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
      if (
        status === ChapterStatus.PENDING_REVIEW ||
        status === ChapterStatus.SCHEDULED
      ) {
        filter.$or = [{ status }, { 'revisions.status': status }];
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

    this.applyChapterSearch(filter, query.search);
    const sortBy = query.sortBy || 'chapterNumber';
    const sortOrder = query.order === 'desc' ? -1 : 1;
    const sortObj: Record<string, any> = { [sortBy]: sortOrder };

    const total = await this.chapterModel.countDocuments(filter);

    const canManage = isOwner || isAdminOrManager;
    const page =
      query.page && query.limit
        ? Math.min(query.page, Math.max(1, Math.ceil(total / query.limit)))
        : 1;

    let queryBuilder = this.chapterModel
      .find(filter)
      .select(canManage ? '-content +revisions' : '-content -publishAt')
      .sort(sortObj);

    if (query.page && query.limit) {
      const skip = (page - 1) * query.limit;
      queryBuilder = queryBuilder.skip(skip).limit(query.limit);
    }

    const rawItems = await queryBuilder.lean().exec();
    let items: any[] = rawItems;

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

      const blockedAt = allStoryChapters
        .filter((c) => c.status !== ChapterStatus.PUBLISHED)
        .sort((a, b) => a.chapterNumber - b.chapterNumber)[0]?.chapterNumber;
      items = items.map((item) => ({
        ...item,
        waitingForChapter:
          blockedAt && blockedAt < item.chapterNumber ? blockedAt : null,
      }));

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
      page,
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

  private async assertChapterReleased(
    chapter: ChapterDocument,
    storyId: Types.ObjectId,
    canManage: boolean,
    chapterNumber: number,
  ): Promise<void> {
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
          $or: [{ status: { $ne: ChapterStatus.PUBLISHED } }],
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
    if (!isOwner && !isAdminOrManager) delete chapterObj.publishAt;
    chapterObj.wordCount = this.countChapterWords(chapterObj.content);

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
      .select(dto.scheduleAction === 'CANCEL_TO_DRAFT'
        ? '+revisions +scheduledReviewerId +scheduledReviewedAt'
        : '+revisions');
    if (!chapter) {
      throw new NotFoundException(ErrorCode.CHAPTER_NOT_FOUND);
    }

    chapter.$where = { status: chapter.status, updatedAt: chapter.updatedAt };
    const story = await this.verifyStoryOwnership(
      userId,
      chapter.storyId,
      userRole,
    );

    if (
      dto.action === ChapterAction.SUBMIT ||
      dto.scheduleAction === 'PUBLISH_NOW'
    ) {
      assertStoryAllowsChapterReview(story);
    }

    prepareSchedule(chapter, dto);
    if (dto.scheduleAction) {
      this.updateDraftPricing(chapter, dto);
      await this.saveChapterEdit(chapter);
      if (dto.scheduleAction === 'PUBLISH_NOW') {
        await this.releaseService?.releaseAndNotifyStoryChapters(
          chapter.storyId,
        );
      }
      return this.buildChapterResponse(chapter._id);
    }

    if (!this.chapterHasOfficialVersion(chapter)) {
      return this.updateDraftChapter(chapter, dto, story, userId);
    }

    return this.updateOfficialChapter(chapter, dto, story, userId);
  }

  private updateDraftPricing(
    chapter: ChapterDocument,
    dto: UpdateChapterDto,
  ): void {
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

    if (
      dto.action === ChapterAction.WITHDRAW &&
      chapter.status !== ChapterStatus.PENDING_REVIEW
    ) {
      throw new ConflictException(
        'Trạng thái chương đã thay đổi. Vui lòng tải lại trước khi rút yêu cầu duyệt.',
      );
    }
    if (
      chapter.status === ChapterStatus.PENDING_REVIEW &&
      dto.action === ChapterAction.DRAFT
    ) {
      throw new ConflictException(
        'Vui lòng rút yêu cầu duyệt trước khi lưu lại thành bản nháp.',
      );
    }
    if (
      dto.action !== ChapterAction.WITHDRAW ||
      dto.title !== undefined ||
      dto.content !== undefined
    ) {
      this.assertWritingContent(
        dto.title ?? chapter.title,
        dto.content ?? chapter.content,
      );
    }
    if (dto.action === ChapterAction.SUBMIT) {
      await this.assertBulkChapterContinuity(String(chapter.storyId), [
        chapter,
      ]);
    }
    this.updateDraftContent(chapter, dto);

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

  private assertOfficialChapterIdentity(
    chapter: ChapterDocument,
    dto: UpdateChapterDto,
  ): void {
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
    if (
      dto.action !== ChapterAction.WITHDRAW ||
      dto.title !== undefined ||
      dto.content !== undefined
    )
      this.assertWritingContent(merged.title, merged.content);

    const contentChanged =
      merged.title !== base.title || merged.content !== base.content;
    checkRevisionSchedule(chapter, contentChanged);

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
    if (dto.action === ChapterAction.WITHDRAW) {
      if (activeRevision?.status !== RevisionStatus.PENDING_REVIEW)
        throw new ConflictException(
          'Bản sửa không còn chờ duyệt. Vui lòng tải lại.',
        );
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

  private async saveChapterEdit(
    chapter: ChapterDocument,
  ): Promise<ChapterDocument> {
    try {
      return await chapter.save();
    } catch (error) {
      if (
        ['DocumentNotFoundError', 'VersionError'].includes(
          (error as Error).name,
        )
      ) {
        throw new ConflictException(
          'Chương vừa được cập nhật ở nơi khác. Vui lòng tải lại trang trước khi tiếp tục.',
        );
      }
      throw error;
    }
  }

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

    const existingApprovedNumbers = await this.chapterModel
      .find({
        storyId: storyObjectId,
        status: {
          $in: [
            ChapterStatus.PUBLISHED,
            ChapterStatus.SCHEDULED,
            ChapterStatus.PENDING_REVIEW,
          ],
        },
      })
      .select('chapterNumber')
      .lean();
    const approvedSet = new Set(
      existingApprovedNumbers.map((c) => c.chapterNumber),
    );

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
      await this.chapterModel.db.transaction(async (session) => {
        for (const chapter of chapters) await chapter.save({ session });
      });
    } catch (error) {
      if (
        ['DocumentNotFoundError', 'VersionError'].includes(
          (error as Error).name,
        )
      )
        throw new ConflictException(
          'Trạng thái chương đã thay đổi. Chưa lưu nhóm chương; vui lòng tải lại.',
        );
      throw error;
    }
  }

  async bulkWithdrawChapters(
    userId: string | Types.ObjectId,
    chapterIds: string[],
    userRole?: string,
  ) {
    if (
      !chapterIds?.length ||
      chapterIds.some((id) => !Types.ObjectId.isValid(id)) ||
      new Set(chapterIds).size !== chapterIds.length
    ) {
      throw new BadRequestException('Danh sách chương không hợp lệ');
    }
    const chapters = await this.chapterModel
      .find({ _id: { $in: chapterIds } })
      .select('+revisions');
    if (chapters.length !== chapterIds.length)
      throw new NotFoundException('Có chương không tồn tại');
    for (const chapter of chapters) {
      await this.verifyStoryOwnership(userId, chapter.storyId, userRole);
      const revision = getActiveRevision(chapter.revisions);
      const pending = this.chapterHasOfficialVersion(chapter)
        ? revision?.status === RevisionStatus.PENDING_REVIEW
        : chapter.status === ChapterStatus.PENDING_REVIEW;
      if (!pending)
        throw new ConflictException(
          `Chương ${chapter.chapterNumber} không còn chờ duyệt. Vui lòng tải lại.`,
        );
    }
    for (const chapter of chapters) {
      chapter.$where = { status: chapter.status, updatedAt: chapter.updatedAt };
      if (this.chapterHasOfficialVersion(chapter)) {
        const revision = getActiveRevision(chapter.revisions)!;
        revision.status = RevisionStatus.DRAFT;
        revision.updatedAt = new Date();
      } else {
        chapter.status = ChapterStatus.DRAFT;
        chapter.rejectReason = null;
      }
    }
    await this.saveChapterBatch(chapters);
    for (const storyId of new Set(
      chapters.map((chapter) => String(chapter.storyId)),
    ))
      await this.updateStoryStats(new Types.ObjectId(storyId));
    return {
      withdrawnCount: chapters.length,
      message: `Đã rút yêu cầu duyệt ${chapters.length} chương. Các chương sau vẫn chờ và phải đợi các chương trước được duyệt.`,
    };
  }

  private stageBulkChapter(chapter: ChapterDocument, now: Date): boolean {
    let changed = false;

    if (
      chapter.status === ChapterStatus.DRAFT ||
      chapter.status === ChapterStatus.REJECTED
    ) {
      chapter.status = ChapterStatus.PENDING_REVIEW;
      chapter.rejectReason = null;
      changed = true;
    } else {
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
      checkSubmissionDate(chapter);
      const revision = getActiveRevision(chapter.revisions);
      const snapshot = this.chapterHasOfficialVersion(chapter)
        ? revision?.snapshot
        : chapter;
      if (
        !snapshot ||
        (this.chapterHasOfficialVersion(chapter) &&
          ![RevisionStatus.DRAFT, RevisionStatus.REJECTED].includes(
            revision!.status,
          ))
      ) {
        throw new BadRequestException(
          `Chương ${chapter.chapterNumber} không ở trạng thái có thể gửi duyệt`,
        );
      }
      try {
        this.assertWritingContent(snapshot.title, snapshot.content);
      } catch (error) {
        throw new BadRequestException(
          `Chương ${chapter.chapterNumber}: ${(error as Error).message}`,
        );
      }
    }
    for (const chapter of chapters) {
      if (
        !this.chapterHasOfficialVersion(chapter) &&
        ![ChapterStatus.DRAFT, ChapterStatus.REJECTED].includes(chapter.status)
      ) {
        throw new BadRequestException(
          `Chương ${chapter.chapterNumber} không ở trạng thái có thể gửi duyệt`,
        );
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

    const storyIds = [...new Set(chapters.map((c) => c.storyId.toString()))];
    const storyMap = new Map<string, StoryDocument>();
    for (const sId of storyIds) {
      const story = await this.verifyStoryOwnership(userId, sId, userRole);
      assertStoryAllowsChapterReview(story);
      storyMap.set(sId, story);
    }

    if (
      new Set(validIds).size !== chapterIds.length ||
      chapters.length !== validIds.length
    ) {
      throw new BadRequestException(
        'Danh sách chương không hợp lệ hoặc có chương không tồn tại',
      );
    }
    this.assertBulkSubmissionContent(chapters);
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

    if (chapter.status === ChapterStatus.SCHEDULED) {
      throw new BadRequestException('Hãy hủy lịch trước khi xóa chương.');
    }
    if (chapter.status === ChapterStatus.PUBLISHED) {
      throw new BadRequestException(
        'Không thể xóa chương đã xuất bản. Bạn chỉ có thể gỡ duyệt hoặc tạm ẩn chương.',
      );
    }

    const publishedLaterChapter = await this.chapterModel
      .findOne({
        storyId: chapter.storyId,
        chapterNumber: { $gt: chapter.chapterNumber },
        status: { $in: [ChapterStatus.PUBLISHED, ChapterStatus.SCHEDULED] },
      })
      .sort({ chapterNumber: 1 })
      .lean();

    if (publishedLaterChapter) {
      throw new BadRequestException(
        `Không thể xóa Chương ${chapter.chapterNumber} vì Chương ${publishedLaterChapter.chapterNumber} phía sau đã đăng hoặc đang chờ đăng. Hãy gỡ duyệt hoặc hủy lịch chương đó trước.`,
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

    const result = await this.chapterModel.deleteOne({
      _id: chapter._id,
      status: chapter.status,
      updatedAt: chapter.updatedAt,
    });
    if (!result.deletedCount)
      throw new ConflictException(
        'Chương đã thay đổi. Vui lòng tải lại trước khi xóa.',
      );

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

  private lockedChapterBoundary(existingChapters: ChapterDocument[]): number {
    let maxLockedChapterNumber = 0;
    for (const ch of existingChapters) {
      if (
        (ch.status === ChapterStatus.SCHEDULED ||
          this.chapterHasOfficialVersion(ch)) &&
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

    const bulkFinalOps = changedOrders.map((item) => ({
      updateOne: {
        filter: { _id: new Types.ObjectId(item.chapterId), storyId: story._id },
        update: { $set: { chapterNumber: item.chapterNumber } },
      },
    }));

    await this.chapterModel.bulkWrite(bulkFinalOps);

    await this.updateStoryStats(story._id);

    return {
      success: true,
      message: 'Cập nhật thứ tự chương thành công',
    };
  }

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

  private applyChapterSearch(filter: Record<string, any>, search?: string) {
    const keyword = search?.trim();
    if (!keyword) return;
    const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const numberText = keyword.replace(/^(?:chương|chuong|#)\s*/i, '');
    filter.$and = [
      ...(filter.$and || []),
      {
        $or: [
          { title: { $regex: escaped, $options: 'i' } },
          ...(/^\d+$/.test(numberText)
            ? [{ chapterNumber: Number(numberText) }]
            : []),
        ],
      },
    ];
  }

  private async resolvePublicChapterPage(
    filter: Record<string, any>,
    options: PublicChaptersQueryDto | undefined,
    total: number,
  ) {
    const limit = options?.limit || 10;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    let page = Math.min(options?.page || 1, totalPages);
    if (options?.aroundChapter && !options.page && !options.search?.trim()) {
      const preceding = await this.chapterModel.countDocuments({
        ...filter,
        $and: [
          ...(filter.$and || []),
          {
            chapterNumber: {
              [options.order === 'desc' ? '$gt' : '$lt']: options.aroundChapter,
            },
          },
        ],
      });
      page = Math.min(Math.floor(preceding / limit) + 1, totalPages);
    }

    return { page, limit, totalPages };
  }

  async getChaptersBySlug(
    slug: string,
    options?: PublicChaptersQueryDto,
    userId?: string | Types.ObjectId,
    userRole?: string,
  ) {
    const story = await this.storyModel.findOne({ slug }).lean();
    if (!story) {
      throw new NotFoundException(ErrorCode.STORY_NOT_FOUND);
    }
    this.assertStoryReadable(story, userId, userRole);

    // BẢO VỆ TÍNH LIÊN TỤC: Tìm chương đầu tiên chưa phát hành tới độc giả (để không bị miss chương)
    const firstUnreleased = await this.chapterModel
      .findOne({
        storyId: story._id,
        $or: [{ status: { $ne: ChapterStatus.PUBLISHED } }],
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
    if (options?.scope === 'reader') {
      const canManage =
        Boolean(userId && story.authorId?.toString() === userId.toString()) ||
        userRole === UserRole.ADMIN ||
        userRole === UserRole.MANAGER;
      if (canManage) {
        delete filter.chapterNumber;
        filter.status = { $ne: ChapterStatus.SCHEDULED };
      }
    }
    this.applyChapterSearch(filter, options?.search);
    const sortOrder = options?.order === 'desc' ? -1 : 1;

    const total = await this.chapterModel.countDocuments(filter);
    const { page, limit, totalPages } = await this.resolvePublicChapterPage(
      filter,
      options,
      total,
    );

    let queryBuilder = this.chapterModel
      .find(filter)
      .select(
        'chapterNumber title wordCount viewCount isFree coinPrice createdAt updatedAt',
      )
      .sort({ chapterNumber: sortOrder });

    if (options?.page || options?.aroundChapter) {
      queryBuilder = queryBuilder.skip((page - 1) * limit).limit(limit);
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
      page,
      limit:
        options?.page || options?.aroundChapter
          ? limit
          : options?.limit || total,
      totalPages,
      story: {
        _id: story._id,
        title: story.title,
        slug: story.slug,
      },
    };
  }

  private async chapterNavigationFilter(
    storyId: Types.ObjectId,
    canManage: boolean,
  ) {
    const readerNavFilter: any = {
      storyId,
      status: ChapterStatus.PUBLISHED,
    };

    if (!canManage) {
      const firstUnreleasedForNav = await this.chapterModel
        .findOne({
          storyId,
          $or: [{ status: { $ne: ChapterStatus.PUBLISHED } }],
        })
        .sort({ chapterNumber: 1 })
        .lean();

      if (firstUnreleasedForNav) {
        readerNavFilter.chapterNumber = {
          $lt: firstUnreleasedForNav.chapterNumber,
        };
      }
    }

    return canManage
      ? { storyId, status: { $ne: ChapterStatus.SCHEDULED } }
      : readerNavFilter;
  }

  async getChapterByStorySlugAndNumber(
    slug: string,
    chapterNumber: number,
    userId?: string | Types.ObjectId,
    userRole?: string,
    includeChapterList = true,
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

    if (chapter.status === ChapterStatus.SCHEDULED)
      throw new ForbiddenException(ErrorCode.CHAPTER_FORBIDDEN);
    await this.assertChapterReleased(
      chapter,
      story._id,
      Boolean(isOwner || isAdminOrManager),
      chapterNumber,
    );

    let isUnlocked = true;
    if (
      !chapter.isFree &&
      chapter.coinPrice > 0 &&
      !isOwner &&
      !isAdminOrManager
    ) {
      isUnlocked = await this.isChapterUnlockedByUser(chapter._id, userId);
    }

    const navFilter = await this.chapterNavigationFilter(
      story._id,
      Boolean(isOwner || isAdminOrManager),
    );

    const [prevChapter, nextChapter, allChaptersList, chapterCount] =
      await Promise.all([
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
        includeChapterList
          ? this.chapterModel
              .find(navFilter)
              .sort({ chapterNumber: 1 })
              .select('_id chapterNumber title isFree coinPrice')
              .lean()
          : Promise.resolve([]),
        this.chapterModel.countDocuments(navFilter),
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
      viewCount: chapter.viewCount || 0,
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
      chapterCount,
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

  private async assertPreviousChapterUnlocked(
    chapter: ChapterDocument,
    storyId: Types.ObjectId,
    userObjectId: Types.ObjectId,
  ): Promise<void> {
    if (chapter.requirePreviousChapter && chapter.chapterNumber > 1) {
      const prevChapter = await this.chapterModel
        .findOne({
          storyId,
          chapterNumber: { $lt: chapter.chapterNumber },
          status: ChapterStatus.PUBLISHED,
          isFree: false,
          coinPrice: { $gt: 0 },
        })
        .sort({ chapterNumber: -1 })
        .select('_id chapterNumber title')
        .lean();

      if (prevChapter) {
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

    if (chapter.status !== ChapterStatus.PUBLISHED) {
      throw new NotFoundException(ErrorCode.CHAPTER_NOT_FOUND);
    }

    const unreleasedPrev = await this.chapterModel
      .findOne({
        storyId: story._id,
        chapterNumber: { $lt: chapter.chapterNumber },
        $or: [{ status: { $ne: ChapterStatus.PUBLISHED } }],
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
          viewCount: chapter.viewCount || 0,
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

  async recordChapterView(
    chapterId: string,
    userId?: string | Types.ObjectId,
    userRole?: string,
  ) {
    if (!Types.ObjectId.isValid(chapterId))
      throw new BadRequestException(ErrorCode.INVALID_OBJECT_ID);
    const chapter = await this.chapterModel.findById(chapterId).lean();
    if (!chapter) throw new NotFoundException(ErrorCode.CHAPTER_NOT_FOUND);
    const story = await this.storyModel.findById(chapter.storyId).lean();
    if (!story) throw new NotFoundException(ErrorCode.STORY_NOT_FOUND);
    this.assertStoryReadable(story, userId, userRole);
    const canManage = Boolean(
      (userId && story.authorId.toString() === userId.toString()) ||
      userRole === UserRole.ADMIN ||
      userRole === UserRole.MANAGER,
    );
    if (chapter.status === ChapterStatus.SCHEDULED)
      throw new ForbiddenException(ErrorCode.CHAPTER_FORBIDDEN);
    await this.assertChapterReleased(
      chapter,
      story._id,
      canManage,
      chapter.chapterNumber,
    );
    if (
      !chapter.isFree &&
      chapter.coinPrice > 0 &&
      !canManage &&
      !(await this.isChapterUnlockedByUser(chapter._id, userId))
    ) {
      throw new ForbiddenException(ErrorCode.CHAPTER_FORBIDDEN);
    }
    const date = this.getTodayDateKey();
    return this.chapterModel.db.transaction(async (session) => {
      const updated = await this.chapterModel
        .findOneAndUpdate(
          { _id: chapter._id },
          { $inc: { viewCount: 1 } },
          { returnDocument: 'after', timestamps: false, session },
        )
        .select('viewCount')
        .lean();
      if (!updated) throw new NotFoundException(ErrorCode.CHAPTER_NOT_FOUND);
      const updatedStory = await this.storyModel.updateOne(
        { _id: story._id },
        { $inc: { 'stats.viewCount': 1 } },
        { timestamps: false, session },
      );
      if (!updatedStory.matchedCount)
        throw new NotFoundException(ErrorCode.STORY_NOT_FOUND);
      await this.storyDailyViewModel.updateOne(
        { storyId: story._id, date },
        { $inc: { views: 1 } },
        { upsert: true, session },
      );
      return { viewCount: updated.viewCount };
    });
  }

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
    if (storyId && !Types.ObjectId.isValid(storyId))
      throw new BadRequestException(ErrorCode.INVALID_OBJECT_ID);
    const unlocks = await this.chapterUnlockModel.aggregate<{
      chapterId: Types.ObjectId;
    }>([
      { $match: { userId: userObjectId } },
      {
        $lookup: {
          from: 'chapters',
          localField: 'chapterId',
          foreignField: '_id',
          as: 'chapter',
        },
      },
      { $unwind: '$chapter' },
      ...(storyId
        ? [{ $match: { 'chapter.storyId': new Types.ObjectId(storyId) } }]
        : []),
      {
        $lookup: {
          from: 'stories',
          localField: 'chapter.storyId',
          foreignField: '_id',
          as: 'story',
        },
      },
      { $unwind: '$story' },
      {
        $match: {
          'story.status': PUBLIC_STORY_FILTER.status,
          'story.visibility': PUBLIC_STORY_FILTER.visibility,
          'story.hiddenByModerator': { $ne: true },
        },
      },
      { $project: { chapterId: 1 } },
    ]);

    const purchasedChapterIds = unlocks.map((u) => u.chapterId.toString());

    return {
      purchasedChapterIds,
      total: purchasedChapterIds.length,
    };
  }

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

    const canManage =
      String(story.authorId) === String(userId) ||
      userRole === UserRole.ADMIN ||
      userRole === UserRole.MANAGER;
    await this.assertChapterReleased(
      chapter as ChapterDocument,
      story._id,
      canManage,
      chapter.chapterNumber,
    );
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
      const publicStoryIds = await this.storyModel.distinct(
        '_id',
        PUBLIC_STORY_FILTER,
      );
      const matchingStories = await this.storyModel
        .find({
          ...PUBLIC_STORY_FILTER,
          title: { $regex: keyword, $options: 'i' },
        })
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
        .find({ $or: chapterFilter, storyId: { $in: publicStoryIds } })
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
          select:
            'title slug coverUrl authorId status visibility hiddenByModerator',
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
        const available = isPublicStory(story);
        return {
          _id: u._id,
          coinPrice: u.coinPrice,
          unlockedAt: u.unlockedAt,
          chapter:
            chapter && available
              ? {
                  _id: chapter._id,
                  chapterNumber: chapter.chapterNumber,
                  title: chapter.title,
                  coinPrice: chapter.coinPrice,
                  isFree: chapter.isFree,
                }
              : null,
          story:
            story && available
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

    const items = [...((chapter.revisions || []) as any[])]
      .reverse()
      .map((revision) =>
        this.buildRevisionHistoryItem(
          revision,
          chapter,
          story,
          activeRevisionId,
        ),
      );
    return this.populateRevisionReviewers(items);
  }

  private async populateRevisionReviewers(items: any[]) {
    await this.chapterModel.populate(items, {
      path: 'reviewerId',
      model: 'User',
      select: 'displayName',
      options: { lean: true },
    });
    return items;
  }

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
      items: await this.populateRevisionReviewers(records.slice(skip, skip + limit)),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
    };
  }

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
    if (chapter.status === ChapterStatus.SCHEDULED)
      throw new ConflictException('Vui lòng hủy lịch trước khi khôi phục.');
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
