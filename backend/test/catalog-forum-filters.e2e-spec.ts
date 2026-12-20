import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { JwtService } from '@nestjs/jwt';
import { Types } from 'mongoose';
import request from 'supertest';
import { isolatedApp } from './helpers/isolated-app.js';

describe('catalog and forum filtering over authenticated HTTP', () => {
  let fixture: Awaited<ReturnType<typeof isolatedApp>>;
  let token: string;
  const reader = new Types.ObjectId(), writer = new Types.ObjectId();
  const genre = new Types.ObjectId(), tag = new Types.ObjectId();
  const old = new Types.ObjectId(), recent = new Types.ObjectId();
  const posts = Array.from({ length: 13 }, () => new Types.ObjectId());
  beforeAll(async () => {
    fixture = await isolatedApp();
    await fixture.db.model('User').create([
      { _id: reader, email: 'filter-reader@example.invalid', displayName: 'Bạn đọc', status: 'ACTIVE', role: 'USER' },
      { _id: writer, email: 'filter-writer@example.invalid', displayName: 'Người viết [A]', status: 'ACTIVE', role: 'AUTHOR' },
    ]);
    token = await fixture.app.get(JwtService).signAsync({ sub: String(reader), tokenType: 'access', versionToken: 0 }, { secret: 'QA_TEST_quality_access_secret' });
    await fixture.db.collection('genres').insertOne({ _id: genre, name: 'Huyền huyễn', slug: 'fantasy' });
    await fixture.db.collection('tags').insertOne({ _id: tag, name: 'Phiêu lưu', slug: 'adventure', isActive: true });
    await fixture.db.collection('follows').insertOne({ userId: reader, targetId: writer, targetType: 'AUTHOR', createdAt: new Date() });
    await fixture.db.collection('stories').insertMany([
      { _id: old, title: 'Old', slug: 'old', authorId: writer, genreIds: [genre], tagIds: [tag], status: 'PUBLISHED', visibility: 'PUBLIC', progressState: 'ONGOING', publishedAt: new Date('2026-11-01'), updatedAt: new Date('2026-12-02'), stats: { chapterCount: 0, wordCount: 0, viewCount: 100, ratingAverage: 2 } },
      { _id: recent, title: 'Recent', slug: 'recent', authorId: writer, genreIds: [genre], tagIds: [tag], status: 'PUBLISHED', visibility: 'PUBLIC', progressState: 'ONGOING', publishedAt: new Date('2026-12-01'), updatedAt: new Date('2026-12-01'), stats: { chapterCount: 0, wordCount: 0, viewCount: 10, ratingAverage: 5 } },
      { title: 'Private', slug: 'private', authorId: writer, genreIds: [genre], status: 'PUBLISHED', visibility: 'PRIVATE', stats: { viewCount: 99999 } },
    ]);
    await fixture.db.collection('story_daily_views').insertMany([
      { storyId: old, date: '2026-12-01', views: 3 }, { storyId: old, date: '2026-12-02', views: 999 },
      { storyId: recent, date: '2026-12-01', views: 8 },
    ]);
    await fixture.db.collection('forum_posts').insertMany(posts.map((_id, index) => ({
      _id, title: `Bài ${index}`, slug: `bai-${index}`, content: 'Nội dung', userId: writer, status: 'VISIBLE',
      createdAt: new Date(Date.UTC(2026, 11, index + 1)), updatedAt: new Date(), viewCount: 100 - index,
      likedBy: index === 3 ? [writer] : [], commentCount: index === 2 ? 99 : 0,
    })));
    await fixture.db.collection('forum_posts').insertOne({ title: 'Hidden', slug: 'hidden', userId: writer, status: 'HIDDEN', viewCount: 99999, likedBy: [writer, reader] });
  }, 120_000);
  afterAll(async () => { await fixture?.close(); });
  const get = (url: string) => request(fixture.app.getHttpServer()).get(url);

  it('defaults both catalogs to newest publications and keeps personalized scope under explicit metric ordering', async () => {
    await get('/api/stories/for-you').expect(401);
    const catalog = await get('/api/stories?limit=1').expect(200);
    expect(catalog.body.data.items[0].title).toBe('Recent');
    for (const [sortBy, expected] of [['', 'Recent'], ['published', 'Recent'], ['views', 'Old'], ['rating', 'Recent'], ['updated', 'Old']]) {
      const result = await get('/api/stories/for-you?limit=1' + (sortBy ? `&sortBy=${sortBy}` : '')).set('Authorization', `Bearer ${token}`).expect(200);
      expect(result.body.data.personalized).toBe(true);
      expect(result.body.data.pagination.totalItems).toBe(2);
      expect(result.body.data.items[0].title).toBe(expected);
      expect(result.headers['cache-control']).toBe('private, no-store');
    }
    const filtered = await get('/api/stories/for-you?sortBy=views&genre=fantasy&tag=adventure&progressState=ONGOING&startDate=2026-12-01&endDate=2026-12-01&limit=1').set('Authorization', `Bearer ${token}`).expect(200);
    expect(filtered.body.data.items[0].title).toBe('Recent');
    expect(filtered.body.data.items[0].stats.viewsInRange).toBe(8);
    expect(filtered.body.data.pagination.totalItems).toBe(2);
    await get('/api/stories/for-you?sortBy=invalid').set('Authorization', `Bearer ${token}`).expect(400);
  });

  it('accepts public feed search and metric sort, combining posting dates before pagination', async () => {
    const first = await get('/api/forum/posts?search=Bài%200').expect(200);
    expect(first.body.data.items.map((row: { title: string }) => row.title)).toEqual(['Bài 0']);
    for (const [sortBy, title] of [['views', 'Bài 0'], ['likes', 'Bài 3'], ['comments', 'Bài 2']]) {
      const result = await get(`/api/forum/posts?sortBy=${sortBy}&limit=1`).expect(200);
      expect(result.body.data.items[0].title).toBe(title);
      expect(result.body.data.pagination.total).toBe(13);
    }
    const result = await get('/api/forum/posts').query({ search: '[A]', sortBy: 'views', startDate: '2026-12-02', endDate: '2026-12-03', page: 2, limit: 1 }).expect(200);
    expect(result.body.data.items[0].title).toBe('Bài 2');
    expect(result.body.data.pagination).toMatchObject({ total: 2, totalPages: 2, page: 2 });
    expect(result.body.data.items[0].userId).not.toHaveProperty('email');
    await get('/api/forum/posts?sortBy=invalid').expect(400);
    await get('/api/forum/posts?startDate=2026-12-01').expect(400);
  });

  it('keeps forum likes, views, sharing and personal management compatible with feed filtering', async () => {
    const id = String(posts[0]);
    await request(fixture.app.getHttpServer()).post(`/api/forum/posts/${id}/like`).set('Authorization', `Bearer ${token}`).expect(200);
    const result = await get('/api/forum/posts?sortBy=likes&search=Bài%200').set('Authorization', `Bearer ${token}`).expect(200);
    expect(result.body.data.items[0]).toMatchObject({ likedByMe: true, likeCount: 1 });
    expect(result.body.data.items[0]).not.toHaveProperty('likedBy');
    await request(fixture.app.getHttpServer()).delete(`/api/forum/posts/${id}/like`).set('Authorization', `Bearer ${token}`).expect(200);
    await request(fixture.app.getHttpServer()).post(`/api/forum/posts/${id}/view`).expect(200);
    await request(fixture.app.getHttpServer()).post(`/api/forum/posts/${id}/share`).set('Authorization', `Bearer ${token}`).expect(200);
    const detail = await get(`/api/forum/posts/${id}`).set('Authorization', `Bearer ${token}`).expect(200);
    expect(detail.body.data).toMatchObject({ likeCount: 0, viewCount: 101, shareCount: 1 });
    const mine = await get('/api/forum/posts/me?status=VISIBLE').set('Authorization', `Bearer ${token}`).expect(200);
    expect(mine.body.data.pagination.total).toBe(0);
  });
});
