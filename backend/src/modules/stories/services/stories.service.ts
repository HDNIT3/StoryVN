import { PUBLIC_STORY_FILTER } from './story-access.js';
import { escapeRegex } from '../../../common/utils/regex.util.js';
import type { DiscoveryService } from './discovery.service.js';
import { storyListStats } from './story-list-stats.js';
import { deleteUnpublishedStory } from './story-deletion.js';
import {
  computeStoryPeriodViews,
  type PeriodViews,
} from './story-period-views.js';
import { SearchService } from '../../search/services/search.service.js';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Error as MongooseError, Model, Types } from 'mongoose';
import { DateRangeQueryDto } from '../../../common/dto/date-range.dto.js';
import {
  dateRangeKeys,
  dateRangeMatch,
  recordedDateRange,
  resolveDateRange,
} from '../../../common/utils/date-range.util.js';
import {
  buildPaginationMeta,
  PaginatedResult,
} from '../../../common/dto/pagination.dto.js';
import { ErrorCode } from '../../../common/enums/error-code.enum.js';
import { RevisionStatus } from '../../../common/enums/revision-status.enum.js';
import { countWords } from '../../../common/utils/text.util.js';
import {
  getActiveRevision,
  hasRevisionWithStatus,
  toRevisionView,
  trimRevisions,
} from '../../../common/utils/revision.util.js';
import {
  generateUniqueSlug,
  isSlugAvailable,
  toSlug,
} from '../../../common/utils/slug.util.js';
import {
  AuthorProfile,
  AuthorProfileDocument,
} from '../../users/schemas/author-profile.schema.js';
import { Genre, GenreDocument } from '../../genres/schemas/genre.schema.js';
import { Tag, TagDocument } from '../../tags/schemas/tag.schema.js';
import { ChapterReleaseService } from '../../chapters/services/chapter-release.service.js';
import { NotificationsService } from '../../notifications/notifications.service.js';
import { CreateStoryDto, StoryAction } from '../dto/create-story.dto.js';
import {
  FilterStoriesDto,
  StorySortOption,
  StoryViewTimeFrame,
} from '../dto/filter-stories.dto.js';
import { QueryMyStoriesDto } from '../dto/query-my-stories.dto.js';
import { QueryRecentStoriesDto } from '../dto/query-recent-stories.dto.js';
import { UpdateStoryDto } from '../dto/update-story.dto.js';
import {
  formatDateKeyLabel,
  getTimeFrameStartDateKey,
} from '../../../common/utils/date-key.util.js';
import {
  Chapter,
  ChapterDocument,
  ChapterStatus,
} from '../../chapters/schemas/chapter.schema.js';
import {
  Story,
  StoryAgeRating,
  StoryDocument,
  StoryProgressState,
  StoryStatus,
  StoryVisibility,
} from '../schemas/story.schema.js';
import {
  StoryDailyView,
  StoryDailyViewDocument,
} from '../schemas/story-daily-view.schema.js';

@Injectable()
export class StoriesService {
  constructor(
    @InjectModel(Story.name) private readonly storyModel: Model<StoryDocument>,
    @InjectModel(AuthorProfile.name)
    private readonly authorProfileModel: Model<AuthorProfileDocument>,
    @InjectModel(Genre.name)
    private readonly genreModel: Model<GenreDocument>,
    @InjectModel(Chapter.name)
    private readonly chapterModel: Model<ChapterDocument>,
    private readonly notificationsService: NotificationsService,
    @InjectModel(Tag.name) private readonly tagModel: Model<TagDocument>,
    @Optional()
    private readonly chapterReleaseService?: ChapterReleaseService,
    @Optional()
    @InjectModel(StoryDailyView.name)
    private readonly storyDailyViewModel?: Model<StoryDailyViewDocument>,
    @Optional() private readonly searchEmbedding?: SearchService,
  ) {}

  async deleteMyStory(
    authorId: Types.ObjectId,
    identifier: string,
  ): Promise<void> {
    const story = await this.findOwnedStory(authorId, identifier, true);
    await deleteUnpublishedStory(this.storyModel, story._id, authorId);
  }

  async computePeriodViewsMap(
    storyIds: Types.ObjectId[],
  ): Promise<Map<string, PeriodViews>> {
    return computeStoryPeriodViews(this.storyDailyViewModel, storyIds);
  }

  async createStory(
    authorId: Types.ObjectId,
    dto: CreateStoryDto,
    actionOverride?: StoryAction,
  ): Promise<StoryDocument> {
    const action = actionOverride || dto.action || StoryAction.DRAFT;
    const status =
      action === StoryAction.SUBMIT
        ? StoryStatus.PENDING_REVIEW
        : StoryStatus.DRAFT;

    const coverUrl = dto.coverImage || dto.coverUrl || null;

    await this.assertStoryTitleAvailable(authorId, dto.title);

    let slug: string;
    if (dto.slug?.trim()) {
      const customSlug = toSlug(dto.slug.trim());
      const available = await isSlugAvailable(this.storyModel, customSlug);
      if (!available) {
        throw new BadRequestException(ErrorCode.STORY_SLUG_EXISTS);
      }
      slug = customSlug;
    } else {
      slug = await generateUniqueSlug(this.storyModel, dto.title, {
        fallback: 'tac-pham',
      });
    }

    const genreIds = (dto.genreIds || []).map((id) => new Types.ObjectId(id));
    const tagIds = (dto.tagIds || []).map((id) => new Types.ObjectId(id));

    const story = new this.storyModel({
      authorId: new Types.ObjectId(authorId),
      title: dto.title.trim(),
      slug,
      description: dto.description?.trim() || '',
      coverUrl,
      genreIds,
      tagIds,
      ageRating: dto.ageRating || StoryAgeRating.ALL,
      progressState: dto.progressState || StoryProgressState.ONGOING,
      status,
      visibility: dto.visibility || StoryVisibility.PUBLIC,
      authorNote: dto.authorNote?.trim() || '',
      stats: {
        viewCount: 0,
        followCount: 0,
        ratingCount: 0,
        ratingAverage: 0,
        chapterCount: 0,
        wordCount: 0,
      },
    });

    const savedStory = await story.save();

    try {
      await this.authorProfileModel.updateOne(
        { userId: new Types.ObjectId(authorId) },
        { $inc: { storyCount: 1 } },
      );
    } catch {}

    if (status === StoryStatus.PENDING_REVIEW) {
      await this.notifyStorySubmitted(
        savedStory._id,
        savedStory.title,
        authorId,
      );
    }

    return (await this.storyModel
      .findById(savedStory._id)
      .populate('genreIds', 'name slug')
      .populate('tagIds', 'name slug')
      .exec()) as StoryDocument;
  }

  async getMyStories(
    authorId: Types.ObjectId,
    query: QueryMyStoriesDto,
  ): Promise<PaginatedResult<any>> {
    const filter: any = {
      authorId: new Types.ObjectId(authorId),
      ...(query.visibility ? { visibility: query.visibility } : {}),
      ...(query.startDate !== undefined || query.endDate !== undefined
        ? dateRangeMatch('createdAt', resolveDateRange(query))
        : {}),
    };

    if (query.status) {
      if (query.status === StoryStatus.PENDING_REVIEW) {
        filter.$or = [
          { status: StoryStatus.PENDING_REVIEW },
          { 'revisions.status': RevisionStatus.PENDING_REVIEW },
        ];
      } else if (query.status === StoryStatus.REJECTED) {
        filter.$or = [
          { status: StoryStatus.REJECTED },
          { 'revisions.status': RevisionStatus.REJECTED },
        ];
      } else {
        filter.status = query.status;
      }
    }

    if (query.search?.trim()) {
      const regex = new RegExp(query.search.trim(), 'i');
      const searchOr = [{ title: regex }, { slug: regex }];
      if (filter.$or) {
        filter.$and = [{ $or: filter.$or }, { $or: searchOr }];
        delete filter.$or;
      } else {
        filter.$or = searchOr;
      }
    }

    const periodSortFields = [
      'viewsToday',
      'viewsWeek',
      'viewsMonth',
      'viewsYear',
    ];
    const isPeriodSort = periodSortFields.includes(query.sortBy || '');
    const sortOrder = query.sortOrder === 'asc' ? 1 : -1;

    if (isPeriodSort) {
      const allMatchingStories = await this.storyModel
        .find(filter)
        .select('+revisions')
        .populate('genreIds', 'name slug')
        .populate('tagIds', 'name slug')
        .lean()
        .exec();

      const totalItems = allMatchingStories.length;
      const periodMap = await this.computePeriodViewsMap(
        allMatchingStories.map((s) => s._id),
      );

      const enriched = allMatchingStories.map((item: any) => {
        const activeRevision = getActiveRevision(item.revisions);
        const hasBeenPublished =
          Boolean(item.publishedAt) ||
          item.status === StoryStatus.PUBLISHED ||
          hasRevisionWithStatus(item.revisions, RevisionStatus.APPROVED);
        delete item.revisions;
        return {
          ...item,
          hasBeenPublished,
          stats: storyListStats(item.stats, periodMap.get(item._id.toString())),
          pendingRevision: toRevisionView(activeRevision),
        };
      });

      const sortKey = query.sortBy as
        'viewsToday' | 'viewsWeek' | 'viewsMonth' | 'viewsYear';
      enriched.sort((a, b) => {
        const diff =
          ((a.stats?.[sortKey] || 0) - (b.stats?.[sortKey] || 0)) * sortOrder;
        if (diff !== 0) return diff;
        return (
          (b.stats?.viewCount || 0) - (a.stats?.viewCount || 0) ||
          a._id.toString().localeCompare(b._id.toString())
        );
      });

      const items = enriched.slice(query.skip, query.skip + query.limit);

      return {
        items,
        pagination: buildPaginationMeta(totalItems, query.page, query.limit),
      };
    }

    const sortMap: Record<string, string> = {
      updatedAt: 'updatedAt',
      createdAt: 'createdAt',
      title: 'title',
      viewCount: 'stats.viewCount',
      chapterCount: 'stats.chapterCount',
    };

    const sortField = sortMap[query.sortBy || 'updatedAt'] || 'updatedAt';
    const sort: any = { [sortField]: sortOrder, _id: sortOrder };

    const [rawItems, totalItems] = await Promise.all([
      this.storyModel
        .find(filter)
        .select('+revisions')
        .populate('genreIds', 'name slug')
        .populate('tagIds', 'name slug')
        .sort(sort)
        .skip(query.skip)
        .limit(query.limit)
        .lean()
        .exec(),
      this.storyModel.countDocuments(filter),
    ]);

    const periodMap = await this.computePeriodViewsMap(
      rawItems.map((s: any) => s._id),
    );

    const items = rawItems.map((item: any) => {
      const activeRevision = getActiveRevision(item.revisions);
      const hasBeenPublished =
        Boolean(item.publishedAt) ||
        item.status === StoryStatus.PUBLISHED ||
        hasRevisionWithStatus(item.revisions, RevisionStatus.APPROVED);
      delete item.revisions;
      return {
        ...item,
        hasBeenPublished,
        stats: storyListStats(item.stats, periodMap.get(item._id.toString())),
        pendingRevision: toRevisionView(activeRevision),
      };
    });

    return {
      items,
      pagination: buildPaginationMeta(totalItems, query.page, query.limit),
    };
  }

  async getMyStoryDailyViews(
    authorId: Types.ObjectId,
    identifier: string,
    days?: number,
    query: DateRangeQueryDto = {},
  ): Promise<any> {
    const range = resolveDateRange({
      startDate: query.startDate,
      endDate: query.endDate,
      days,
    });
    const story = await this.findOwnedStory(authorId, identifier, false);

    const [periodMap, dailyDocs] = await Promise.all([
      this.computePeriodViewsMap([story._id]),
      this.storyDailyViewModel
        ? this.storyDailyViewModel
            .find({
              storyId: story._id,
              ...(range.allTime
                ? {}
                : { date: { $gte: range.startDate, $lte: range.endDate } }),
            })
            .select('date views')
            .lean()
            .exec()
        : Promise.resolve([]),
    ]);

    const viewsByDate = new Map<string, number>();
    for (const doc of dailyDocs) {
      viewsByDate.set(
        doc.date,
        (viewsByDate.get(doc.date) || 0) + (Number(doc.views) || 0),
      );
    }

    const chartRange = range.allTime
      ? recordedDateRange(dailyDocs.map((doc) => doc.date))
      : range;
    const series: { date: string; label: string; views: number }[] = [];
    for (const dKey of dateRangeKeys(chartRange)) {
      series.push({
        date: dKey,
        label: formatDateKeyLabel(dKey),
        views: viewsByDate.get(dKey) || 0,
      });
    }

    const pViews = periodMap.get(story._id.toString()) || {
      viewsToday: 0,
      viewsWeek: 0,
      viewsMonth: 0,
      viewsYear: 0,
    };

    return {
      story: {
        _id: story._id,
        title: story.title,
        slug: story.slug,
        coverUrl: story.coverUrl || null,
        totalViews: story.stats?.viewCount ?? 0,
        viewsToday: pViews.viewsToday,
        viewsWeek: pViews.viewsWeek,
        viewsMonth: pViews.viewsMonth,
        viewsYear: pViews.viewsYear,
      },
      mode: range.allTime ? 'all' : 'range',
      days: range.allTime ? null : range.dayCount,
      startDate: range.allTime ? null : range.startDate,
      endDate: range.allTime ? null : range.endDate,
      selectedPeriodViews: series.reduce((sum, item) => sum + item.views, 0),
      series,
    };
  }

  private async findOwnedStory(
    authorId: Types.ObjectId,
    identifier: string,
    includeRevisions = false,
  ): Promise<StoryDocument> {
    const isObjectId = Types.ObjectId.isValid(identifier);
    const filter: any = isObjectId
      ? { _id: new Types.ObjectId(identifier) }
      : { slug: identifier.trim() };

    let query = this.storyModel.findOne(filter);
    if (includeRevisions) {
      query = query.select('+revisions');
    }

    const story = await query;
    if (!story) {
      throw new NotFoundException(ErrorCode.STORY_NOT_FOUND);
    }

    if (story.authorId.toString() !== authorId.toString()) {
      throw new ForbiddenException(ErrorCode.STORY_FORBIDDEN);
    }

    return story;
  }

  private async assertStoryTitleAvailable(
    authorId: Types.ObjectId,
    title: string,
    excludeId?: Types.ObjectId,
  ): Promise<void> {
    const normalizedTitle = title.trim();
    if (!normalizedTitle) return;

    const escapedTitle = normalizedTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const filter: Record<string, any> = {
      authorId: new Types.ObjectId(authorId),
      title: { $regex: new RegExp(`^${escapedTitle}$`, 'i') },
    };
    if (excludeId) {
      filter._id = { $ne: excludeId };
    }

    const existing = await this.storyModel.findOne(filter).select('_id').lean();
    if (existing) {
      throw new ConflictException(ErrorCode.STORY_TITLE_EXISTS);
    }
  }

  private async notifyStorySubmitted(
    storyId: Types.ObjectId,
    title: string,
    authorId: Types.ObjectId,
  ): Promise<void> {
    await this.notificationsService.notifyModerationToModerators(
      'Truyện mới chờ kiểm duyệt',
      `Tác phẩm "${title}" vừa được gửi duyệt và đang chờ kiểm duyệt.`,
      {
        storyId: storyId.toString(),
        actorId: authorId.toString(),
      },
    );
  }

  private buildStorySnapshotFromDoc(story: StoryDocument): Record<string, any> {
    return {
      title: story.title,
      description: story.description || '',
      coverUrl: story.coverUrl ?? null,
      authorNote: story.authorNote || '',
      genreIds: (story.genreIds || []).map((id) => new Types.ObjectId(id)),
      tagIds: (story.tagIds || []).map((id) => new Types.ObjectId(id)),
      ageRating: story.ageRating,
    };
  }

  private sameObjectIdSet(a: any[] = [], b: any[] = []): boolean {
    if (a.length !== b.length) return false;
    const setB = new Set(b.map((x) => x.toString()));
    return a.every((x) => setB.has(x.toString()));
  }

  private mergeStorySnapshot(
    base: Record<string, any>,
    dto: UpdateStoryDto,
  ): Record<string, any> {
    const nextCover =
      dto.coverImage !== undefined
        ? dto.coverImage
        : dto.coverUrl !== undefined
          ? dto.coverUrl
          : (base.coverUrl ?? null);

    return {
      title: dto.title !== undefined ? dto.title.trim() : base.title,
      description:
        dto.description !== undefined
          ? (dto.description || '').trim()
          : base.description || '',
      coverUrl: nextCover || null,
      authorNote:
        dto.authorNote !== undefined
          ? (dto.authorNote || '').trim()
          : base.authorNote || '',
      genreIds: base.genreIds || [],
      tagIds: base.tagIds || [],
      ageRating: dto.ageRating !== undefined ? dto.ageRating : base.ageRating,
    };
  }

  private hasStoryContentChanged(
    base: Record<string, any>,
    dto: UpdateStoryDto,
  ): boolean {
    const next = this.mergeStorySnapshot(base, dto);
    return (
      next.title !== (base.title || '') ||
      next.description !== (base.description || '') ||
      (next.coverUrl ?? null) !== (base.coverUrl ?? null) ||
      next.authorNote !== (base.authorNote || '') ||
      next.ageRating !== base.ageRating
    );
  }

  private applyStoryContentDirectly(
    story: StoryDocument,
    dto: UpdateStoryDto,
  ): void {
    if (dto.title !== undefined) {
      story.title = dto.title.trim();
    }
    if (dto.description !== undefined) {
      story.description = (dto.description || '').trim();
    }
    if (dto.coverImage !== undefined) {
      story.coverUrl = dto.coverImage || null;
    } else if (dto.coverUrl !== undefined) {
      story.coverUrl = dto.coverUrl || null;
    }
    if (dto.ageRating !== undefined) {
      story.ageRating = dto.ageRating;
    }
    if (dto.authorNote !== undefined) {
      story.authorNote = (dto.authorNote || '').trim();
    }
  }

  private cloneSnapshot(snapshot: any): Record<string, any> {
    const plain = snapshot?.toObject
      ? snapshot.toObject()
      : { ...(snapshot || {}) };
    delete plain._id;
    return plain;
  }

  private async buildStoryResponse(storyId: Types.ObjectId): Promise<any> {
    const story: any = await this.storyModel
      .findById(storyId)
      .select('+revisions')
      .populate('genreIds', 'name slug')
      .populate('tagIds', 'name slug')
      .lean()
      .exec();

    const activeRevision = getActiveRevision(story.revisions);
    delete story.revisions;

    return {
      ...story,
      pendingRevision: toRevisionView(activeRevision),
    };
  }

  private async releaseChaptersIfStoryBecamePublic(
    story: StoryDocument,
    wasPublishedPublic: boolean,
  ): Promise<void> {
    const isNowPublishedPublic =
      story.status === StoryStatus.PUBLISHED &&
      story.visibility === StoryVisibility.PUBLIC;

    if (!wasPublishedPublic && isNowPublishedPublic) {
      this.searchEmbedding?.storyChanged(String(story._id));
      try {
        await this.chapterReleaseService?.releaseAndNotifyStoryChapters(
          story._id,
          { bumpStoryUpdatedAt: true },
        );
      } catch {}
    }
  }

  private async applyStoryOperationalFields(
    story: StoryDocument,
    dto: UpdateStoryDto,
  ): Promise<void> {
    // Field vận hành: áp dụng ngay, không thuộc nội dung kiểm duyệt
    if (dto.progressState !== undefined) {
      story.progressState = dto.progressState;
    }
    if (dto.visibility !== undefined) {
      story.visibility = dto.visibility;
    }
    if (dto.genreIds !== undefined) {
      story.genreIds = dto.genreIds.map((id) => new Types.ObjectId(id));
    }
    if (dto.tagIds !== undefined) {
      story.tagIds = dto.tagIds.map((id) => new Types.ObjectId(id));
    }

    // Slug tùy chỉnh không thuộc nội dung kiểm duyệt
    if (dto.slug?.trim()) {
      const customSlug = toSlug(dto.slug.trim());
      const available = await isSlugAvailable(this.storyModel, customSlug, {
        excludeId: story._id,
      });
      if (!available) {
        throw new BadRequestException(ErrorCode.STORY_SLUG_EXISTS);
      }
      story.slug = customSlug;
    }
  }

  private async updateUnpublishedStory(
    story: StoryDocument,
    dto: UpdateStoryDto,
    action: StoryAction | undefined,
    authorId: Types.ObjectId,
    saveStory: () => Promise<void>,
  ): Promise<any> {
    this.applyStoryContentDirectly(story, dto);

    if (action === StoryAction.SUBMIT) {
      story.status = StoryStatus.PENDING_REVIEW;
      story.rejectReason = null;
    } else if (action === StoryAction.DRAFT) {
      story.status = StoryStatus.DRAFT;
    }

    await saveStory();

    if (action === StoryAction.SUBMIT) {
      await this.notifyStorySubmitted(story._id, story.title, authorId);
    }

    return this.buildStoryResponse(story._id);
  }

  private withdrawStoryRevision(
    activeRevision: any,
    revisions: any[],
    base: Record<string, any>,
    dto: UpdateStoryDto,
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
        activeRevision.snapshot = this.mergeStorySnapshot(base, dto) as any;
        activeRevision.status = RevisionStatus.DRAFT;
        activeRevision.rejectReason = null;
        activeRevision.updatedAt = now;
      } else {
        revisions.push({
          snapshot: this.mergeStorySnapshot(base, dto),
          status: RevisionStatus.DRAFT,
          createdAt: now,
          updatedAt: now,
        } as any);
      }
    }
  }

  private hasPendingStoryReview(
    activeRevision: any,
    contentChanged: boolean,
    action: StoryAction | undefined,
  ): boolean {
    if (
      activeRevision?.status === RevisionStatus.PENDING_REVIEW &&
      !(contentChanged && action === StoryAction.SUBMIT)
    ) {
      if (contentChanged || action === StoryAction.SUBMIT) {
        throw new ConflictException(
          'Tác phẩm đang có bản chỉnh sửa chờ duyệt. Vui lòng rút bản đó (WITHDRAW) trước khi chỉnh sửa hoặc gửi duyệt lại.',
        );
      }
      return true;
    }

    return false;
  }

  private stageStoryRevision(
    activeRevision: any,
    revisions: any[],
    base: Record<string, any>,
    dto: UpdateStoryDto,
    contentChanged: boolean,
    action: StoryAction | undefined,
    now: Date,
  ): boolean {
    let submittedForReview = false;
    if (contentChanged) {
      if (activeRevision) {
        activeRevision.snapshot = this.mergeStorySnapshot(base, dto) as any;
        activeRevision.status =
          action === StoryAction.SUBMIT
            ? RevisionStatus.PENDING_REVIEW
            : RevisionStatus.DRAFT;
        activeRevision.rejectReason = null;
        activeRevision.updatedAt = now;
      } else {
        revisions.push({
          snapshot: this.mergeStorySnapshot(base, dto),
          status:
            action === StoryAction.SUBMIT
              ? RevisionStatus.PENDING_REVIEW
              : RevisionStatus.DRAFT,
          createdAt: now,
          updatedAt: now,
        } as any);
      }

      if (action === StoryAction.SUBMIT) {
        submittedForReview = true;
      }
    } else if (
      action === StoryAction.SUBMIT &&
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

  private discardStoryRevision(revisions: any[], activeRevision: any): void {
    if (activeRevision) {
      const index = revisions.findIndex(
        (r) => r._id?.toString() === activeRevision!._id?.toString(),
      );
      if (index >= 0) revisions.splice(index, 1);
    }
    trimRevisions(revisions);
  }

  async updateMyStory(
    authorId: Types.ObjectId,
    identifier: string,
    dto: UpdateStoryDto,
    actionOverride?: StoryAction,
  ): Promise<any> {
    const story = await this.findOwnedStory(authorId, identifier, true);
    const wasPublishedPublic =
      story.status === StoryStatus.PUBLISHED &&
      story.visibility === StoryVisibility.PUBLIC;
    const taxonomyChanged =
      (dto.genreIds !== undefined &&
        !this.sameObjectIdSet(dto.genreIds, story.genreIds)) ||
      (dto.tagIds !== undefined &&
        !this.sameObjectIdSet(dto.tagIds, story.tagIds));
    const action = actionOverride || dto.action;
    const makingPublic = dto.visibility === StoryVisibility.PUBLIC;

    if (makingPublic && story.hiddenByModerator) {
      throw new ForbiddenException('Tác phẩm đang bị ban quản trị ẩn.');
    }
    if (makingPublic) {
      // Check again when saving in case moderation hides the story concurrently.
      story.$where = { ...story.$where, hiddenByModerator: { $ne: true } };
    }
    const saveStory = async () => {
      try {
        await story.save();
      } catch (error) {
        if (
          makingPublic &&
          error instanceof MongooseError.DocumentNotFoundError
        ) {
          throw new ConflictException(
            'Tác phẩm vừa thay đổi trạng thái. Vui lòng tải lại trang.',
          );
        }
        throw error;
      }
      if (
        taxonomyChanged &&
        wasPublishedPublic &&
        story.visibility === StoryVisibility.PUBLIC
      ) {
        this.searchEmbedding?.storyChanged(String(story._id));
      }
    };

    if (dto.title !== undefined && dto.title.trim() !== story.title) {
      await this.assertStoryTitleAvailable(authorId, dto.title, story._id);
    }

    await this.applyStoryOperationalFields(story, dto);

    const hasOfficial =
      story.status === StoryStatus.PUBLISHED ||
      hasRevisionWithStatus(story.revisions, RevisionStatus.APPROVED);

    if (!hasOfficial) {
      return this.updateUnpublishedStory(
        story,
        dto,
        action,
        authorId,
        saveStory,
      );
    }

    const revisions = story.revisions as any[];
    const activeRevision = getActiveRevision(revisions);

    if (action === StoryAction.DISCARD) {
      this.discardStoryRevision(revisions, activeRevision);
      await saveStory();
      await this.releaseChaptersIfStoryBecamePublic(story, wasPublishedPublic);
      return this.buildStoryResponse(story._id);
    }

    const base = activeRevision
      ? this.cloneSnapshot(activeRevision.snapshot)
      : this.buildStorySnapshotFromDoc(story);
    base.genreIds = story.genreIds;
    base.tagIds = story.tagIds;
    const contentChanged = this.hasStoryContentChanged(base, dto);
    const now = new Date();
    if (action === StoryAction.WITHDRAW) {
      this.withdrawStoryRevision(
        activeRevision,
        revisions,
        base,
        dto,
        contentChanged,
        now,
      );
      trimRevisions(revisions);
      await saveStory();
      await this.releaseChaptersIfStoryBecamePublic(story, wasPublishedPublic);
      return this.buildStoryResponse(story._id);
    }

    if (this.hasPendingStoryReview(activeRevision, contentChanged, action)) {
      await saveStory();
      await this.releaseChaptersIfStoryBecamePublic(story, wasPublishedPublic);
      return this.buildStoryResponse(story._id);
    }

    const submittedForReview = this.stageStoryRevision(
      activeRevision,
      revisions,
      base,
      dto,
      contentChanged,
      action,
      now,
    );

    trimRevisions(revisions);
    await saveStory();
    await this.releaseChaptersIfStoryBecamePublic(story, wasPublishedPublic);

    if (submittedForReview) {
      const pendingTitle =
        getActiveRevision(revisions)?.snapshot?.title || story.title;
      await this.notifyStorySubmitted(story._id, pendingTitle, authorId);
    }

    return this.buildStoryResponse(story._id);
  }

  async getMyStoryRevisions(
    authorId: Types.ObjectId,
    identifier: string,
  ): Promise<any[]> {
    const story = await this.findOwnedStory(authorId, identifier, true);
    const revisions = (story.revisions || []) as any[];

    const latestApproved = [...revisions]
      .reverse()
      .find((r) => r.status === RevisionStatus.APPROVED);
    const latestApprovedId = latestApproved?._id?.toString() || null;
    const activeRevision = getActiveRevision(revisions);
    const activeId = activeRevision?._id?.toString() || null;

    return [...revisions].reverse().map((revision) =>
      toRevisionView(revision, {
        isOfficial: revision._id?.toString() === latestApprovedId,
        isActive: revision._id?.toString() === activeId,
      }),
    );
  }

  async restoreMyStoryRevision(
    authorId: Types.ObjectId,
    identifier: string,
    revisionId: string,
  ): Promise<any> {
    if (!Types.ObjectId.isValid(revisionId)) {
      throw new BadRequestException(ErrorCode.INVALID_OBJECT_ID);
    }

    const story = await this.findOwnedStory(authorId, identifier, true);
    const revisions = (story.revisions || []) as any[];

    const target = revisions.find((r) => r._id?.toString() === revisionId);
    if (!target) {
      throw new NotFoundException('Không tìm thấy bản chỉnh sửa cần khôi phục');
    }

    if (getActiveRevision(revisions)) {
      throw new ConflictException(
        'Đang có bản chỉnh sửa khác. Vui lòng hủy hoặc rút bản đó trước khi khôi phục bản cũ.',
      );
    }

    const now = new Date();
    revisions.push({
      snapshot: {
        ...this.cloneSnapshot(target.snapshot),
        genreIds: story.genreIds,
        tagIds: story.tagIds,
      },
      status: RevisionStatus.DRAFT,
      createdAt: now,
      updatedAt: now,
    } as any);

    trimRevisions(revisions);
    await story.save();

    return this.buildStoryResponse(story._id);
  }

  async getMyCounts(
    authorId: Types.ObjectId,
    query: DateRangeQueryDto = {},
  ): Promise<{
    all: number;
    pending: number;
    published: number;
    rejected: number;
    draft: number;
    totalViews: number;
    totalChapters: number;
    selectedPeriodViews: number | null;
    viewsToday: number;
    viewsWeek: number;
    viewsMonth: number;
    viewsYear: number;
  }> {
    const range =
      query.startDate !== undefined || query.endDate !== undefined
        ? resolveDateRange(query)
        : undefined;
    const authorFilter = {
      authorId: new Types.ObjectId(authorId),
      ...(range ? dateRangeMatch('createdAt', range) : {}),
    };

    const [all, pending, published, rejected, draft, stories] =
      await Promise.all([
        this.storyModel.countDocuments(authorFilter),
        // Truyện đang chờ duyệt: gồm truyện mới gửi duyệt và truyện đã xuất bản
        // có bản chỉnh sửa đang chờ duyệt (khớp filter của danh sách).
        this.storyModel.countDocuments({
          ...authorFilter,
          $or: [
            { status: StoryStatus.PENDING_REVIEW },
            { 'revisions.status': RevisionStatus.PENDING_REVIEW },
          ],
        }),
        this.storyModel.countDocuments({
          ...authorFilter,
          status: StoryStatus.PUBLISHED,
        }),
        this.storyModel.countDocuments({
          ...authorFilter,
          $or: [
            { status: StoryStatus.REJECTED },
            { 'revisions.status': RevisionStatus.REJECTED },
          ],
        }),
        this.storyModel.countDocuments({
          ...authorFilter,
          status: StoryStatus.DRAFT,
        }),
        this.storyModel
          .find(authorFilter)
          .select('_id stats.viewCount stats.chapterCount')
          .lean()
          .exec(),
      ]);

    const ids = stories.map((story) => story._id);
    const [periodMap, selectedViews] = await Promise.all([
      this.computePeriodViewsMap(ids),
      range && this.storyDailyViewModel && ids.length
        ? this.storyDailyViewModel
            .aggregate<{ views: number }>([
              {
                $match: {
                  storyId: { $in: ids },
                  date: { $gte: range.startDate, $lte: range.endDate },
                },
              },
              { $group: { _id: null, views: { $sum: '$views' } } },
            ])
            .exec()
        : Promise.resolve([]),
    ]);
    const totals = {
      totalViews: 0,
      totalChapters: 0,
      viewsToday: 0,
      viewsWeek: 0,
      viewsMonth: 0,
      viewsYear: 0,
    };
    for (const story of stories) {
      totals.totalViews += story.stats?.viewCount ?? 0;
      totals.totalChapters += story.stats?.chapterCount ?? 0;
      const period = periodMap.get(story._id.toString());
      totals.viewsToday += period?.viewsToday ?? 0;
      totals.viewsWeek += period?.viewsWeek ?? 0;
      totals.viewsMonth += period?.viewsMonth ?? 0;
      totals.viewsYear += period?.viewsYear ?? 0;
    }
    return {
      all,
      pending,
      published,
      rejected,
      draft,
      ...totals,
      selectedPeriodViews: range ? (selectedViews[0]?.views ?? 0) : null,
    };
  }

  async getLatestUpdated(
    query: QueryRecentStoriesDto,
  ): Promise<PaginatedResult<any>> {
    const filter: Record<string, any> = {
      ...PUBLIC_STORY_FILTER,
    };

    if (query.genreId && Types.ObjectId.isValid(query.genreId)) {
      filter.genreIds = new Types.ObjectId(query.genreId);
    }

    if (query.search?.trim()) {
      const regex = new RegExp(escapeRegex(query.search.trim()), 'i');
      filter.$or = [{ title: regex }, { slug: regex }];
    }

    const chapters = this.chapterModel.collection.name;
    const [page] = await this.storyModel.aggregate<{
      items: Array<Pick<StoryDocument, '_id' | 'title' | 'slug' | 'authorId' | 'genreIds'> & {
        latest: { chapterNumber: number; title: string; releasedAt: Date };
      }>;
      count: { total: number }[];
    }>([
      { $match: filter },
      { $project: { title: 1, slug: 1, genreIds: 1, authorId: 1 } },
      // Match the reader's chapter list: do not jump past an unreleased chapter.
      {
        $lookup: {
          from: chapters,
          localField: '_id',
          foreignField: 'storyId',
          pipeline: [
            { $match: { status: { $ne: ChapterStatus.PUBLISHED } } },
            { $sort: { chapterNumber: 1 } },
            { $limit: 1 },
            { $project: { chapterNumber: 1 } },
          ],
          as: 'blocked',
        },
      },
      {
        $lookup: {
          from: chapters,
          localField: '_id',
          foreignField: 'storyId',
          let: { cutoff: { $ifNull: [{ $first: '$blocked.chapterNumber' }, Number.MAX_SAFE_INTEGER] } },
          pipeline: [
            { $match: { status: ChapterStatus.PUBLISHED, $expr: { $lt: ['$chapterNumber', '$$cutoff'] } } },
            {
              $project: {
                title: 1, chapterNumber: 1,
                releasedAt: { $ifNull: ['$releasedAt', '$createdAt', { $toDate: '$_id' }] },
              },
            },
            { $sort: { releasedAt: -1, chapterNumber: -1 } },
            { $limit: 1 },
          ],
          as: 'latest',
        },
      },
      { $unwind: '$latest' },
      {
        $facet: {
          items: [
            { $sort: { 'latest.releasedAt': -1, _id: -1 } },
            { $skip: query.skip },
            { $limit: query.limit },
          ],
          count: [{ $count: 'total' }],
        },
      },
    ]);
    const totalItems = page.count[0]?.total ?? 0;
    const stories = page.items;
    await this.storyModel.populate(stories, [
      { path: 'authorId', select: 'displayName', options: { lean: true } },
      { path: 'genreIds', select: 'name slug', options: { lean: true } },
    ]);

    const authorUserIds = Array.from(
      new Set(
        stories
          .map(
            (s) =>
              (s.authorId as any)?._id?.toString() || s.authorId?.toString(),
          )
          .filter(Boolean),
      ),
    );

    let profileMap = new Map<string, any>();
    if (authorUserIds.length > 0) {
      const profiles = await this.authorProfileModel
        .find({
          userId: { $in: authorUserIds.map((id) => new Types.ObjectId(id)) },
        })
        .select('userId penName slug')
        .lean()
        .exec();

      profileMap = new Map(profiles.map((p) => [p.userId.toString(), p]));
    }

    const items = stories.map((story) => {
      const authorUser = story.authorId as any;
      const authorUserIdStr =
        authorUser?._id?.toString() || authorUser?.toString();
      const authorProfile = authorUserIdStr
        ? profileMap.get(authorUserIdStr)
        : null;
      const authorName =
        authorProfile?.penName || authorUser?.displayName || 'Tác giả ẩn danh';

      const rawGenres = Array.isArray(story.genreIds) ? story.genreIds : [];
      const genres = rawGenres.map((g: any) => ({
        _id: g._id,
        name: g.name,
        slug: g.slug,
      }));
      const genreNames = rawGenres
        .map((g: any) => g.name || '')
        .filter(Boolean);
      const primaryGenre =
        genreNames.length > 0 ? genreNames[0] : 'Chưa phân loại';

      const latestChap = story.latest;

      return {
        _id: story._id,
        title: story.title,
        slug: story.slug,

        genres,
        genre: primaryGenre,

        latestChapter: `Chương ${latestChap.chapterNumber}: ${latestChap.title || ''}`.trim(),
        latestChapterNumber: latestChap.chapterNumber,

        author: authorName,

        updatedAt: latestChap.releasedAt,
      };
    });

    return {
      items,
      pagination: buildPaginationMeta(totalItems, query.page, query.limit),
    };
  }

  async getTopViews(limit = 10, timeFrame?: string): Promise<any[]> {
    const take = Math.min(Math.max(Number(limit) || 10, 1), 50);
    const startDateKey = getTimeFrameStartDateKey(timeFrame);

    let stories: any[] = [];
    const periodViewsByStory = new Map<string, number>();

    if (startDateKey && this.storyDailyViewModel) {
      const agg = await this.storyDailyViewModel
        .aggregate([
          { $match: { date: { $gte: startDateKey } } },
          {
            $group: {
              _id: '$storyId',
              periodViews: { $sum: '$views' },
            },
          },
          { $sort: { periodViews: -1 } },
          { $limit: take * 3 },
        ])
        .exec();

      const topIds: Types.ObjectId[] = [];
      for (const row of agg) {
        if (row._id && row.periodViews > 0) {
          topIds.push(row._id);
          periodViewsByStory.set(row._id.toString(), row.periodViews);
        }
      }

      const periodStories =
        topIds.length > 0
          ? await this.storyModel
              .find({
                _id: { $in: topIds },
                ...PUBLIC_STORY_FILTER,
              })
              .select('title slug coverUrl stats.viewCount authorId updatedAt')
              .populate('authorId', 'displayName')
              .lean()
              .exec()
          : [];

      periodStories.sort((a, b) => {
        const pA = periodViewsByStory.get(a._id.toString()) || 0;
        const pB = periodViewsByStory.get(b._id.toString()) || 0;
        if (pB !== pA) return pB - pA;
        return (b.stats?.viewCount || 0) - (a.stats?.viewCount || 0);
      });

      stories = periodStories.slice(0, take);

      // Nếu số truyện có lượt đọc trong kỳ ít hơn limit, điền tiếp các truyện nổi bật chung để danh sách không bị trống
      if (stories.length < take) {
        const existingIds = stories.map((s) => s._id);
        const fallbackStories = await this.storyModel
          .find({
            _id: { $nin: existingIds },
            ...PUBLIC_STORY_FILTER,
          })
          .select('title slug coverUrl stats.viewCount authorId updatedAt')
          .sort({ 'stats.viewCount': -1, updatedAt: -1 })
          .limit(take - stories.length)
          .populate('authorId', 'displayName')
          .lean()
          .exec();

        stories = [...stories, ...fallbackStories];
      }
    } else {
      stories = await this.storyModel
        .find({
          ...PUBLIC_STORY_FILTER,
        })
        .select('title slug coverUrl stats.viewCount authorId updatedAt')
        .sort({ 'stats.viewCount': -1, updatedAt: -1 })
        .limit(take)
        .populate('authorId', 'displayName')
        .lean()
        .exec();
    }

    const authorUserIds = Array.from(
      new Set(
        stories
          .map(
            (s) =>
              (s.authorId as any)?._id?.toString() || s.authorId?.toString(),
          )
          .filter(Boolean),
      ),
    );

    let profileMap = new Map<string, any>();
    if (authorUserIds.length > 0) {
      const profiles = await this.authorProfileModel
        .find({
          userId: { $in: authorUserIds.map((id) => new Types.ObjectId(id)) },
        })
        .select('userId penName slug')
        .lean()
        .exec();

      profileMap = new Map(profiles.map((p) => [p.userId.toString(), p]));
    }

    return stories.map((story) => {
      const authorUser = story.authorId as any;
      const authorUserIdStr =
        authorUser?._id?.toString() || authorUser?.toString();
      const authorProfile = authorUserIdStr
        ? profileMap.get(authorUserIdStr)
        : null;
      const authorName =
        authorProfile?.penName || authorUser?.displayName || 'Tác giả ẩn danh';

      const totalViewCount = story.stats?.viewCount ?? 0;
      const periodViews = periodViewsByStory.get(story._id.toString()) ?? 0;

      return {
        _id: story._id,
        title: story.title,
        slug: story.slug,
        coverUrl: story.coverUrl || null,
        author: authorName,
        viewCount:
          startDateKey && periodViews > 0 ? periodViews : totalViewCount,
        totalViewCount,
        periodViews,
        timeFrame: timeFrame || 'all',
      };
    });
  }

  async getTopWordCount(limit = 10): Promise<any[]> {
    const take = Math.min(Math.max(Number(limit) || 10, 1), 50);
    // Lấy dư ứng viên để bù cho các truyện cũ chưa được đồng bộ số từ
    const candidateLimit = Math.min(take * 3, 60);

    const stories = await this.storyModel
      .find({
        ...PUBLIC_STORY_FILTER,
      })
      .select(
        'title slug coverUrl stats.wordCount stats.chapterCount stats.viewCount authorId updatedAt',
      )
      .sort({ 'stats.wordCount': -1, 'stats.chapterCount': -1, updatedAt: -1 })
      .limit(candidateLimit)
      .populate('authorId', 'displayName')
      .lean()
      .exec();

    const authorUserIds = Array.from(
      new Set(
        stories
          .map(
            (s) =>
              (s.authorId as any)?._id?.toString() || s.authorId?.toString(),
          )
          .filter(Boolean),
      ),
    );

    let profileMap = new Map<string, any>();
    if (authorUserIds.length > 0) {
      const profiles = await this.authorProfileModel
        .find({
          userId: { $in: authorUserIds.map((id) => new Types.ObjectId(id)) },
        })
        .select('userId penName slug')
        .lean()
        .exec();

      profileMap = new Map(profiles.map((p) => [p.userId.toString(), p]));
    }

    const items = await Promise.all(
      stories.map(async (story) => {
        const liveStats = await this.getLiveStats(story._id);
        if (
          story.stats?.chapterCount !== liveStats.chapterCount ||
          story.stats?.wordCount !== liveStats.wordCount
        ) {
          await this.storyModel.updateOne(
            { _id: story._id },
            {
              'stats.chapterCount': liveStats.chapterCount,
              'stats.wordCount': liveStats.wordCount,
            },
          );
        }

        const authorUser = story.authorId as any;
        const authorUserIdStr =
          authorUser?._id?.toString() || authorUser?.toString();
        const authorProfile = authorUserIdStr
          ? profileMap.get(authorUserIdStr)
          : null;
        const authorName =
          authorProfile?.penName ||
          authorUser?.displayName ||
          'Tác giả ẩn danh';

        return {
          _id: story._id,
          title: story.title,
          slug: story.slug,
          coverUrl: story.coverUrl || null,
          author: authorName,
          wordCount: liveStats.wordCount,
          chapterCount: liveStats.chapterCount,
          viewCount: story.stats?.viewCount ?? 0,
        };
      }),
    );

    return items.sort((a, b) => b.wordCount - a.wordCount).slice(0, take);
  }

  private storyFilterPeriodStart(query: FilterStoriesDto): string | null {
    let activeTimeFrame: string = query.timeFrame || StoryViewTimeFrame.ALL;
    if (query.sortBy === StorySortOption.VIEWS_TODAY) activeTimeFrame = 'today';
    else if (query.sortBy === StorySortOption.VIEWS_WEEK)
      activeTimeFrame = 'week';
    else if (query.sortBy === StorySortOption.VIEWS_MONTH)
      activeTimeFrame = 'month';
    else if (query.sortBy === StorySortOption.VIEWS_YEAR)
      activeTimeFrame = 'year';

    const isViewsSort =
      query.sortBy === StorySortOption.MOST_VIEWED ||
      query.sortBy === StorySortOption.VIEWS_TODAY ||
      query.sortBy === StorySortOption.VIEWS_WEEK ||
      query.sortBy === StorySortOption.VIEWS_MONTH ||
      query.sortBy === StorySortOption.VIEWS_YEAR;

    return isViewsSort && activeTimeFrame !== 'all'
      ? getTimeFrameStartDateKey(activeTimeFrame)
      : null;
  }

  private async storiesSortedByPeriodViews(
    filter: any,
    query: FilterStoriesDto,
    periodStartDateKey: string,
    periodEndDateKey?: string,
  ) {
    const [candidates, dailyAgg] = await Promise.all([
      this.storyModel
        .find(filter)
        .select('_id stats.viewCount updatedAt')
        .lean()
        .exec(),
      this.storyDailyViewModel!.aggregate([
        {
          $match: {
            date: {
              $gte: periodStartDateKey,
              ...(periodEndDateKey && { $lte: periodEndDateKey }),
            },
          },
        },
        {
          $group: {
            _id: '$storyId',
            periodViews: { $sum: '$views' },
          },
        },
      ]).exec(),
    ]);

    const pMap = new Map<string, number>();
    for (const row of dailyAgg) {
      if (row._id) {
        pMap.set(row._id.toString(), Number(row.periodViews) || 0);
      }
    }

    const ranked = periodEndDateKey
      ? candidates.filter((story) => (pMap.get(String(story._id)) ?? 0) > 0)
      : candidates;
    ranked.sort((a: any, b: any) => {
      const pA = pMap.get(a._id.toString()) || 0;
      const pB = pMap.get(b._id.toString()) || 0;
      if (pB !== pA) return pB - pA;
      const vDiff = (b.stats?.viewCount || 0) - (a.stats?.viewCount || 0);
      if (vDiff !== 0) return vDiff;
      return (
        new Date(b.updatedAt || 0).getTime() -
        new Date(a.updatedAt || 0).getTime()
      );
    });

    const pageIds = ranked
      .slice(query.skip, query.skip + query.limit)
      .map((c: any) => c._id);

    return {
      stories: await this.loadStoryPage(pageIds),
      totalItems: ranked.length,
      periodViews: pMap,
    };
  }

  private async loadStoryPage(pageIds: Types.ObjectId[]) {
    if (!pageIds.length) return [];

    const fetched = await this.storyModel
      .find({ _id: { $in: pageIds } })
      .populate('genreIds', 'name slug')
      .populate({
        path: 'tagIds',
        select: 'name slug',
        match: { isActive: true },
      })
      .populate('authorId', 'displayName avatarUrl')
      .lean()
      .exec();

    const fetchedById = new Map(fetched.map((s: any) => [s._id.toString(), s]));
    return pageIds
      .map((id: Types.ObjectId) => fetchedById.get(id.toString()))
      .filter(Boolean);
  }

  private async applyStoryTaxonomyFilter(
    filter: any,
    query: FilterStoriesDto,
  ): Promise<boolean> {
    const split = (value?: string) =>
      value
        ?.split(',')
        .map((item) => item.trim())
        .filter(Boolean) ?? [];
    const genres = split(query.genre);
    if (genres.length) {
      const ids = genres
        .filter((item) => Types.ObjectId.isValid(item))
        .map((id) => new Types.ObjectId(id));
      const slugs = genres.filter((item) => !Types.ObjectId.isValid(item));
      if (slugs.length) {
        const matches = await this.genreModel
          .find({ slug: { $in: slugs } })
          .select('_id')
          .lean()
          .exec();
        ids.push(...matches.map((genre) => genre._id));
      }
      if (!ids.length) return false;
      filter.genreIds = { $in: ids };
    }

    const tagSlugs = split(query.tag);
    if (tagSlugs.length) {
      const tags = await this.tagModel
        .find({ slug: { $in: tagSlugs }, isActive: true })
        .select('_id')
        .lean()
        .exec();
      if (!tags.length) return false;
      filter.tagIds = { $in: tags.map((tag) => tag._id) };
    }

    return true;
  }

  private applyCatalogDateFilter(
    filter: Record<string, any>,
    query: FilterStoriesDto,
    range: ReturnType<typeof resolveDateRange> | undefined,
  ) {
    const byViews = query.sortBy === StorySortOption.MOST_VIEWED;
    if (range && !byViews) {
      if (query.sortBy === StorySortOption.LATEST_UPDATED) {
        Object.assign(filter, dateRangeMatch('updatedAt', range));
      } else {
        filter.$and = [
          {
            $or: [
              dateRangeMatch('publishedAt', range),
              { publishedAt: null, ...dateRangeMatch('createdAt', range) },
            ],
          },
        ];
      }
    }
  }

  private async applyCatalogSearch(
    filter: Record<string, any>,
    search?: string,
  ) {
    if (search?.trim()) {
      const keyword = search.trim();
      const regex = new RegExp(escapeRegex(keyword), 'i');

      const matchedAuthors = await this.authorProfileModel
        .find({ penName: regex })
        .select('userId')
        .lean()
        .exec();
      const authorUserIds = matchedAuthors.map((a) => a.userId);

      filter.$or = [
        { title: regex },
        { slug: regex },
        ...(authorUserIds.length > 0
          ? [{ authorId: { $in: authorUserIds } }]
          : []),
      ];
    }
  }

  private async mapFilteredStory(
    story: any,
    profileMap: Map<string, Pick<AuthorProfile, 'penName'>>,
    periodViewsMap: Map<string, PeriodViews>,
    viewsInRange?: number,
  ) {
    const liveStats = await this.getLiveStats(story._id);
    if (
      story.stats?.chapterCount !== liveStats.chapterCount ||
      story.stats?.wordCount !== liveStats.wordCount
    ) {
      await this.storyModel.updateOne(
        { _id: story._id },
        {
          'stats.chapterCount': liveStats.chapterCount,
          'stats.wordCount': liveStats.wordCount,
        },
        { timestamps: false },
      );
    }

    const authorUser = story.authorId as any;
    const authorUserIdStr =
      authorUser?._id?.toString() || authorUser?.toString();
    const authorProfile = authorUserIdStr
      ? profileMap.get(authorUserIdStr)
      : null;
    const authorName =
      authorProfile?.penName || authorUser?.displayName || 'Tác giả ẩn danh';

    const rawGenres = (story.genreIds as any[]) || [];
    const genres = rawGenres.map((g: any) => ({
      _id: g._id,
      name: g.name,
      slug: g.slug,
    }));
    const tags = ((story.tagIds ?? []) as Pick<Tag, '_id' | 'name' | 'slug'>[])
      .slice(0, 2)
      .map(({ _id, name, slug }) => ({ _id, name, slug }));

    const pViews = periodViewsMap.get(story._id.toString()) || {
      viewsToday: 0,
      viewsWeek: 0,
      viewsMonth: 0,
      viewsYear: 0,
    };

    return {
      _id: story._id,
      title: story.title,
      slug: story.slug,
      coverUrl: story.coverUrl || null,
      description: story.description || '',
      progressState: story.progressState,
      stats: {
        chapterCount: liveStats.chapterCount,
        wordCount: liveStats.wordCount,
        viewCount: story.stats?.viewCount ?? 0,
        ...(viewsInRange !== undefined && { viewsInRange }),
        viewsToday: pViews.viewsToday,
        viewsWeek: pViews.viewsWeek,
        viewsMonth: pViews.viewsMonth,
        viewsYear: pViews.viewsYear,
        ratingAverage: story.stats?.ratingAverage ?? 0,
        ratingCount: story.stats?.ratingCount ?? 0,
      },
      author: {
        _id: authorUser?._id || null,
        name: authorName,
        avatar: authorUser?.avatarUrl || null,
      },
      genres,
      tags,
      publishedAt: story.publishedAt || story.createdAt,
      latestChapterAt: liveStats.latestChapterAt,
      updatedAt: story.updatedAt,
    };
  }

  private async loadFilteredStoryPage(
    filter: any,
    query: FilterStoriesDto,
    sort: Record<string, 1 | -1>,
    periodStartDateKey: string | null | undefined,
    periodEndDateKey: string | undefined,
    profile?: Awaited<ReturnType<DiscoveryService['recommendationProfile']>>,
  ) {
    let stories: any[] = [];
    let totalItems = 0;
    let periodViews: Map<string, number> | undefined;
    if (profile) {
      if (!profile.personalized) {
        return { stories, totalItems, periodViews };
      }
      const recommendationStages = [
        { $match: filter },
        ...profile.stages,
        { $match: { score: { $gt: 0 } } },
      ];
      if (periodStartDateKey && this.storyDailyViewModel) {
        const candidates = await this.storyModel
          .aggregate<{ _id: Types.ObjectId }>([
            ...recommendationStages,
            { $project: { _id: 1 } },
          ])
          .exec();
        ({ stories, totalItems, periodViews } =
          await this.storiesSortedByPeriodViews(
            { ...filter, _id: { $in: candidates.map((row) => row._id) } },
            query,
            periodStartDateKey,
            periodEndDateKey,
          ));
      } else {
        const [result] = await this.storyModel
          .aggregate<{
            page: { _id: Types.ObjectId }[];
            total: { count: number }[];
          }>([
            ...recommendationStages,
            {
              $facet: {
                page: [
                  { $sort: sort },
                  { $skip: query.skip },
                  { $limit: query.limit },
                  { $project: { _id: 1 } },
                ],
                total: [{ $count: 'count' }],
              },
            },
          ])
          .exec();
        totalItems = result.total[0]?.count ?? 0;
        stories = await this.loadStoryPage(result.page.map((row) => row._id));
      }
    } else if (periodStartDateKey && this.storyDailyViewModel) {
      ({ stories, totalItems, periodViews } =
        await this.storiesSortedByPeriodViews(
          filter,
          query,
          periodStartDateKey,
          periodEndDateKey,
        ));
    } else {
      [stories, totalItems] = await Promise.all([
        this.storyModel
          .find(filter)
          .sort(sort)
          .skip(query.skip)
          .limit(query.limit)
          .populate('genreIds', 'name slug')
          .populate({
            path: 'tagIds',
            select: 'name slug',
            match: { isActive: true },
          })
          .populate('authorId', 'displayName avatarUrl')
          .lean()
          .exec(),
        this.storyModel.countDocuments(filter),
      ]);
    }

    return { stories, totalItems, periodViews };
  }

  async filterStories(
    query: FilterStoriesDto,
    profile?: Awaited<ReturnType<DiscoveryService['recommendationProfile']>>,
  ): Promise<PaginatedResult<any>> {
    const filter: any = {
      ...PUBLIC_STORY_FILTER,
    };

    const range =
      query.startDate !== undefined || query.endDate !== undefined
        ? resolveDateRange(query)
        : undefined;
    const byViews = query.sortBy === StorySortOption.MOST_VIEWED;
    this.applyCatalogDateFilter(filter, query, range);

    if (query.progressState) {
      filter.progressState = Array.isArray(query.progressState)
        ? { $in: query.progressState }
        : query.progressState;
    }

    if (!(await this.applyStoryTaxonomyFilter(filter, query))) {
      return {
        items: [],
        pagination: buildPaginationMeta(0, query.page, query.limit),
      };
    }

    await this.applyCatalogSearch(filter, query.search);

    const periodStartDateKey =
      byViews && range ? range.startDate : this.storyFilterPeriodStart(query);
    const sort: Record<string, 1 | -1> = {};
    switch (query.sortBy) {
      case StorySortOption.LATEST_UPDATED:
        sort.updatedAt = -1;
        break;
      case StorySortOption.MOST_VIEWED:
      case StorySortOption.VIEWS_TODAY:
      case StorySortOption.VIEWS_WEEK:
      case StorySortOption.VIEWS_MONTH:
      case StorySortOption.VIEWS_YEAR:
        sort['stats.viewCount'] = -1;
        sort.updatedAt = -1;
        break;
      case StorySortOption.CHAPTER_COUNT:
        sort['stats.chapterCount'] = -1;
        sort.updatedAt = -1;
        break;
      case StorySortOption.TOP_RATED:
        sort['stats.ratingAverage'] = -1;
        sort['stats.ratingCount'] = -1;
        break;
      default:
        sort.publishedAt = -1;
        sort.createdAt = -1;
        break;
    }
    sort._id = -1;

    const { stories, totalItems, periodViews } =
      await this.loadFilteredStoryPage(
        filter,
        query,
        sort,
        periodStartDateKey,
        byViews ? range?.endDate : undefined,
        profile,
      );

    const authorUserIds = Array.from(
      new Set(
        stories
          .map(
            (s) =>
              (s.authorId as any)?._id?.toString() || s.authorId?.toString(),
          )
          .filter(Boolean),
      ),
    );

    const [profileDocs, periodViewsMap] = await Promise.all([
      authorUserIds.length > 0
        ? this.authorProfileModel
            .find({
              userId: {
                $in: authorUserIds.map((id) => new Types.ObjectId(id)),
              },
            })
            .select('userId penName slug')
            .lean()
            .exec()
        : Promise.resolve([]),
      this.computePeriodViewsMap(stories.map((s) => s._id)),
    ]);

    const profileMap = new Map(
      profileDocs.map((p: any) => [p.userId.toString(), p]),
    );

    const items = await Promise.all(
      stories.map((story) =>
        this.mapFilteredStory(
          story,
          profileMap,
          periodViewsMap,
          byViews && range && periodViews
            ? (periodViews.get(String(story._id)) ?? 0)
            : undefined,
        ),
      ),
    );

    return {
      items,
      pagination: buildPaginationMeta(totalItems, query.page, query.limit),
    };
  }

  /**
   * Tính toán thống kê chương đã phát hành thực tế tới độc giả theo chuỗi liên tục:
   * - chapterCount: số chương PUBLISHED đã được duyệt, không bị ngắt quãng.
   * - wordCount: tổng số từ của các chương đó.
   * Đồng thời điền wordCount cho các chương cũ chưa từng được tính.
   */
  async getLiveStats(
    storyId: Types.ObjectId,
  ): Promise<{ chapterCount: number; wordCount: number; latestChapterAt: Date | null }> {
    const firstUnreleased = await this.chapterModel
      .findOne({
        storyId,
        $or: [{ status: { $ne: ChapterStatus.PUBLISHED } }],
      })
      .sort({ chapterNumber: 1 })
      .lean();

    const countFilter: any = {
      storyId,
      status: ChapterStatus.PUBLISHED,
    };

    if (firstUnreleased) {
      countFilter.chapterNumber = { $lt: firstUnreleased.chapterNumber };
    }

    const chapters = await this.chapterModel
      .find(countFilter)
      .select('wordCount content releasedAt createdAt')
      .lean();

    let wordCount = 0;
    let latestChapterAt: Date | null = null;
    const needUpdate: any[] = [];

    for (const chapter of chapters as any[]) {
      // Match the recent-stories feed for chapters published before releasedAt existed.
      const releasedAt: Date = chapter.releasedAt ?? chapter.createdAt ?? chapter._id.getTimestamp();
      if (!latestChapterAt || releasedAt > latestChapterAt) latestChapterAt = releasedAt;
      let chapterWordCount = chapter.wordCount;
      if (typeof chapterWordCount !== 'number') {
        chapterWordCount = countWords(chapter.content);
        needUpdate.push({
          updateOne: {
            filter: { _id: chapter._id },
            update: { $set: { wordCount: chapterWordCount } },
          },
        });
      }
      wordCount += chapterWordCount;
    }

    if (needUpdate.length > 0) {
      await this.chapterModel.bulkWrite(needUpdate);
    }

    return { chapterCount: chapters.length, wordCount, latestChapterAt };
  }

  async getLiveContinuousChapterCount(
    storyId: Types.ObjectId,
  ): Promise<number> {
    const { chapterCount } = await this.getLiveStats(storyId);
    return chapterCount;
  }

  async getStoryBySlug(slug: string): Promise<any> {
    const cleanSlug = slug?.trim();
    if (!cleanSlug) {
      throw new NotFoundException(ErrorCode.STORY_NOT_FOUND);
    }

    const isObjectId = Types.ObjectId.isValid(cleanSlug);
    const filter: any = {
      ...PUBLIC_STORY_FILTER,
      ...(isObjectId
        ? { $or: [{ slug: cleanSlug }, { _id: new Types.ObjectId(cleanSlug) }] }
        : { slug: cleanSlug }),
    };

    const story = await this.storyModel
      .findOne(filter)
      .populate('genreIds', 'name slug')
      .populate({
        path: 'tagIds',
        select: 'name slug',
        match: { isActive: true },
      })
      .populate('authorId', 'displayName avatarUrl email')
      .lean()
      .exec();

    if (!story) {
      throw new NotFoundException(ErrorCode.STORY_NOT_FOUND);
    }

    const authorUser = story.authorId as any;
    const authorUserId = authorUser?._id;
    let authorProfile: any = null;
    if (authorUserId) {
      authorProfile = await this.authorProfileModel
        .findOne({ userId: authorUserId })
        .lean()
        .exec();
    }

    const authorName =
      authorProfile?.penName || authorUser?.displayName || 'Tác giả ẩn danh';

    const rawGenres = (story.genreIds as any[]) || [];
    const genres = rawGenres.map((g: any) => ({
      _id: g._id,
      name: g.name,
      slug: g.slug,
    }));

    const rawTags = (story.tagIds as any[]) || [];
    const tags = rawTags.map((t: any) => ({
      _id: t._id,
      name: t.name,
      slug: t.slug,
    }));

    const genreObjectIds = rawGenres.map((g: any) => g._id).filter(Boolean);
    let sameGenreStories: any[] = [];
    if (genreObjectIds.length > 0) {
      const sameGenreList = await this.storyModel
        .find({
          _id: { $ne: story._id },
          ...PUBLIC_STORY_FILTER,
          genreIds: { $in: genreObjectIds },
        })
        .select(
          'title slug coverUrl stats authorId genreIds updatedAt progressState',
        )
        .sort({ 'stats.viewCount': -1, updatedAt: -1 })
        .limit(8)
        .populate('genreIds', 'name slug')
        .populate('authorId', 'displayName')
        .lean()
        .exec();

      const sameGenreAuthorUserIds = Array.from(
        new Set(
          sameGenreList
            .map(
              (s) =>
                (s.authorId as any)?._id?.toString() || s.authorId?.toString(),
            )
            .filter(Boolean),
        ),
      );

      let sameGenreProfileMap = new Map<string, any>();
      if (sameGenreAuthorUserIds.length > 0) {
        const sameGenreProfiles = await this.authorProfileModel
          .find({
            userId: {
              $in: sameGenreAuthorUserIds.map((id) => new Types.ObjectId(id)),
            },
          })
          .select('userId penName slug')
          .lean()
          .exec();
        sameGenreProfileMap = new Map(
          sameGenreProfiles.map((p) => [p.userId.toString(), p]),
        );
      }

      sameGenreStories = sameGenreList.map((item) => {
        const aUser = item.authorId as any;
        const aIdStr = aUser?._id?.toString() || aUser?.toString();
        const aProf = aIdStr ? sameGenreProfileMap.get(aIdStr) : null;
        const itemAuthorName =
          aProf?.penName || aUser?.displayName || 'Tác giả ẩn danh';

        return {
          _id: item._id,
          title: item.title,
          slug: item.slug,
          coverUrl: item.coverUrl || null,
          author: {
            _id: aUser?._id || null,
            name: itemAuthorName,
            slug: aProf?.slug || aUser?._id?.toString() || null,
          },
          stats: {
            chapterCount: item.stats?.chapterCount ?? 0,
            viewCount: item.stats?.viewCount ?? 0,
            ratingAverage: item.stats?.ratingAverage ?? 0,
          },
          genres: ((item.genreIds as any[]) || []).map((g: any) => ({
            _id: g._id,
            name: g.name,
            slug: g.slug,
          })),
          progressState: item.progressState,
          updatedAt: item.updatedAt,
        };
      });
    }

    const liveStats = await this.getLiveStats(story._id);
    if (
      story.stats?.chapterCount !== liveStats.chapterCount ||
      story.stats?.wordCount !== liveStats.wordCount
    ) {
      await this.storyModel.updateOne(
        { _id: story._id },
        {
          'stats.chapterCount': liveStats.chapterCount,
          'stats.wordCount': liveStats.wordCount,
        },
      );
    }

    return {
      _id: story._id,
      title: story.title,
      slug: story.slug,
      coverUrl: story.coverUrl || null,
      description: story.description || '',
      authorNote: story.authorNote || '',
      ageRating: story.ageRating,
      progressState: story.progressState,
      status: story.status,
      visibility: story.visibility,
      stats: {
        chapterCount: liveStats.chapterCount,
        wordCount: liveStats.wordCount,
        viewCount: story.stats?.viewCount ?? 0,
        followCount: story.stats?.followCount ?? 0,
        ratingAverage: story.stats?.ratingAverage ?? 0,
        ratingCount: story.stats?.ratingCount ?? 0,
      },
      genres,
      tags,
      author: {
        _id: authorUser?._id || null,
        slug: authorProfile?.slug || authorUser?._id?.toString() || '',
        displayName: authorUser?.displayName || '',
        penName: authorProfile?.penName || authorUser?.displayName || 'Tác giả',
        name: authorName,
        avatar: authorUser?.avatarUrl || null,
        bio: authorProfile?.biography || '',
        storyCount: authorProfile?.storyCount ?? 0,
      },
      publishedAt: story.publishedAt || story.createdAt,
      createdAt: story.createdAt,
      updatedAt: story.updatedAt,
      sameGenreStories,
    };
  }

  async getSameGenreStories(slug: string, limit = 6): Promise<any[]> {
    const cleanSlug = slug?.trim();
    if (!cleanSlug) return [];

    const isObjectId = Types.ObjectId.isValid(cleanSlug);
    const filter: any = {
      ...PUBLIC_STORY_FILTER,
      ...(isObjectId
        ? { $or: [{ slug: cleanSlug }, { _id: new Types.ObjectId(cleanSlug) }] }
        : { slug: cleanSlug }),
    };

    const targetStory = await this.storyModel
      .findOne(filter)
      .select('_id genreIds')
      .lean()
      .exec();
    if (!targetStory || !targetStory.genreIds?.length) return [];

    const take = Math.min(Math.max(Number(limit) || 6, 1), 20);

    const sameGenreList = await this.storyModel
      .find({
        _id: { $ne: targetStory._id },
        ...PUBLIC_STORY_FILTER,
        genreIds: { $in: targetStory.genreIds },
      })
      .select(
        'title slug coverUrl stats authorId genreIds updatedAt progressState',
      )
      .sort({ 'stats.viewCount': -1, updatedAt: -1 })
      .limit(take)
      .populate('genreIds', 'name slug')
      .populate('authorId', 'displayName')
      .lean()
      .exec();

    const authorUserIds = Array.from(
      new Set(
        sameGenreList
          .map(
            (s) =>
              (s.authorId as any)?._id?.toString() || s.authorId?.toString(),
          )
          .filter(Boolean),
      ),
    );

    let profileMap = new Map<string, any>();
    if (authorUserIds.length > 0) {
      const profiles = await this.authorProfileModel
        .find({
          userId: { $in: authorUserIds.map((id) => new Types.ObjectId(id)) },
        })
        .select('userId penName slug')
        .lean()
        .exec();
      profileMap = new Map(profiles.map((p) => [p.userId.toString(), p]));
    }

    return sameGenreList.map((item) => {
      const aUser = item.authorId as any;
      const aIdStr = aUser?._id?.toString() || aUser?.toString();
      const aProf = aIdStr ? profileMap.get(aIdStr) : null;
      const itemAuthorName =
        aProf?.penName || aUser?.displayName || 'Tác giả ẩn danh';

      return {
        _id: item._id,
        title: item.title,
        slug: item.slug,
        coverUrl: item.coverUrl || null,
        author: {
          _id: aUser?._id || null,
          name: itemAuthorName,
          slug: aProf?.slug || aUser?._id?.toString() || null,
        },
        stats: {
          chapterCount: item.stats?.chapterCount ?? 0,
          viewCount: item.stats?.viewCount ?? 0,
          ratingAverage: item.stats?.ratingAverage ?? 0,
        },
        genres: ((item.genreIds as any[]) || []).map((g: any) => ({
          _id: g._id,
          name: g.name,
          slug: g.slug,
        })),
        progressState: item.progressState,
        updatedAt: item.updatedAt,
      };
    });
  }
}
