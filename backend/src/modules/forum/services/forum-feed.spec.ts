import 'reflect-metadata';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createConnection, type Connection, Types } from 'mongoose';
import { ForumService } from './forum.service.js';
import { ForumPost, ForumPostSchema } from '../schemas/forum-post.schema.js';
import { QueryForumPostsDto } from '../dto/forum.dto.js';
import { ForumController } from '../controllers/forum.controller.js';
import { User, UserSchema } from '../../users/schemas/user.schema.js';

describe('forum feed filters with isolated MongoDB', () => {
  let mongo: MongoMemoryServer;
  let db: Connection;
  let service: ForumService;
  const writer = new Types.ObjectId();
  const reader = new Types.ObjectId();
  const input = (value = {}) => Object.assign(new QueryForumPostsDto(), value);

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    db = await createConnection(mongo.getUri()).asPromise();
    db.model(User.name, UserSchema);
    service = new ForumService(db.model(ForumPost.name, ForumPostSchema), {} as never);
  }, 120_000);
  afterAll(async () => { await db?.close(); await mongo?.stop(); });
  beforeEach(async () => {
    await db.collection('forum_posts').deleteMany({});
    await db.collection('users').deleteMany({});
    await db.collection('users').insertOne({ _id: writer, displayName: 'Người kể [A]', email: 'private@example.test', password: 'private' });
    await db.collection('forum_posts').insertMany(Array.from({ length: 13 }, (_, index) => ({
      title: `Bài viết ${index}`, slug: `bai-viet-${index}`, content: 'Nội dung', userId: writer,
      status: 'VISIBLE', createdAt: new Date(Date.UTC(2026, 11, 1 + index)),
      updatedAt: new Date(), viewCount: 100 - index, commentCount: index === 2 ? 99 : 0,
      likedBy: index === 3 ? [reader, writer] : [], sharedBy: [reader],
    })));
    for (const status of ['PENDING', 'HIDDEN', 'REJECTED', 'DELETED']) {
      await db.collection('forum_posts').insertOne({ title: `Secret ${status}`, slug: status, userId: writer, status, viewCount: 99999, likedBy: [writer, reader], commentCount: 99999 });
    }
  });

  it('finds older titles and author names across pages, with literal search and matching totals', async () => {
    expect((await service.list(input())).items.map((row) => row.title)).not.toContain('Bài viết 0');
    const result = await service.list(input({ search: 'Bài viết 0' }), undefined, String(reader));
    expect(result.pagination).toMatchObject({ total: 1, totalPages: 1 });
    expect(result.items[0].title).toBe('Bài viết 0');
    const author = await service.list(input({ search: '[A]', page: 2 }), undefined, String(reader));
    expect(author.pagination.total).toBe(13);
    expect(author.items).toHaveLength(3);
    expect(author.items[0]).toHaveProperty('userId', { _id: writer, displayName: 'Người kể [A]' });
    expect(author.items[0]).not.toHaveProperty('likedBy');
    expect(author.items[0]).not.toHaveProperty('sharedBy');
    expect(author.items[0]).not.toHaveProperty('reportCount');
    expect(author.items[0].sharedByMe).toBe(true);
    expect((await service.list(input({ search: '.*' }))).pagination.total).toBe(0);
  });

  it.each([['views', 'Bài viết 0'], ['likes', 'Bài viết 3'], ['comments', 'Bài viết 2']] as const)('sorts %s before pagination and preserves public visibility', async (sortBy, first) => {
    const result = await service.list(input({ sortBy, limit: 1 }), undefined, String(reader));
    expect(result.pagination.total).toBe(13);
    expect(result.items[0].title).toBe(first);
    if (sortBy === 'likes') {
      expect(result.items[0].likeCount).toBe(2);
      expect(result.items[0].likedByMe).toBe(true);
    }
    const pages = await Promise.all([1, 2, 3].map(page => service.list(input({ sortBy, page, limit: 5 }))));
    expect(new Set(pages.flatMap(page => page.items.map(row => String(row._id)))).size).toBe(13);
  });

  it('filters by the current author role before counting and paginating', async () => {
    await db.collection('users').updateOne({ _id: writer }, { $set: { role: 'ADMIN' } });
    await db.collection('users').insertOne({ _id: reader, displayName: 'Manager', role: 'MANAGER' });
    await db.collection('forum_posts').updateOne({ title: 'Bài viết 0' }, { $set: { userId: reader } });
    const managers = await service.list(input({ authorRole: 'MANAGER', limit: 1 }));
    expect(managers.pagination.total).toBe(1);
    expect(managers.items[0]).toMatchObject({ title: 'Bài viết 0', userId: { role: 'MANAGER' } });
    const admins = await service.list(input({ authorRole: 'ADMIN', search: '[A]', sortBy: 'views', limit: 1 }));
    expect(admins.pagination.total).toBe(12);
    expect(admins.items[0]).toMatchObject({ title: 'Bài viết 1', userId: { role: 'ADMIN' } });
    expect((await service.list(input())).items[0].userId).toHaveProperty('role', 'ADMIN');
  });

  it('combines author search, sort and inclusive Vietnam posting dates before counting', async () => {
    const date = { startDate: '2026-12-02', endDate: '2026-12-03' };
    const newest = await service.list(input(date));
    const filtered = await service.list(input({ ...date, search: '[A]', sortBy: 'views', limit: 1 }));
    expect(newest.pagination.total).toBe(2);
    expect(filtered.pagination.total).toBe(2);
    expect(filtered.items[0].title).toBe('Bài viết 1');
    expect((await service.list(input({ ...date, search: '[A]', sortBy: 'views', limit: 1, page: 2 }))).items[0].title).toBe('Bài viết 2');
    await expect(service.list(input({ startDate: '2026-12-02' }))).rejects.toThrow();
    await expect(service.list(input({ startDate: '2026-12-03', endDate: '2026-12-02' }))).rejects.toThrow();
  });

  it('validates the public controller query while preserving newest as the default', async () => {
    const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
    const metadata = { type: 'query' as const, metatype: QueryForumPostsDto };
    const query = await pipe.transform({ page: '1', search: ' [A] ', sortBy: 'likes', startDate: '2026-12-01', endDate: '2026-12-13' }, metadata);
    const result = await new ForumController(service).list(query);
    expect(result.data.items[0].title).toBe('Bài viết 3');
    expect(result.data.pagination.total).toBe(13);
    for (const invalid of [{ authorRole: 'OTHER' }, { sortBy: 'invalid' }, { search: 'a'.repeat(201) }, { search: { $ne: '' } }, { page: '0' }]) {
      await expect(pipe.transform(invalid, metadata)).rejects.toBeInstanceOf(BadRequestException);
    }
  });
});
