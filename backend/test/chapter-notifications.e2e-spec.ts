import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createConnection, Types } from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { ChapterReleaseService } from '../src/modules/chapters/services/chapter-release.service.js';
import { ChapterSchema, type ChapterDocument } from '../src/modules/chapters/schemas/chapter.schema.js';
import { NotificationsService } from '../src/modules/notifications/notifications.service.js';
import { NotificationSchema, NotificationType, type NotificationDocument } from '../src/modules/notifications/schemas/notification.schema.js';
import { UserSchema, type UserDocument } from '../src/modules/users/schemas/user.schema.js';
import { FollowSchema, type FollowDocument } from '../src/modules/follows/schemas/follow.schema.js';
import { StorySchema, type StoryDocument } from '../src/modules/stories/schemas/story.schema.js';

async function server(uri: string) {
  const db = await createConnection(uri).asPromise();
  db.model('User', UserSchema);
  const users = db.model<UserDocument>('User');
  db.model('Follow', FollowSchema);
  const follows = db.model<FollowDocument>('Follow');
  db.model('Story', StorySchema);
  const stories = db.model<StoryDocument>('Story');
  db.model('Chapter', ChapterSchema);
  const chapters = db.model<ChapterDocument>('Chapter');
  db.model('Notification', NotificationSchema);
  const inbox = db.model<NotificationDocument>('Notification');
  await Promise.all([users.init(), follows.init(), stories.init(), chapters.init(), inbox.init()]);
  const notifications = new NotificationsService(inbox, users);
  await notifications.onModuleInit();
  const worker = new ChapterReleaseService(chapters, stories, follows, users, notifications);
  return {
    db, inbox, notifications, worker,
    async close() {
      await notifications.onModuleDestroy();
      await db.close();
    },
  };
}

describe('ordered chapter notifications on two independent Mongo connections', () => {
  let mongo: MongoMemoryReplSet;
  let a: Awaited<ReturnType<typeof server>>;
  let b: typeof a;
  const at = (hours: number) => new Date(`2026-03-01T${hours}:00:00+07:00`);
  beforeAll(async () => {
    mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.2.6' } });
    const uri = mongo.getUri('chapter_delivery');
    a = await server(uri);
    b = await server(uri);
  }, 120000);
  afterAll(async () => {
    await Promise.all([a?.close(), b?.close()]);
    await mongo?.stop();
  });

  it('filters the inbox by Vietnamese calendar day before pagination', async () => {
    const userId = new Types.ObjectId();
    const startDate = '2026-03-01';
    const endDate = startDate;
    const midnight = new Date('2026-03-01T00:00:00+07:00').getTime();
    const rows = [-1, 0, 86399999, 86400000].map(offset => ({
      userId, type: NotificationType.SYSTEM, createdAt: new Date(midnight + offset),
      title: String(offset), message: 'Test',
    }));
    const { insertedIds } = await a.db.collection('notifications').insertMany([
      ...rows, { ...rows[1], userId: new Types.ObjectId() },
    ]);
    const list = a.notifications.findAllForUser.bind(a.notifications, String(userId));
    const result = await list({ startDate, endDate, page: 2, limit: 1 });
    expect(result.pagination.totalItems).toBe(2);
    expect(result.items.map(item => item.title)).toEqual(['0']);
    expect((await list({ startDate })).pagination.totalItems).toBe(3);
    expect((await list({ endDate })).pagination.totalItems).toBe(3);
    await expect(list({ startDate, endDate: '2026-02-28' })).rejects.toThrow();
    await a.inbox.deleteMany({ _id: { $in: Object.values(insertedIds) } });
  });

  async function seed(count: number) {
    const storyId = new Types.ObjectId();
    const authorId = new Types.ObjectId();
    const recipients = Array.from({ length: count }, () => new Types.ObjectId());
    const banned = new Types.ObjectId();
    const all = [...recipients, banned, authorId];
    await a.db.collection('users').insertMany(all.map(_id => ({
      _id, email: _id + '@example.invalid', displayName: String(_id),
      status: _id === banned ? 'BANNED' : 'ACTIVE',
    })));
    await a.db.collection('follows').insertMany(all.map(userId => ({ userId, targetId: storyId, targetType: 'STORY' })));
    await a.db.collection('stories').insertOne({
      _id: storyId, authorId, title: 'Story', slug: String(storyId), status: 'PUBLISHED', visibility: 'PUBLIC',
    });
    const chapters = [1, 2, 3, 4].map(chapterNumber => ({
      _id: new Types.ObjectId(), storyId, chapterNumber, title: 'Chapter ' + chapterNumber, content: 'Content',
      status: chapterNumber <= 2 ? 'PUBLISHED' : 'SCHEDULED', wordCount: 1,
      publishAt: chapterNumber === 3 ? at(20) : at(19), revisions: [],
    }));
    await a.db.collection('chapters').insertMany(chapters);
    const notes = () => a.inbox.find({ storyId }).sort({ createdAt: 1 }).lean();
    const run = (instance: typeof a, hour = 20) => instance.worker.releaseAndNotifyStoryChapters(storyId, { now: at(hour) });
    return { storyId, recipients, notes, run, pair: chapters.slice(2).map(ch => String(ch._id)) };
  }

  it('holds chapter 4 at 19h, commits 3 then 4 at 20h and streams both exactly once on both servers', async () => {
    const { run, notes, recipients, pair } = await seed(2);
    const events: string[][] = [[], []];
    const subscriptions = [a, b].map((instance, i) =>
      instance.notifications.getNotificationStream(String(recipients[0])).subscribe(({ data }) => {
        if (data.type === 'NOTIFICATION') events[i].push(String(data.payload.chapterId));
      }));
    try {
      expect(await run(a, 19)).toBe(0);
      expect(await notes()).toHaveLength(0);
      const counts = await Promise.all([run(a), run(b), run(a), run(b)]);
      expect(counts.reduce((sum, count) => sum + count, 0)).toBe(4);
      expect(await run(b, 21)).toBe(0);
      const rows = await notes();
      expect(rows).toHaveLength(4);
      for (const user of recipients) {
        const inbox = rows.filter(row => user.equals(row.userId));
        expect(inbox.map(row => String(row.chapterId))).toEqual(pair);
        expect(inbox[0].createdAt!.getTime()).toBeLessThan(inbox[1].createdAt!.getTime());
      }
      await vi.waitFor(() => expect(events).toEqual([pair, pair]), { timeout: 5000 });
    } finally {
      subscriptions.forEach(subscription => subscription.unsubscribe());
    }
  }, 20000);

  it('rolls back the first 500 on failure in batch two, blocks chapter 4 and retries on another server', async () => {
    const { run, notes, recipients, pair, storyId } = await seed(501);
    const events: string[] = [];
    const sub = b.notifications.getNotificationStream(String(recipients[0])).subscribe(({ data }) => {
      if (data.type === 'NOTIFICATION') events.push(String(data.payload.chapterId));
    });
    const insert = a.inbox.collection.insertMany.bind(a.inbox.collection);
    const spy = vi.spyOn(a.inbox.collection, 'insertMany')
      .mockImplementationOnce(insert)
      .mockRejectedValueOnce(new Error('simulated batch failure'));
    try {
      expect(await run(a)).toBe(0);
      expect(spy).toHaveBeenCalledTimes(2);
      expect(await notes()).toHaveLength(0);
      expect(await a.db.collection('chapters').countDocuments({
        storyId, status: 'PUBLISHED', notifyFollowersPending: true, followerNotifiedAt: null,
      })).toBe(2);
      expect(await b.worker.processPendingReleases()).toBe(1002);
      expect(await run(a)).toBe(0);
      const rows = await notes();
      expect(rows).toHaveLength(1002);
      expect(new Set(rows.map(row => String(row.userId) + '/' + String(row.chapterId))).size).toBe(1002);
      await vi.waitFor(() => expect(events).toEqual(pair), { timeout: 5000 });
    } finally {
      spy.mockRestore();
      sub.unsubscribe();
    }
  }, 30000);

  it('lets another worker take over a failed transaction without overtaking the first chapter', async () => {
    const { pair, run, notes } = await seed(1);
    let unblock!: () => void;
    const proceed = new Promise<void>(resolve => { unblock = resolve; });
    const spy = vi.spyOn(a.inbox.collection, 'insertMany').mockImplementationOnce(async () => {
      await proceed;
      throw new Error('worker A lost its write');
    });
    const competing = vi.spyOn(b.db.model('Chapter'), 'findOneAndUpdate');
    try {
      const first = run(a);
      await vi.waitFor(() => expect(spy).toHaveBeenCalled());
      const second = run(b);
      await vi.waitFor(() => expect(competing).toHaveBeenCalled());
      expect(await notes()).toHaveLength(0);
      unblock();
      expect(await Promise.all([first, second])).toEqual([0, 2]);
      expect((await notes()).map(row => String(row.chapterId))).toEqual(pair);
    } finally {
      unblock();
      spy.mockRestore();
      competing.mockRestore();
    }
  }, 15000);

  it('fills only missing recipients on recovery, even if the existing inbox entry was read', async () => {
    const { storyId, recipients, pair, notes, run } = await seed(2);
    const saved = await a.inbox.create({
      userId: recipients[0], type: NotificationType.NEW_CHAPTER, storyId, chapterId: new Types.ObjectId(pair[0]),
      title: 'Previously recorded', message: 'Chapter 3', isRead: true,
    });
    const results = await Promise.all([run(a), run(b)]);
    expect(results[0] + results[1]).toBe(3);
    const rows = await notes();
    expect(rows).toHaveLength(4);
    expect(rows.find(row => saved._id.equals(row._id))?.isRead).toBe(true);
    for (const id of recipients) {
      expect(rows.filter(row => id.equals(row.userId)).map(row => String(row.chapterId))).toEqual(pair);
    }
  });

  it('retains the committed chapter when the next chapter fails and resumes with only that chapter', async () => {
    const { run, notes, pair } = await seed(1);
    const insert = a.inbox.collection.insertMany.bind(a.inbox.collection);
    const spy = vi.spyOn(a.inbox.collection, 'insertMany')
      .mockImplementationOnce(insert)
      .mockRejectedValueOnce(new Error('chapter four failed'));
    try {
      expect(await run(a)).toBe(1);
      expect((await notes()).map(row => String(row.chapterId))).toEqual([pair[0]]);
      expect(await run(b)).toBe(1);
      expect((await notes()).map(row => String(row.chapterId))).toEqual(pair);
    } finally {
      spy.mockRestore();
    }
  });
});
