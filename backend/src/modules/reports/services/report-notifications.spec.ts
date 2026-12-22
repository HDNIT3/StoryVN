import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createConnection, type Connection, Schema, Types } from 'mongoose';
import { NotificationsService } from '../../notifications/notifications.service.js';
import { NotificationSchema } from '../../notifications/schemas/notification.schema.js';
import { ContentReportSchema, ContentReportStatus as Status, ContentReportTargetType as Target } from '../schemas/content-report.schema.js';
import { ReportsService } from './reports.service.js';

describe('report status inbox delivery', () => {
  let mongo: MongoMemoryReplSet;
  let db: Connection;
  let service: ReportsService;
  let notifications: NotificationsService;
  const reviewer = { _id: new Types.ObjectId() } as never;
  beforeAll(async () => {
    mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.2.6' } });
    db = await createConnection(mongo.getUri()).asPromise();
    for (const name of ['Story', 'Chapter', 'User']) db.model(name, new Schema({}));
    notifications = new NotificationsService(db.model('Notification', NotificationSchema) as never, {} as never);
    const content = (name: string) => db.model(name, new Schema({}, { strict: false }), name) as never;
    service = new ReportsService(db.model('ContentReport', ContentReportSchema) as never,
      content('posts'), content('stories'), content('chapters'), content('comments'), notifications);
  }, 120000);
  afterAll(async () => {
    await db?.close();
    await mongo?.stop();
  });

  async function seed(targetType: Target, self = false) {
    const userId = new Types.ObjectId();
    const owner = self ? userId : new Types.ObjectId();
    const storyId = new Types.ObjectId();
    const targetId = targetType === Target.STORY ? storyId : new Types.ObjectId();
    await db.collection('stories').insertOne({ _id: storyId, status: 'PUBLISHED', visibility: 'PUBLIC', authorId: owner, title: 'QA' });
    if (targetType === Target.CHAPTER) await db.collection('chapters').insertOne({ _id: targetId, storyId, status: 'PUBLISHED', chapterNumber: 5 });
    if (targetType === Target.COMMENT || targetType === Target.FORUM_POST) {
      await db.collection(targetType === Target.COMMENT ? 'comments' : 'posts').insertOne({
        _id: targetId, status: 'VISIBLE', userId: owner, title: 'QA',
      });
    }
    await service.submit(String(userId), { targetType, targetId: String(targetId), reason: '[Vi phạm bản quyền / Đạo văn] private reason' });
    const report = await db.collection('content_reports').findOne({ userId });
    const id = String(report!._id);
    const change = (status: Status) => service.updateStatus(id, { status, resolutionNote: 'private note', publicReply: 'Đã nhận bằng chứng.' }, reviewer);
    const messages = () => db.collection('notifications').find({ referenceId: 'report:' + id }).toArray();
    return { userId, owner, targetId, change, messages };
  }

  it.each(Object.values(Target))('delivers once per side for %s even after removal', async type => {
    const { userId, owner, targetId, change, messages } = await seed(type);
    for (const collection of ['posts', 'stories', 'chapters', 'comments']) {
      await db.collection(collection).deleteOne({ _id: targetId });
    }
    const first = await messages();
    expect(first).toHaveLength(1);
    expect(first[0].userId).toEqual(owner);
    expect(first[0].message).toContain('có dấu hiệu vi phạm bản quyền');
    expect(first[0].message).not.toMatch(/private|#[a-f0-9]{8}/i);
    await Promise.all([change(Status.IN_REVIEW), change(Status.IN_REVIEW)]);
    const items = (await messages()).filter(item => !item._id.equals(first[0]._id));
    expect(items.map(item => String(item.userId)).sort()).toEqual([String(userId), String(owner)].sort());
    for (const item of items) {
      expect(item.message).toContain('đang xem xét');
      expect(item.message).toContain('Đã nhận bằng chứng.');
      expect(item.message).not.toContain('Mã báo cáo');
      expect(item.message).not.toMatch(/private/);
      expect(item.actorId).toBeNull();
      expect(item.isRead).toBe(false);
    }
    await change(Status.ACTION_TAKEN);
    await change(Status.PENDING);
    await change(Status.REJECTED);
    expect(await messages()).toHaveLength(9);
  });

  it('hides obsolete report and comment IDs in existing inbox letters', async () => {
    const userId = new Types.ObjectId();
    await db.collection('notifications').insertOne({
      userId, type: 'SYSTEM', referenceId: 'report:old', title: 'Cập nhật',
      message: 'Bình luận #abcdef01\nTrạng thái mới: Đang xem xét\nMã báo cáo: #e74d1710',
    });
    const { items } = await notifications.findAllForUser(String(userId), {});
    expect(items[0].message).not.toContain('#');
    expect(items[0].message).toContain('Ban quản trị đang xem xét');
  });

  it('resolves a legacy report and deduplicates self reports', async () => {
    const { userId, change, messages } = await seed(Target.COMMENT, true);
    await db.collection('content_reports').updateOne({ userId }, { $unset: { targetOwnerId: 1, targetLabel: 1 } });
    await change(Status.REJECTED);
    expect(await messages()).toHaveLength(1);
    expect((await messages())[0].message).toContain('Bình luận');
  });

  it('rolls back both the status and first letter on second write failure', async () => {
    const { userId, change, messages } = await seed(Target.STORY);
    const original = notifications.create.bind(notifications);
    const spy = vi.spyOn(notifications, 'create').mockImplementationOnce(original).mockRejectedValueOnce(new Error('write failed'));
    try {
      await expect(change(Status.IN_REVIEW)).rejects.toThrow('write failed');
      expect(await messages()).toHaveLength(1);
      expect((await db.collection('content_reports').findOne({ userId }))?.status).toBe(Status.PENDING);
    } finally {
      spy.mockRestore();
    }
  });
});
