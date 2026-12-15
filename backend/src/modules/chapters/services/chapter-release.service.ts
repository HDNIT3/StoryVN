import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type ClientSession, Model, Types } from 'mongoose';
import { dueSchedules, publishDueChapters } from './scheduled-publication.js';
import { countChapterWords as countWords } from '../chapter-writing.js';
import {
  Follow,
  FollowDocument,
  FollowTargetType,
} from '../../follows/schemas/follow.schema.js';
import { NotificationsService } from '../../notifications/notifications.service.js';
import {
  Story,
  StoryDocument,
  StoryStatus,
  StoryVisibility,
} from '../../stories/schemas/story.schema.js';
import {
  User,
  UserDocument,
  UserStatus,
} from '../../users/schemas/user.schema.js';
import {
  Chapter,
  ChapterDocument,
  ChapterStatus,
} from '../schemas/chapter.schema.js';

/** Shared published-prefix statistics; preserves sequential release and legacy word counts. */
export async function updateStoryChapterStats(
  chapterModel: Model<ChapterDocument>,
  storyModel: Model<StoryDocument>,
  storyId: Types.ObjectId,
): Promise<{ chapterCount: number; wordCount: number }> {
  const firstUnreleased = await chapterModel
    .findOne({
      storyId,
      $or: [
        { status: { $ne: ChapterStatus.PUBLISHED } },
      ],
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

  const chapters = await chapterModel
    .find(countFilter)
    .select('wordCount content')
    .lean();

  let wordCount = 0;
  const needUpdate: any[] = [];

  for (const chapter of chapters as any[]) {
    let chapterWordCount = chapter.wordCount;
    // Chương cũ (trước khi có trường wordCount) được tính bù tại đây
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
    await chapterModel.bulkWrite(needUpdate);
  }

  const totalChapters = chapters.length;

  await storyModel.updateOne(
    { _id: storyId },
    {
      'stats.chapterCount': totalChapters,
      'stats.wordCount': wordCount,
    },
  );

  return { chapterCount: totalChapters, wordCount };
}

const RELEASE_RECOVERY_INTERVAL_MS = 60_000;

@Injectable()
export class ChapterReleaseService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ChapterReleaseService.name);
  private intervalRef: ReturnType<typeof setInterval> | null = null;
  private startupTimeoutRef: ReturnType<typeof setTimeout> | null = null;
  private isProcessingReleases = false;

  constructor(
    @InjectModel(Chapter.name)
    private readonly chapterModel: Model<ChapterDocument>,
    @InjectModel(Story.name)
    private readonly storyModel: Model<StoryDocument>,
    @InjectModel(Follow.name)
    private readonly followModel: Model<FollowDocument>,
    @InjectModel(User.name)
    private readonly userModel: Model<UserDocument>,
    private readonly notificationsService: NotificationsService,
  ) {}

  onModuleInit(): void {
    if (process.env.NODE_ENV === 'test') {
      return;
    }

    this.startupTimeoutRef = setTimeout(() => {
      void this.processPendingReleases();
    }, 3000);
    if (typeof this.startupTimeoutRef.unref === 'function') {
      this.startupTimeoutRef.unref();
    }

    this.intervalRef = setInterval(() => {
      void this.processPendingReleases();
    }, RELEASE_RECOVERY_INTERVAL_MS);
    if (typeof this.intervalRef.unref === 'function') {
      this.intervalRef.unref();
    }
  }

  onModuleDestroy(): void {
    if (this.startupTimeoutRef) {
      clearTimeout(this.startupTimeoutRef);
      this.startupTimeoutRef = null;
    }
    if (this.intervalRef) {
      clearInterval(this.intervalRef);
      this.intervalRef = null;
    }
  }

  async processPendingReleases(): Promise<number> {
    if (this.isProcessingReleases) {
      return 0;
    }

    this.isProcessingReleases = true;
    try {
      const now = new Date();
      const storyIds = await this.chapterModel.distinct('storyId', {
        $or: [
          ...dueSchedules(now),
          { status: ChapterStatus.PUBLISHED, notifyFollowersPending: true, followerNotifiedAt: null },
        ],
      });

      if (!storyIds || storyIds.length === 0) {
        return 0;
      }

      let totalNotifications = 0;
      for (const storyId of storyIds) {
        try {
          totalNotifications += await this.releaseAndNotifyStoryChapters(
            storyId as Types.ObjectId,
            { bumpStoryUpdatedAt: true, now },
          );
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          this.logger.error(
            `Lỗi khi xử lý phát hành chương theo lịch cho story ${String(storyId)}: ${msg}`,
          );
        }
      }

      return totalNotifications;
    } catch (error) {
      this.logger.error('Không thể tải lịch phát hành chương', error);
      return 0;
    } finally {
      this.isProcessingReleases = false;
    }
  }

  async releaseAndNotifyStoryChapters(
    storyIdInput: string | Types.ObjectId,
    options: { bumpStoryUpdatedAt?: boolean; now?: Date } = {},
  ): Promise<number> {
    if (!Types.ObjectId.isValid(String(storyIdInput))) return 0;
    const storyId = new Types.ObjectId(String(storyIdInput));
    const now = options.now ?? new Date();
    await publishDueChapters(this.chapterModel, this.storyModel, storyId, now);

    let sent = 0;
    let synced = false;
    while (true) {
      // Each retry must re-read the first pending chapter, including after a write conflict.
      const count = await this.chapterModel.db.transaction(
        session => this.notifyNextChapter(storyId, now, session),
        { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } },
      ).catch((error: unknown) => {
        // Publication already committed. Stop this story here, then retry the pending head on the next tick.
        this.logger.error(`Chưa lưu được thông báo truyện ${String(storyId)}. Sẽ thử lại ở lượt tiếp theo.`, error);
        return null;
      });
      if (count === null) return sent;
      sent += count;
      if (!synced) {
        await this.syncStoryReleasedStats(storyId, now, { bumpUpdatedAt: options.bumpStoryUpdatedAt !== false });
        synced = true;
      }
    }
  }

  private async notifyNextChapter(storyId: Types.ObjectId, now: Date, session: ClientSession) {
    const story = await this.storyModel.findById(storyId)
      .select('_id title slug coverUrl authorId status visibility hiddenByModerator')
      .session(session).lean().exec();
    if (!story || story.status !== StoryStatus.PUBLISHED ||
      story.visibility !== StoryVisibility.PUBLIC || story.hiddenByModerator) return null;

    const pending = {
      storyId, status: ChapterStatus.PUBLISHED, notifyFollowersPending: true, followerNotifiedAt: null,
    };
    const next = await this.chapterModel.findOne(pending)
      .sort({ chapterNumber: 1 }).select('_id chapterNumber releasedAt').session(session).lean().exec();
    if (!next) return null;

    const publishedBefore = await this.chapterModel.countDocuments({
      storyId, chapterNumber: { $lt: next.chapterNumber }, status: ChapterStatus.PUBLISHED,
    }).session(session);
    if (publishedBefore !== next.chapterNumber - 1) return null;

    // The claim and every recipient batch commit together. A failed insert leaves this chapter pending.
    const chapter = await this.chapterModel.findOneAndUpdate(
      { ...pending, _id: next._id },
      { $set: { followerNotifiedAt: now, notifyFollowersPending: false, releasedAt: next.releasedAt ?? now } },
      { session, returnDocument: 'after' },
    ).select('_id chapterNumber title').lean().exec();
    if (!chapter) return null;

    const followerIds = await this.activeFollowerIds(story, session);
    if (!followerIds.length) return 0;
    return this.notificationsService.notifyFollowersNewChapter({ followerIds, story, chapter }, session);
  }

  private async activeFollowerIds(
    story: { _id: Types.ObjectId; authorId: Types.ObjectId }, session: ClientSession,
  ): Promise<string[]> {
    const follows = await this.followModel
      .find({
        targetType: FollowTargetType.STORY,
        targetId: story._id,
      })
      .select('userId')
      .session(session)
      .lean()
      .exec();

    if (!follows || follows.length === 0) {
      return [];
    }

    const authorIdStr = story.authorId ? String(story.authorId) : null;
    const candidateFollowerIds = Array.from(
      new Set(
        follows
          .map((f) => String(f.userId))
          .filter((uid) => Types.ObjectId.isValid(uid) && uid !== authorIdStr),
      ),
    );

    if (candidateFollowerIds.length === 0) {
      return [];
    }

    const activeFollowers = await this.userModel
      .find({
        _id: {
          $in: candidateFollowerIds.map((id) => new Types.ObjectId(id)),
        },
        status: { $ne: UserStatus.BANNED },
      })
      .select('_id')
      .session(session)
      .lean()
      .exec();
    return activeFollowers.map(user => String(user._id));
  }

  private async syncStoryReleasedStats(
    storyId: Types.ObjectId,
    now: Date,
    options: { bumpUpdatedAt?: boolean } = {},
  ): Promise<void> {
    const firstUnreleased = await this.chapterModel
      .findOne({
        storyId,
        $or: [
          { status: { $ne: ChapterStatus.PUBLISHED } },
        ],
      })
      .sort({ chapterNumber: 1 })
      .select('chapterNumber')
      .lean()
      .exec();

    const countFilter: Record<string, any> = {
      storyId,
      status: ChapterStatus.PUBLISHED,
    };

    if (firstUnreleased) {
      countFilter.chapterNumber = { $lt: firstUnreleased.chapterNumber };
    }

    const chapters = await this.chapterModel
      .find(countFilter)
      .select('wordCount content')
      .lean()
      .exec();

    let wordCount = 0;
    const needWordCountBackfill: any[] = [];

    for (const ch of chapters as any[]) {
      let chWords = ch.wordCount;
      if (typeof chWords !== 'number') {
        chWords = countWords(ch.content || '');
        needWordCountBackfill.push({
          updateOne: {
            filter: { _id: ch._id },
            update: { $set: { wordCount: chWords } },
          },
        });
      }
      wordCount += chWords;
    }

    if (needWordCountBackfill.length > 0) {
      await this.chapterModel.bulkWrite(needWordCountBackfill);
    }

    const updateFields: Record<string, any> = {
      'stats.chapterCount': chapters.length,
      'stats.wordCount': wordCount,
    };

    if (options.bumpUpdatedAt) {
      updateFields.updatedAt = now;
    }

    await this.storyModel.updateOne(
      { _id: storyId },
      { $set: updateFields },
      options.bumpUpdatedAt ? {} : { timestamps: false },
    );
  }
}

