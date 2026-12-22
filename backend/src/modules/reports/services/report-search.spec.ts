import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createConnection, type Connection, Schema, Types } from 'mongoose';
import { AdminQueryReportsDto } from '../dto/reports.dto.js';
import { removeLegacyReportIndex } from '../../../migrations/report-indexes.js';
import { ContentReport, ContentReportSchema, ContentReportTargetType } from '../schemas/content-report.schema.js';
import { ReportsService } from './reports.service.js';

describe('admin report search', () => {
  let server: MongoMemoryServer;
  let db: Connection;
  let service: ReportsService;

  beforeAll(async () => {
    server = await MongoMemoryServer.create();
    db = await createConnection(server.getUri()).asPromise();
    const reports = db.model(ContentReport.name, ContentReportSchema);
    const users = db.model('User', new Schema({ displayName: String }));
    const [sender, reviewer] = await users.create([{ displayName: 'An [QA]' }, { displayName: 'Bảo' }]);
    const targetId = new Types.ObjectId();
    await db.collection('stories').insertOne({ _id: targetId, title: 'Thanh Sơn' });
    const chapterId = new Types.ObjectId();
    await db.collection('chapters').insertOne({ _id: chapterId, title: 'Mưa', chapterNumber: 4, storyId: targetId });
    const postId = new Types.ObjectId();
    await db.collection('forum_posts').insertOne({ _id: postId, title: 'Bài diễn đàn' });
    const commentId = new Types.ObjectId();
    await db.collection('comments').insertOne({ _id: commentId, content: 'Bình luận', forumPostId: postId });
    const common = { userId: sender._id, status: 'REJECTED', reason: 'Lỗi', history: [{ actorId: reviewer._id, note: 'Ghi chú' }] };
    await db.collection('content_reports').insertMany([
      { ...common, targetType: 'STORY', targetId, createdAt: new Date('2026-12-17T16:59:59.999Z') },
      { ...common, targetType: 'STORY', targetId, createdAt: new Date('2026-12-17T17:00:00Z') },
      { ...common, targetType: 'CHAPTER', targetId: chapterId, createdAt: new Date('2026-12-19T16:59:59.999Z') },
      { ...common, targetType: 'COMMENT', targetId: commentId, createdAt: new Date('2026-12-19T17:00:00Z') },
      { ...common, targetType: 'FORUM_POST', targetId: postId, createdAt: new Date('2026-12-19T18:00:00Z') },
    ]);
    service = new ReportsService(reports as never, {} as never, {} as never, {} as never, {} as never, {} as never);
  }, 120000);

  it('preserves the initial report and lists submissions two and three after migration', async () => {
    const isolated = db.useDb('report_migration');
    const reports = isolated.model(ContentReport.name, ContentReportSchema);
    isolated.model('User', new Schema({ displayName: String }));
    const posts = isolated.model('ForumPost', new Schema({ status: String, title: String }), 'forum_posts');
    const post = await posts.create({ status: 'VISIBLE', title: 'QA' });
    const reporter = new Types.ObjectId().toString();
    const local = new ReportsService(reports as never, posts as never, {} as never, {} as never, {} as never, {} as never);
    const target = { targetType: ContentReportTargetType.FORUM_POST, targetId: post._id.toString() };
    const send = (reason: string) => local.submit(reporter, { ...target, reason });
    await reports.init();
    const index = await reports.collection.createIndex({ targetType: 1, targetId: 1, userId: 1 }, { unique: true });
    await send('Lần 1');
    expect(await removeLegacyReportIndex(isolated)).toEqual([index]);
    await expect(send('Lần 2')).rejects.toMatchObject({ status: 409 });
    expect(await removeLegacyReportIndex(isolated, true)).toEqual([index]);
    await send('Lần 2');
    await send('Lần 3');
    expect(await removeLegacyReportIndex(isolated, true)).toEqual([]);
    const result = await local.list(Object.assign(new AdminQueryReportsDto(), target));
    expect(result.pagination.total).toBe(3);
    expect(result.items.map(item => item.reason).sort()).toEqual(['Lần 1', 'Lần 2', 'Lần 3']);
  });

  afterAll(async () => {
    await db?.close();
    await server?.stop();
  });

  it('combines dates in Vietnam, status and literal sender names before pagination', async () => {
    const query = Object.assign(new AdminQueryReportsDto(), {
      search: '[qa]', startDate: '2026-12-18', endDate: '2026-12-19', status: 'REJECTED', page: 2, limit: 1,
    });
    const result = await service.list(query);
    expect(result.pagination.total).toBe(2);
    expect(result.items.map((item) => item.targetType)).toEqual(['STORY']);
    expect((await service.list(Object.assign(new AdminQueryReportsDto(), query, { status: 'PENDING', page: 1 }))).pagination.total).toBe(0);
  });

  it.each([
    ['Thanh Sơn', 3], ['Chương 4', 1], ['diễn đàn', 2], ['Bình luận', 1],
    ['bảo', 5], ['Ghi chú', 5], ['Lỗi', 5], ['.*', 0],
  ] as const)('searches related records for %s', async (search, expected) => {
    const result = await service.list(Object.assign(new AdminQueryReportsDto(), { search }));
    expect(result.pagination.total).toBe(expected);
  });
});
