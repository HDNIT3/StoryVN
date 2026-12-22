import { escapeRegex } from '../../../common/utils/regex.util.js';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  buildPaginationMeta,
  PaginatedResult,
} from '../../../common/dto/pagination.dto.js';
import { ErrorCode } from '../../../common/enums/error-code.enum.js';
import { RevisionStatus } from '../../../common/enums/revision-status.enum.js';
import { countChapterWords as countWords } from '../chapter-writing.js';
import {
  getActiveRevision,
  getLatestRevisionWithStatus,
  hasRevisionWithStatus,
  toRevisionView,
  trimRevisions,
} from '../../../common/utils/revision.util.js';
import { NotificationsService } from '../../notifications/notifications.service.js';
import { NotificationType } from '../../notifications/schemas/notification.schema.js';
import { Story, StoryDocument, StoryStatus, StoryVisibility } from '../../stories/schemas/story.schema.js';
import {
  Chapter,
  ChapterDocument,
  ChapterStatus,
} from '../schemas/chapter.schema.js';
import { AdminChapterModerationReasonDto } from '../dto/admin-chapter-moderation-reason.dto.js';
import { AdminQueryChaptersDto } from '../dto/admin-query-chapters.dto.js';
import { AdminRejectChapterDto } from '../dto/admin-reject-chapter.dto.js';
import { ChapterReleaseService, updateStoryChapterStats } from './chapter-release.service.js';
import { assertStoryAllowsChapterReview } from './chapter-review-policy.js';

@Injectable()
export class AdminChaptersService {
  constructor(
    @InjectModel(Chapter.name)
    private readonly chapterModel: Model<ChapterDocument>,
    @InjectModel(Story.name)
    private readonly storyModel: Model<StoryDocument>,
    private readonly notificationsService: NotificationsService,
    @Optional()
    private readonly chapterReleaseService?: ChapterReleaseService,
  ) {}

  private async loadModeration(id: string): Promise<ChapterDocument> {
    const stored = await this.chapterModel.findById(id).select('+revisions').lean();
    if (!stored) throw new NotFoundException(ErrorCode.CHAPTER_NOT_FOUND);
    const document = this.chapterModel.hydrate(stored);
    if (!document.revisions) document.revisions = [];
    this.prepareModeration(document, stored);
    return document;
  }

  private prepareModeration(
    document: ChapterDocument,
    stored: { status: string; updatedAt?: Date; revisions?: unknown } = document.toObject(),
  ) {
    const pending = getLatestRevisionWithStatus(document.revisions || [], [RevisionStatus.PENDING_REVIEW]);
    if (document.status !== ChapterStatus.PENDING_REVIEW && !pending) {
      throw new ConflictException('Nội dung không còn chờ duyệt. Vui lòng tải lại.');
    }
    document.$where = {
      status: stored.status,
      updatedAt: stored.updatedAt,
      revisions: Object.prototype.hasOwnProperty.call(stored, 'revisions') ? stored.revisions : { $exists: false },
    };
  }

  private async saveModeration(document: ChapterDocument) {
    try {
      await document.save();
    } catch (error) {
      if (['DocumentNotFoundError', 'VersionError'].includes((error as Error).name)) {
        throw new ConflictException('Nội dung vừa thay đổi. Vui lòng tải lại trước khi duyệt.');
      }
      throw error;
    }
  }

  private async updateStoryStats(
    storyId: Types.ObjectId,
  ): Promise<{ chapterCount: number; wordCount: number }> {
    return updateStoryChapterStats(this.chapterModel, this.storyModel, storyId);
  }

  private mapChapterRevision(revision: any, chapter: any): any {
    if (!revision) return null;
    const snapshot = revision.snapshot || {};
    return toRevisionView(revision, {
      chapterId: chapter._id,
      storyId: chapter.storyId?._id ?? chapter.storyId,
      wordCount: countWords(snapshot.content || ''),
    });
  }

  private cloneChapterSnapshot(snapshot: any): Record<string, any> {
    const plain = snapshot?.toObject ? snapshot.toObject() : { ...(snapshot || {}) };
    delete plain._id;
    return plain;
  }

  private applyChapterSnapshot(
    chapter: ChapterDocument,
    snapshot: Record<string, any>,
  ): void {
    chapter.title = snapshot.title;
    chapter.content = snapshot.content;
    chapter.wordCount = countWords(snapshot.content || '');
  }

  async findAll(query: AdminQueryChaptersDto): Promise<PaginatedResult<any>> {
    const filter: Record<string, any> = {};
    const andConditions: any[] = [];

    if (query.storyId && Types.ObjectId.isValid(query.storyId)) {
      filter.storyId = new Types.ObjectId(query.storyId);
    }

    if (query.status === ChapterStatus.PENDING_REVIEW) {
      andConditions.push({
        $or: [
          { status: ChapterStatus.PENDING_REVIEW },
          { 'revisions.status': RevisionStatus.PENDING_REVIEW },
        ],
      });
    } else if (query.status === ChapterStatus.REJECTED) {
      andConditions.push({
        $or: [
          { status: ChapterStatus.REJECTED },
          { 'revisions.status': RevisionStatus.REJECTED },
        ],
      });
    } else if (query.status) {
      filter.status = query.status;
    }

    if (query.search?.trim()) {
      const searchRegex = new RegExp(escapeRegex(query.search.trim()), 'i');

      const matchedStories = await this.storyModel
        .find({
          $or: [{ title: searchRegex }, { slug: searchRegex }],
        })
        .select('_id')
        .lean()
        .exec();

      const matchedStoryIds = matchedStories.map((s) => s._id);

      const orConditions: any[] = [{ title: searchRegex }];
      if (matchedStoryIds.length > 0) {
        orConditions.push({ storyId: { $in: matchedStoryIds } });
      }

      andConditions.push({ $or: orConditions });
    }

    if (andConditions.length > 0) {
      filter.$and = andConditions;
    }

    const sortMap: Record<string, string> = {
      createdAt: 'createdAt',
      updatedAt: 'updatedAt',
      chapterNumber: 'chapterNumber',
      title: 'title',
      viewCount: 'viewCount',
    };

    const sortField = sortMap[query.sortBy || 'createdAt'] || 'createdAt';
    const sortOrder = query.sortOrder === 'asc' ? 1 : -1;
    const sort: any = { [sortField]: sortOrder };

    const page = Number(query.page) || 1;
    const limit = Number(query.limit) || 10;
    const skip = query.skip !== undefined ? query.skip : (page - 1) * limit;

    const [rawItems, totalItems] = await Promise.all([
      this.chapterModel
        .find(filter)
        .select('-content +revisions')
        .populate({
          path: 'storyId',
          select: 'title slug coverUrl authorId status visibility',
          populate: {
            path: 'authorId',
            select: 'displayName avatarUrl email role',
          },
        })
        .sort(sort)
        .skip(skip)
        .limit(limit)
        .lean()
        .exec(),
      this.chapterModel.countDocuments(filter),
    ]);

    const items = rawItems.map((item: any) => {
      const activeRevision = getActiveRevision(item.revisions);
      const pendingRevision = this.mapChapterRevision(activeRevision, item);
      delete item.revisions;
      return {
        ...item,
        pendingRevision,
        isPendingRevisionReview:
          activeRevision?.status === RevisionStatus.PENDING_REVIEW,
      };
    });

    return {
      items,
      pagination: buildPaginationMeta(totalItems, page, limit),
    };
  }

  async getCounts(storyId?: string): Promise<{
    all: number;
    pending: number;
    published: number;
    rejected: number;
    draft: number;
    hidden: number;
  }> {
    const base: Record<string, any> = {};
    if (storyId && Types.ObjectId.isValid(storyId)) {
      base.storyId = new Types.ObjectId(storyId);
    }

    const withBase = (extra: Record<string, any>) =>
      Object.keys(base).length > 0 ? { $and: [base, extra] } : extra;

    const [all, pending, published, rejected, draft, hidden] =
      await Promise.all([
        this.chapterModel.countDocuments(base),
        this.chapterModel.countDocuments(
          withBase({
            $or: [
              { status: ChapterStatus.PENDING_REVIEW },
              { 'revisions.status': RevisionStatus.PENDING_REVIEW },
            ],
          }),
        ),
        this.chapterModel.countDocuments(
          withBase({ status: ChapterStatus.PUBLISHED }),
        ),
        this.chapterModel.countDocuments(
          withBase({
            $or: [
              { status: ChapterStatus.REJECTED },
              { 'revisions.status': RevisionStatus.REJECTED },
            ],
          }),
        ),
        this.chapterModel.countDocuments(
          withBase({ status: ChapterStatus.DRAFT }),
        ),
        this.chapterModel.countDocuments(
          withBase({ status: ChapterStatus.HIDDEN }),
        ),
      ]);

    return { all, pending, published, rejected, draft, hidden };
  }

  async findById(id: string): Promise<any> {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException(ErrorCode.INVALID_OBJECT_ID);
    }

    const chapter: any = await this.chapterModel
      .findById(id)
      .select('+revisions')
      .populate({
        path: 'storyId',
        select: 'title slug coverUrl authorId status visibility',
        populate: {
          path: 'authorId',
          select: 'displayName avatarUrl email role',
        },
      })
      .lean()
      .exec();

    if (!chapter) {
      throw new NotFoundException(ErrorCode.CHAPTER_NOT_FOUND);
    }

    const activeRevision = getActiveRevision(chapter.revisions);
    const pendingRevision = this.mapChapterRevision(activeRevision, chapter);
    delete chapter.revisions;

    return {
      ...chapter,
      pendingRevision,
      isPendingRevisionReview:
        activeRevision?.status === RevisionStatus.PENDING_REVIEW,
    };
  }

  // Các chương trước phải đã duyệt. Chờ phát hành nếu còn chương đã hẹn giờ.
  private async checkPreviousChapters(chapter: ChapterDocument) {
    const unapprovedPrevChapter = await this.chapterModel
      .findOne({
        storyId: chapter.storyId,
        chapterNumber: { $lt: chapter.chapterNumber },
        status: { $ne: ChapterStatus.PUBLISHED },
      })
      .sort({ chapterNumber: 1 })
      .lean();

    if (unapprovedPrevChapter && unapprovedPrevChapter.status !== ChapterStatus.SCHEDULED) {
      const statusLabels: Record<string, string> = {
        [ChapterStatus.PENDING_REVIEW]: 'Đang chờ duyệt',
        [ChapterStatus.DRAFT]: 'Bản nháp',
        [ChapterStatus.REJECTED]: 'Bị từ chối',
        [ChapterStatus.HIDDEN]: 'Tạm ẩn',
      };
      const prevStatusLabel =
        statusLabels[unapprovedPrevChapter.status] || 'Chưa xuất bản';

      throw new BadRequestException(
        `Không thể phê duyệt Chương ${chapter.chapterNumber} vì Chương ${unapprovedPrevChapter.chapterNumber} chưa được xuất bản (đang ở trạng thái: ${prevStatusLabel}). Vui lòng phê duyệt các chương trước theo đúng thứ tự liên tục.`,
      );
    }

    const prevCount = await this.chapterModel.countDocuments({
      storyId: chapter.storyId,
      chapterNumber: { $lt: chapter.chapterNumber },
      status: { $in: [ChapterStatus.PUBLISHED, ChapterStatus.SCHEDULED] },
    });

    if (prevCount !== chapter.chapterNumber - 1) {
      throw new BadRequestException(
        `Không thể phê duyệt Chương ${chapter.chapterNumber} vì danh sách chương trước đó không liên tục (thiếu chương). Vui lòng kiểm tra lại thứ tự chương của tác phẩm.`,
      );
    }

    return Boolean(unapprovedPrevChapter);
  }

  private shouldWaitForSchedule(chapter: ChapterDocument, story: StoryDocument) {
    return story.status !== StoryStatus.PUBLISHED ||
      story.visibility !== StoryVisibility.PUBLIC || story.hiddenByModerator ||
      Boolean(chapter.publishAt && chapter.publishAt > new Date());
  }

  private async confirmSchedule(chapter: ChapterDocument, authorId: Types.ObjectId, reviewerId: string, message: string) {
    await this.saveModeration(chapter);
    await this.notificationsService.create({
      userId: String(authorId), type: NotificationType.MODERATION,
      title: 'Đã duyệt chương ' + chapter.chapterNumber,
      message, storyId: String(chapter.storyId), chapterId: String(chapter._id), actorId: reviewerId,
    }).catch(() => undefined);
    return { message, chapter: await this.findById(String(chapter._id)) };
  }
  private async approveScheduledRevision(chapter: ChapterDocument, authorId: Types.ObjectId, reviewerId: string) {
    const revision = getActiveRevision(chapter.revisions);
    if (chapter.status !== ChapterStatus.PUBLISHED || revision?.status !== RevisionStatus.PENDING_REVIEW) {
      throw new ConflictException('Chỉ hẹn cập nhật cho chương đang xuất bản có bản sửa chờ duyệt.');
    }
    revision.status = RevisionStatus.SCHEDULED;
    revision.reviewerId = new Types.ObjectId(reviewerId);
    revision.reviewedAt = new Date();
    revision.updatedAt = revision.reviewedAt;
    return this.confirmSchedule(chapter, authorId, reviewerId, 'Bản sửa đã duyệt và đang chờ đến giờ cập nhật.');
  }

  async approveChapter(id: string, reviewerId: string): Promise<any> {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException(ErrorCode.INVALID_OBJECT_ID);
    }

    const chapter = await this.loadModeration(id);

    const story = await this.storyModel.findById(chapter.storyId);
    if (!story) {
      throw new NotFoundException(ErrorCode.STORY_NOT_FOUND);
    }
    assertStoryAllowsChapterReview(story);

    const revisions = (chapter.revisions || []) as any[];

    const pendingRevision = getLatestRevisionWithStatus(revisions, [
      RevisionStatus.PENDING_REVIEW,
    ]);

    const waitForSchedule = this.shouldWaitForSchedule(chapter, story);
    if (pendingRevision && waitForSchedule) return this.approveScheduledRevision(chapter, story.authorId, reviewerId);
    if (pendingRevision) {
      chapter.publishAt = null;
      this.applyChapterSnapshot(
        chapter,
        this.cloneChapterSnapshot(pendingRevision.snapshot),
      );
      pendingRevision.snapshot.isFree = chapter.isFree;
      pendingRevision.snapshot.coinPrice = chapter.coinPrice;
      pendingRevision.snapshot.requirePreviousChapter =
        !chapter.isFree && Boolean(chapter.requirePreviousChapter);
      chapter.status = ChapterStatus.PUBLISHED;
      chapter.rejectReason = null;


      pendingRevision.status = RevisionStatus.APPROVED;
      pendingRevision.rejectReason = null;
      pendingRevision.reviewerId = new Types.ObjectId(reviewerId);
      pendingRevision.reviewedAt = new Date();
      pendingRevision.updatedAt = new Date();

      trimRevisions(revisions);
      await this.saveModeration(chapter);
      await this.updateStoryStats(story._id);

      try {
        await this.notificationsService.create({
          userId: story.authorId.toString(),
          type: NotificationType.MODERATION,
          title: '🎉 Bản chỉnh sửa chương đã được phê duyệt!',
          message: `Bản chỉnh sửa của Chương ${chapter.chapterNumber}: "${chapter.title}" của tác phẩm "${story.title}" đã được duyệt và cập nhật thành công.`,
          storyId: story._id.toString(),
          chapterId: chapter._id.toString(),
          actorId: reviewerId,
        });
      } catch {}

      return {
        message: 'Phê duyệt bản chỉnh sửa chương thành công',
        chapter: await this.findById(chapter._id.toString()),
      };
    }

    const waitingForPrevious = await this.checkPreviousChapters(chapter);
    const now = new Date();
    if (waitingForPrevious || waitForSchedule) {
      chapter.status = ChapterStatus.SCHEDULED;
      chapter.scheduledReviewerId = new Types.ObjectId(reviewerId);
      chapter.scheduledReviewedAt = now;
      chapter.rejectReason = null;
      chapter.notifyFollowersPending = false;
      return this.confirmSchedule(chapter, story.authorId, reviewerId, 'Chương đã duyệt và đang chờ phát hành.');
    }
    chapter.publishAt = null;
    chapter.status = ChapterStatus.PUBLISHED;
    chapter.rejectReason = null;

    chapter.wordCount = countWords(chapter.content);
    if (!chapter.followerNotifiedAt) {
      chapter.notifyFollowersPending = true;
    }

    if (!hasRevisionWithStatus(revisions, RevisionStatus.APPROVED)) {
      revisions.push({
        snapshot: {
          title: chapter.title,
          content: chapter.content,
          isFree: chapter.isFree,
          coinPrice: chapter.coinPrice,
          requirePreviousChapter: chapter.requirePreviousChapter,
        },
        status: RevisionStatus.APPROVED,
        reviewerId: new Types.ObjectId(reviewerId),
        reviewedAt: now,
        createdAt: now,
        updatedAt: now,
      } as any);
      trimRevisions(revisions);
    }

    await this.saveModeration(chapter);

    await this.updateStoryStats(story._id);

    try {
      await this.chapterReleaseService?.releaseAndNotifyStoryChapters(
        story._id,
        { bumpStoryUpdatedAt: true, now },
      );
    } catch {
      // Không để lỗi thông báo làm hỏng luồng phê duyệt
    }

    try {
      await this.notificationsService.create({
        userId: story.authorId.toString(),
        type: NotificationType.MODERATION,
        title: '🎉 Chương truyện đã được phê duyệt!',
        message: `Chương ${chapter.chapterNumber}: "${chapter.title}" của tác phẩm "${story.title}" đã được duyệt và chính thức xuất bản.`,
        storyId: story._id.toString(),
        chapterId: chapter._id.toString(),
        actorId: reviewerId,
      });
    } catch {
    }

    return {
      message: 'Phê duyệt chương truyện thành công',
      chapter: await this.findById(chapter._id.toString()),
    };
  }

  async rejectChapter(
    id: string,
    reviewerId: string,
    dto: AdminRejectChapterDto,
  ): Promise<any> {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException(ErrorCode.INVALID_OBJECT_ID);
    }

    const chapter = await this.loadModeration(id);

    const story = await this.storyModel.findById(chapter.storyId);
    if (!story) {
      throw new NotFoundException(ErrorCode.STORY_NOT_FOUND);
    }

    const revisions = (chapter.revisions || []) as any[];
    const pendingRevision = getLatestRevisionWithStatus(revisions, [
      RevisionStatus.PENDING_REVIEW,
    ]);

    if (pendingRevision) {
      pendingRevision.status = RevisionStatus.REJECTED;
      pendingRevision.rejectReason = dto.reason.trim();
      pendingRevision.reviewerId = new Types.ObjectId(reviewerId);
      pendingRevision.reviewedAt = new Date();
      pendingRevision.updatedAt = new Date();
      await this.saveModeration(chapter);

      try {
        await this.notificationsService.create({
          userId: story.authorId.toString(),
          type: NotificationType.MODERATION,
          title: '❌ Bản chỉnh sửa chương bị từ chối phê duyệt',
          message: `Bản chỉnh sửa Chương ${chapter.chapterNumber}: "${chapter.title}" của tác phẩm "${story.title}" đã bị từ chối. Lý do: ${dto.reason.trim()}`,
          storyId: story._id.toString(),
          chapterId: chapter._id.toString(),
          actorId: reviewerId,
        });
      } catch {}

      return {
        message:
          'Từ chối bản chỉnh sửa chương thành công (bản phát hành vẫn hoạt động)',
        chapter: await this.findById(chapter._id.toString()),
      };
    }

    chapter.status = ChapterStatus.REJECTED;
    chapter.rejectReason = dto.reason.trim();
    await this.saveModeration(chapter);

    await this.updateStoryStats(story._id);

    try {
      await this.notificationsService.create({
        userId: story.authorId.toString(),
        type: NotificationType.MODERATION,
        title: '❌ Chương truyện bị từ chối phê duyệt',
        message: `Chương ${chapter.chapterNumber}: "${chapter.title}" của tác phẩm "${story.title}" đã bị từ chối phê duyệt. Lý do: ${dto.reason.trim()}`,
        storyId: story._id.toString(),
        chapterId: chapter._id.toString(),
        actorId: reviewerId,
      });
    } catch {
    }

    return {
      message: 'Đã từ chối/hủy duyệt chương truyện',
      chapter: await this.findById(chapter._id.toString()),
    };
  }

  async unpublishChapter(
    id: string,
    reviewerId: string,
    dto?: AdminChapterModerationReasonDto,
  ): Promise<any> {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException(ErrorCode.INVALID_OBJECT_ID);
    }

    const chapter = await this.chapterModel
      .findById(id)
      .select('+revisions');
    if (!chapter) {
      throw new NotFoundException(ErrorCode.CHAPTER_NOT_FOUND);
    }

    const story = await this.storyModel.findById(chapter.storyId);
    if (!story) {
      throw new NotFoundException(ErrorCode.STORY_NOT_FOUND);
    }

    const publishedLaterChapter = await this.chapterModel
      .findOne({
        storyId: chapter.storyId,
        chapterNumber: { $gt: chapter.chapterNumber },
        status: ChapterStatus.PUBLISHED,
      })
      .sort({ chapterNumber: -1 })
      .lean();

    if (publishedLaterChapter) {
      throw new BadRequestException(
        `Không thể gỡ duyệt Chương ${chapter.chapterNumber} vì Chương ${publishedLaterChapter.chapterNumber} phía sau đang xuất bản. Vui lòng gỡ duyệt theo thứ tự từ chương lớn nhất trở về trước.`,
      );
    }

    const reason = dto?.reason?.trim() || null;
    chapter.$where = { status: chapter.status, updatedAt: chapter.updatedAt };
    chapter.publishAt = null;
    chapter.status = ChapterStatus.DRAFT;

    chapter.notifyFollowersPending = false;
    if (reason) {
      chapter.rejectReason = reason;
    }

    // Đóng bản chỉnh sửa đang chờ duyệt để tránh trạng thái treo
    for (const revision of (chapter.revisions || []) as any[]) {
      if ([RevisionStatus.PENDING_REVIEW, RevisionStatus.SCHEDULED].includes(revision.status)) {
        revision.status = RevisionStatus.DRAFT;
        revision.updatedAt = new Date();
      }
    }

    await chapter.save();

    await this.updateStoryStats(story._id);

    try {
      await this.notificationsService.create({
        userId: story.authorId.toString(),
        type: NotificationType.MODERATION,
        title: '⚠️ Chương truyện đã bị gỡ duyệt',
        message: `Chương ${chapter.chapterNumber}: "${chapter.title}" thuộc tác phẩm "${story.title}" đã bị gỡ duyệt về bản nháp.${
          reason ? ` Lý do: ${reason}` : ''
        }`,
        storyId: story._id.toString(),
        chapterId: chapter._id.toString(),
        actorId: reviewerId,
      });
    } catch {
    }

    return {
      message: 'Gỡ duyệt chương truyện thành công (đã chuyển về bản nháp)',
      chapter: await this.findById(chapter._id.toString()),
    };
  }

  async hideChapter(
    id: string,
    reviewerId: string,
    dto?: AdminChapterModerationReasonDto,
  ): Promise<any> {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException(ErrorCode.INVALID_OBJECT_ID);
    }

    const chapter = await this.chapterModel
      .findById(id)
      .select('+revisions');
    if (!chapter) {
      throw new NotFoundException(ErrorCode.CHAPTER_NOT_FOUND);
    }

    const story = await this.storyModel.findById(chapter.storyId);
    if (!story) {
      throw new NotFoundException(ErrorCode.STORY_NOT_FOUND);
    }

    const reason = dto?.reason?.trim() || null;
    if (chapter.status !== ChapterStatus.PUBLISHED) throw new ConflictException('Chỉ ẩn được chương đã đăng.');
    chapter.$where = { status: chapter.status, updatedAt: chapter.updatedAt };
    chapter.publishAt = null;
    chapter.status = ChapterStatus.HIDDEN;
    chapter.notifyFollowersPending = false;
    if (reason) {
      chapter.rejectReason = reason;
    }

    for (const revision of (chapter.revisions || []) as any[]) {
      if ([RevisionStatus.PENDING_REVIEW, RevisionStatus.SCHEDULED].includes(revision.status)) {
        revision.status = RevisionStatus.DRAFT;
        revision.updatedAt = new Date();
      }
    }

    await chapter.save();

    await this.updateStoryStats(story._id);

    try {
      await this.notificationsService.create({
        userId: story.authorId.toString(),
        type: NotificationType.MODERATION,
        title: '🔒 Chương truyện đã bị tạm ẩn',
        message: `Chương ${chapter.chapterNumber}: "${chapter.title}" thuộc tác phẩm "${story.title}" đã bị ban quản trị ẩn khỏi hệ thống.${
          reason ? ` Lý do: ${reason}` : ''
        }`,
        storyId: story._id.toString(),
        chapterId: chapter._id.toString(),
        actorId: reviewerId,
      });
    } catch {
    }

    return {
      message: 'Đã ẩn chương truyện thành công',
      chapter: await this.findById(chapter._id.toString()),
    };
  }

  async unhideChapter(id: string, reviewerId: string): Promise<any> {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException(ErrorCode.INVALID_OBJECT_ID);
    }

    const chapter = await this.chapterModel.findById(id);
    if (!chapter) {
      throw new NotFoundException(ErrorCode.CHAPTER_NOT_FOUND);
    }

    const story = await this.storyModel.findById(chapter.storyId);
    if (!story) {
      throw new NotFoundException(ErrorCode.STORY_NOT_FOUND);
    }

    if (chapter.status !== ChapterStatus.HIDDEN) throw new ConflictException('Chương không ở trạng thái tạm ẩn.');
    chapter.$where = { status: ChapterStatus.HIDDEN, updatedAt: chapter.updatedAt };
    chapter.status = ChapterStatus.PUBLISHED;
    chapter.rejectReason = null;
    if (!chapter.followerNotifiedAt) {
      chapter.notifyFollowersPending = true;
    }
    await chapter.save();

    await this.updateStoryStats(story._id);

    try {
      await this.chapterReleaseService?.releaseAndNotifyStoryChapters(
        story._id,
        { bumpStoryUpdatedAt: true },
      );
    } catch {
    }

    try {
      await this.notificationsService.create({
        userId: story.authorId.toString(),
        type: NotificationType.MODERATION,
        title: '🌐 Chương truyện đã được mở lại',
        message: `Chương ${chapter.chapterNumber}: "${chapter.title}" thuộc tác phẩm "${story.title}" đã được hiển thị công khai trở lại.`,
        storyId: story._id.toString(),
        chapterId: chapter._id.toString(),
        actorId: reviewerId,
      });
    } catch {
    }

    return {
      message: 'Đã mở lại chương truyện thành công',
      chapter: await this.findById(chapter._id.toString()),
    };
  }

  async resetPendingChapter(id: string, reviewerId: string): Promise<any> {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException(ErrorCode.INVALID_OBJECT_ID);
    }

    const chapter = await this.chapterModel
      .findById(id)
      .select('+revisions');
    if (!chapter) {
      throw new NotFoundException(ErrorCode.CHAPTER_NOT_FOUND);
    }

    const story = await this.storyModel.findById(chapter.storyId);
    if (!story) {
      throw new NotFoundException(ErrorCode.STORY_NOT_FOUND);
    }
    assertStoryAllowsChapterReview(story);

    const revisions = (chapter.revisions || []) as any[];
    if (chapter.status === ChapterStatus.SCHEDULED || getActiveRevision(revisions)?.status === RevisionStatus.SCHEDULED) {
      throw new ConflictException('Chương đang chờ phát hành.');
    }
    if (hasRevisionWithStatus(revisions, RevisionStatus.APPROVED)) {
      const rejectedRevision = getLatestRevisionWithStatus(revisions, [
        RevisionStatus.REJECTED,
      ]);
      if (!rejectedRevision) {
        throw new ConflictException(
          'Không có bản chỉnh sửa bị từ chối để chuyển về chờ duyệt. Vui lòng tải lại.',
        );
      }
      rejectedRevision.status = RevisionStatus.PENDING_REVIEW;
      rejectedRevision.rejectReason = null;
      rejectedRevision.updatedAt = new Date();
    } else {
      chapter.status = ChapterStatus.PENDING_REVIEW;
      chapter.rejectReason = null;
    }

    await chapter.save();

    await this.updateStoryStats(story._id);

    try {
      await this.notificationsService.create({
        userId: story.authorId.toString(),
        type: NotificationType.MODERATION,
        title: '⏳ Chương truyện được chuyển về chờ duyệt',
        message: `Chương ${chapter.chapterNumber}: "${chapter.title}" thuộc tác phẩm "${story.title}" đã được ban quản lý đưa trở lại hàng đợi chờ duyệt.`,
        storyId: story._id.toString(),
        chapterId: chapter._id.toString(),
        actorId: reviewerId,
      });
    } catch {
    }

    return {
      message: 'Đã chuyển chương truyện về trạng thái chờ duyệt',
      chapter: await this.findById(chapter._id.toString()),
    };
  }
}
