import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { vnMidnight } from '../../common/utils/date-range.util.js';
import { InjectModel } from '@nestjs/mongoose';
import { type ClientSession, Model, Types } from 'mongoose';
import { catchError, concatMap, defer, filter, interval, map, merge, Observable, of, Subject } from 'rxjs';
import { buildPaginationMeta, PaginatedResult } from '../../common/dto/pagination.dto.js';
import {
  User,
  UserDocument,
  UserRole,
  UserStatus,
} from '../users/schemas/user.schema.js';
import { ChapterNotificationStream } from './chapter-notification-stream.js';
import { PUBLIC_STORY_FILTER } from '../stories/services/story-access.js';
import { CreateNotificationDto } from './dto/create-notification.dto.js';
import { QueryNotificationsDto } from './dto/query-notifications.dto.js';
import {
  Notification,
  NotificationDocument,
  NotificationType,
} from './schemas/notification.schema.js';

export interface NotificationStreamEvent {
  targetUserIds: string[];
  notification: any;
}

export interface NotificationPopulatedRefs {
  story?: {
    _id: any;
    title: string;
    slug: string;
    coverUrl?: string | null;
  };
  chapter?: {
    _id: any;
    chapterNumber: number;
    title: string;
  };
  actor?: {
    _id: any;
    displayName?: string;

    avatarUrl?: string | null;
  };
}

@Injectable()
export class NotificationsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotificationsService.name);
  private readonly notificationSubject = new Subject<NotificationStreamEvent>();

  private chapterStream?: ChapterNotificationStream;

  async onModuleInit() {
    const db = this.notificationModel.db.db;
    if (!db) throw new Error('Không thể kết nối cơ sở dữ liệu thông báo.');
    this.chapterStream = new ChapterNotificationStream(db.collection(this.notificationModel.collection.name), doc => {
      this.notificationSubject.next({ targetUserIds: [String(doc.userId)], notification: doc });
    });
    await this.chapterStream.start();
  }

  async onModuleDestroy() {
    await this.chapterStream?.close();
  }

  /** Publish only after the caller's transaction has committed. */
  async publishPersisted(id: string): Promise<void> {
    try {
      const notification = await this.notificationModel.findById(id).lean();
      if (notification) this.notificationSubject.next({ targetUserIds: [String(notification.userId)], notification });
    } catch (error) { this.logger.warn(`Không phát được SSE thông báo ${id}: ${String(error)}`); }
  }

  constructor(
    @InjectModel(Notification.name)
    private notificationModel: Model<NotificationDocument>,
    @InjectModel(User.name)
    private userModel: Model<UserDocument>,
  ) { }

  getNotificationStream(userId: string): Observable<{ data: any }> {
    const userStream = this.notificationSubject.asObservable().pipe(
      filter((event) => event.targetUserIds.includes(userId)),
      concatMap((event) => {
        const notification = event.notification;
        if (!notification.storyId || notification.type === NotificationType.MODERATION) return of(event);
        const storyId = notification.storyId._id ?? notification.storyId;
        return defer(() => this.notificationModel.db.collection('stories').findOne({
          _id: new Types.ObjectId(String(storyId)), ...PUBLIC_STORY_FILTER,
        }, { projection: { _id: 1 } })).pipe(
          filter((story) => Boolean(story)),
          map(() => event),
          catchError(() => of()),
        );
      }),
      map((event) => ({
        data: {
          type: 'NOTIFICATION',
          payload: event.notification,
        },
      })),
    );

    const heartbeat = interval(25000).pipe(
      map(() => ({
        data: {
          type: 'HEARTBEAT',
        },
      })),
    );

    return merge(userStream, heartbeat);
  }

  async create(dto: CreateNotificationDto, session?: ClientSession): Promise<NotificationDocument> {
    const notification = new this.notificationModel({
      userId: new Types.ObjectId(dto.userId),
      type: dto.type,
      title: dto.title,
      message: dto.message,
      storyId: dto.storyId ? new Types.ObjectId(dto.storyId) : null,
      chapterId: dto.chapterId ? new Types.ObjectId(dto.chapterId) : null,
      actorId: dto.actorId ? new Types.ObjectId(dto.actorId) : null,
      referenceId: dto.referenceId ?? null,
      isRead: false,
    });
    if (session) return notification.save({ session });
    const saved = await notification.save();
    let notificationForEvent: any = saved;
    try {
      const populated = await this.notificationModel
        .findById(saved._id)
        .populate('storyId', 'title slug coverUrl')
        .populate('chapterId', 'chapterNumber title')
        .populate('actorId', 'displayName avatarUrl')
        .exec();
      if (populated) notificationForEvent = populated;
    } catch {
      // fallback to saved
    }

    this.notificationSubject.next({
      targetUserIds: [saved.userId.toString()],
      notification: notificationForEvent,
    });

    return saved;
  }

  private notificationForBatchEvent(doc: any, populatedRefs?: NotificationPopulatedRefs): any {
    let notificationForEvent: any =
      typeof doc.toObject === 'function' ? doc.toObject() : { ...doc };

    if (populatedRefs) {
      if (
        populatedRefs.story &&
        doc.storyId &&
        String(doc.storyId) === String(populatedRefs.story._id)
      ) {
        notificationForEvent = {
          ...notificationForEvent,
          storyId: populatedRefs.story,
        };
      }
      if (
        populatedRefs.chapter &&
        doc.chapterId &&
        String(doc.chapterId) === String(populatedRefs.chapter._id)
      ) {
        notificationForEvent = {
          ...notificationForEvent,
          chapterId: populatedRefs.chapter,
        };
      }
      if (
        populatedRefs.actor &&
        doc.actorId &&
        String(doc.actorId) === String(populatedRefs.actor._id)
      ) {
        notificationForEvent = {
          ...notificationForEvent,
          actorId: populatedRefs.actor,
        };
      }
    }

    return notificationForEvent;
  }

  async createMany(
    dtos: CreateNotificationDto[],
    populatedRefs?: NotificationPopulatedRefs,
    chapterWrite?: { session: ClientSession; createdAt: Date },
  ): Promise<void> {
    if (!dtos || dtos.length === 0) return;

    const docs = dtos.map((dto) => ({
      ...(chapterWrite && { createdAt: chapterWrite.createdAt }),
      userId: new Types.ObjectId(dto.userId),
      type: dto.type,
      title: dto.title,
      message: dto.message,
      storyId: dto.storyId ? new Types.ObjectId(dto.storyId) : null,
      chapterId: dto.chapterId ? new Types.ObjectId(dto.chapterId) : null,
      actorId: dto.actorId ? new Types.ObjectId(dto.actorId) : null,
      referenceId: dto.referenceId ?? null,
      isRead: false,
    }));

    const BATCH_SIZE = 500;
    for (let i = 0; i < docs.length; i += BATCH_SIZE) {
      const batch = docs.slice(i, i + BATCH_SIZE);
      if (chapterWrite) {
        // Only the change stream can publish these events, after commit on the primary.
        await this.notificationModel.insertMany(batch, { session: chapterWrite.session });
        continue;
      }
      const inserted = await this.notificationModel.insertMany(batch);

      for (const doc of inserted as any[]) {
        const notificationForEvent = this.notificationForBatchEvent(doc, populatedRefs);

        this.notificationSubject.next({
          targetUserIds: [doc.userId.toString()],
          notification: notificationForEvent,
        });
      }
    }
  }

  async notifyFollowersNewChapter(params: {
    followerIds: (string | Types.ObjectId)[];
    story: {
      _id: Types.ObjectId | string;
      title: string;
      slug: string;
      coverUrl?: string | null;
      authorId?: Types.ObjectId | string | null;
    };
    chapter: {
      _id: Types.ObjectId | string;
      chapterNumber: number;
      title: string;
    };
  }, session: ClientSession): Promise<number> {
    const authorIdStr = params.story.authorId
      ? String(params.story.authorId)
      : null;

    const uniqueFollowerIds = Array.from(
      new Set(
        (params.followerIds || [])
          .map((id) => String(id))
          .filter((id) => Types.ObjectId.isValid(id) && id !== authorIdStr),
      ),
    );

    if (uniqueFollowerIds.length === 0) return 0;

    const title = `Chương mới: ${params.story.title}`;
    const message = `Chương ${params.chapter.chapterNumber}: "${params.chapter.title}" vừa được phát hành. Bấm để đọc ngay!`;

    const storyId = new Types.ObjectId(String(params.story._id));
    const type = NotificationType.NEW_CHAPTER;
    const existing = await this.notificationModel.distinct('userId', {
      type, storyId, chapterId: new Types.ObjectId(String(params.chapter._id)),
    }).session(session);
    const delivered = new Set(existing.map(String));
    const missing = uniqueFollowerIds.filter(id => !delivered.has(id));
    if (!missing.length) return 0;

    // Keep inbox ordering stable even with equal timestamps or clock skew across servers.
    const previous = await this.notificationModel.findOne({ type, storyId })
      .sort({ createdAt: -1 }).select('createdAt').session(session).lean();
    const createdAt = new Date(Math.max(Date.now(), (previous?.createdAt?.getTime() ?? 0) + 1));
    const dtos: CreateNotificationDto[] = missing.map((userId) => ({
      userId,
      type: NotificationType.NEW_CHAPTER,
      title,
      message,
      storyId: String(params.story._id),
      chapterId: String(params.chapter._id),
      actorId: authorIdStr ?? undefined,
      referenceId: String(params.chapter._id),
    }));

    await this.createMany(dtos, undefined, { session, createdAt });
    return missing.length;
  }

  async markNewChapterNotificationsAsRead(
    userId: string,
    filter: {
      chapterId?: string | Types.ObjectId;
      storyId?: string | Types.ObjectId;
      storyIds?: (string | Types.ObjectId)[];
    } = {},
  ): Promise<number> {
    if (!Types.ObjectId.isValid(userId)) return 0;

    const query: Record<string, any> = {
      userId: new Types.ObjectId(userId),
      type: NotificationType.NEW_CHAPTER,
      isRead: false,
    };

    if (filter.chapterId && Types.ObjectId.isValid(String(filter.chapterId))) {
      query.chapterId = new Types.ObjectId(String(filter.chapterId));
    } else if (filter.storyId && Types.ObjectId.isValid(String(filter.storyId))) {
      query.storyId = new Types.ObjectId(String(filter.storyId));
    } else if (filter.storyIds && filter.storyIds.length > 0) {
      const validStoryIds = filter.storyIds
        .map((id) => String(id))
        .filter((id) => Types.ObjectId.isValid(id))
        .map((id) => new Types.ObjectId(id));
      if (validStoryIds.length === 0) return 0;
      query.storyId = { $in: validStoryIds };
    }

    const result = await this.notificationModel.updateMany(query, {
      $set: { isRead: true, readAt: new Date() },
    });
    return result.modifiedCount ?? 0;
  }

  async notifyNewAuthorRequestToAdmins(
    adminAndManagerIds: string[],
    applicantName: string,
    penName: string,
    applicantUserId: string,
    requestId: string,
  ): Promise<void> {
    if (!adminAndManagerIds || adminAndManagerIds.length === 0) return;

    const title = '📝 Đơn đăng ký tác giả mới!';
    const message = `Người dùng "${applicantName}" vừa gửi đơn đăng ký tác giả với bút danh "${penName}". Vui lòng kiểm tra và xét duyệt.`;

    try {
      const items: CreateNotificationDto[] = adminAndManagerIds.map((adminId) => ({
        userId: adminId,
        type: NotificationType.MODERATION,
        title,
        message,
        actorId: applicantUserId,
        referenceId: requestId,
      }));
      await this.createMany(items);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.error(
        `Không thể tạo thông báo đơn tác giả mới cho admin: ${msg}`,
      );
    }
  }

  async notifyAuthorRequestResult(
    targetUserId: string,
    approved: boolean,
    penName: string,
    adminNote?: string | null,
  ): Promise<void> {
    const title = approved
      ? '🎉 Đơn đăng ký tác giả được duyệt!'
      : '❌ Đơn đăng ký tác giả bị từ chối';

    const message = approved
      ? `Chúc mừng! Đơn đăng ký tác giả với bút danh "${penName}" của bạn đã được duyệt. Bạn có thể bắt đầu đăng truyện ngay bây giờ.`
      : `Đơn đăng ký tác giả với bút danh "${penName}" của bạn đã bị từ chối.${adminNote ? ` Lý do: ${adminNote}` : ' Vui lòng kiểm tra lại thông tin và thử lại.'}`;

    try {
      await this.create({
        userId: targetUserId,
        type: NotificationType.MODERATION,
        title,
        message,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.error(
        `Không thể tạo thông báo MODERATION cho user ${targetUserId}: ${msg}`,
      );
    }
  }

  async notifyModerationToModerators(
    title: string,
    message: string,
    meta: { storyId?: string; chapterId?: string; actorId?: string } = {},
  ): Promise<void> {
    try {
      const moderators = await this.userModel
        .find(
          {
            role: { $in: [UserRole.ADMIN, UserRole.MANAGER] },
            status: UserStatus.ACTIVE,
          },
          '_id',
        )
        .lean();

      if (moderators.length === 0) return;

      await this.createMany(
        moderators.map((moderator) => ({
          userId: moderator._id.toString(),
          type: NotificationType.MODERATION,
          title,
          message,
          storyId: meta.storyId,
          chapterId: meta.chapterId,
          actorId: meta.actorId,
        })),
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.error(
        `Không thể tạo thông báo kiểm duyệt cho Admin/Manager: ${msg}`,
      );
    }
  }

  async findAllForUser(
    userId: string,
    query: QueryNotificationsDto,
  ): Promise<PaginatedResult<NotificationDocument>> {
    const { type, isRead, page = 1, limit = 20 } = query;
    const filter: Record<string, any> = {
      userId: new Types.ObjectId(userId),
      ...await this.visibleStoryNotifications(userId),
    };

    if (type) filter.type = type;
    if (isRead !== undefined) filter.isRead = isRead;
    const { startDate, endDate } = query;
    if (startDate && endDate && startDate > endDate) {
      throw new BadRequestException('Ngày kết thúc phải từ ngày bắt đầu trở đi.');
    }
    if (startDate || endDate) {
      const range: { $gte?: Date; $lt?: Date } = {};
      if (startDate) range.$gte = vnMidnight(startDate);
      if (endDate) {
        const nextDay = vnMidnight(endDate);
        nextDay.setUTCDate(nextDay.getUTCDate() + 1);
        range.$lt = nextDay;
      }
      filter.createdAt = range;
    }

    const skip = (page - 1) * limit;

    const [items, totalItems] = await Promise.all([
      this.notificationModel
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .populate('storyId', 'title slug coverUrl')
        .populate('chapterId', 'chapterNumber title')
        .populate('actorId', 'displayName avatarUrl')
        .exec(),
      this.notificationModel.countDocuments(filter),
    ]);

    // Older report letters included internal IDs. Leave stored records untouched.
    for (const item of items) {
      if (item.type === NotificationType.SYSTEM && String(item.referenceId).startsWith('report:') &&
          /\nMã báo cáo: #[a-f0-9]{8}$/i.test(item.message)) {
        item.message = item.message
          .replace(/\nMã báo cáo: #[a-f0-9]{8}$/i, '')
          .replace(/^Bình luận #[a-f0-9]{8}\n/i, 'Bình luận\n')
          .replace('\nTrạng thái mới: Đang xem xét', '\n\nBan quản trị đang xem xét báo cáo và chưa có kết luận về vi phạm.');
      }
    }
    return {
      items,
      pagination: buildPaginationMeta(totalItems, page, limit),
    };
  }

  async countUnread(userId: string): Promise<{ unreadCount: number }> {
    const unreadCount = await this.notificationModel.countDocuments({
      userId: new Types.ObjectId(userId),
      isRead: false,
      ...await this.visibleStoryNotifications(userId),
    });
    return { unreadCount };
  }

  private async visibleStoryNotifications(userId: string) {
    const ids = await this.notificationModel.distinct('storyId', {
      userId: new Types.ObjectId(userId), type: { $ne: NotificationType.MODERATION },
    });
    const visible = await this.notificationModel.db.collection('stories').distinct('_id', {
      _id: { $in: ids }, ...PUBLIC_STORY_FILTER,
    });
    return { $nor: [{ type: { $ne: NotificationType.MODERATION }, storyId: { $nin: [...visible, null] } }] };
  }

  async markOneAsRead(notificationId: string, userId: string): Promise<NotificationDocument> {
    const notification = await this.notificationModel.findOneAndUpdate(
      {
        _id: new Types.ObjectId(notificationId),
        userId: new Types.ObjectId(userId),
        ...await this.visibleStoryNotifications(userId),
      },
      { isRead: true, readAt: new Date() },
      { returnDocument: 'after' },
    );

    if (!notification) {
      throw new NotFoundException('Không tìm thấy thông báo');
    }

    return notification;
  }

  async markAllAsRead(userId: string): Promise<{ modifiedCount: number }> {
    const result = await this.notificationModel.updateMany(
      { userId: new Types.ObjectId(userId), isRead: false },
      { isRead: true, readAt: new Date() },
    );
    return { modifiedCount: result.modifiedCount };
  }

  async deleteOne(notificationId: string, userId: string): Promise<void> {
    const result = await this.notificationModel.deleteOne({
      _id: new Types.ObjectId(notificationId),
      userId: new Types.ObjectId(userId),
    });

    if (result.deletedCount === 0) {
      throw new NotFoundException('Không tìm thấy thông báo');
    }
  }

  async deleteAllRead(userId: string): Promise<{ deletedCount: number }> {
    const result = await this.notificationModel.deleteMany({
      userId: new Types.ObjectId(userId),
      isRead: true,
    });
    return { deletedCount: result.deletedCount };
  }
}
