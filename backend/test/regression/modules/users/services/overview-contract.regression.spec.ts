import 'reflect-metadata';
import { afterEach, expect, it, vi } from 'vitest';
import { Types } from 'mongoose';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { AuthorsService } from '../../../../../src/modules/users/services/authors.service.js';

afterEach(() => vi.useRealTimers());
it('preserves full Studio overview, revenue and interaction queries for empty/range/all-time requests', async () => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-10T10:00:00Z'));
  const id = (n: number) => new Types.ObjectId(String(n).padStart(24, '0'));
  const chain = (value: unknown) => { const q = { lean: vi.fn(), exec: vi.fn().mockResolvedValue(value), select: vi.fn(), sort: vi.fn(), limit: vi.fn(), populate: vi.fn() }; for (const key of ['lean', 'select', 'sort', 'limit', 'populate'] as const) q[key].mockReturnValue(q); return q; };
  const actual: Record<string, unknown> = {};
  const cases = [true, false].flatMap(empty =>
    [{}, { startDate: '2026-12-09', endDate: '2026-12-10' }].map(query =>
      ({ empty, query })));
  for (const { empty, query } of cases) {
    const storyRows = empty ? [] : [{ _id: id(1), title: 'QA', createdAt: new Date('2026-12-09T00:00:00Z'), status: 'PUBLISHED', stats: { wordCount: 5000, followCount: 2, ratingCount: 2, ratingAverage: 4 } }, { _id: id(2), title: 'QA old', createdAt: new Date('2026-12-07'), status: 'DRAFT', stats: { wordCount: 2000, ratingCount: 1, ratingAverage: 2 } }];
    const chapters = empty ? [] : [{ _id: id(3), storyId: id(1), chapterNumber: 1, title: 'Chapter', status: 'PUBLISHED', wordCount: 700, createdAt: new Date('2026-12-10') }, { _id: id(4), storyId: id(2), chapterNumber: 1, title: 'Old', status: 'DRAFT', wordCount: 100, createdAt: new Date('2026-12-07') }];
    const count = (filter: { createdAt?: { $gte: Date } }) => Promise.resolve(filter.createdAt?.$gte.toISOString() === '2026-12-06T17:00:00.000Z' ? 2 : 5);
    const comments = { countDocuments: vi.fn(count), find: vi.fn(() => chain(empty ? [] : [{ _id: id(5), userId: { displayName: 'QA reader', avatarUrl: 'qa-avatar' }, storyId: { _id: id(1), title: 'QA', slug: 'qa' }, chapterId: { _id: id(3), chapterNumber: 1, title: 'Chapter' }, content: 'Comment', likeCount: 2, createdAt: new Date('2026-12-10') }])) };
    const ratings = { countDocuments: vi.fn(count) }, follows = { countDocuments: vi.fn(count) };
    const daily = { find: vi.fn(() => chain(empty ? [] : [{ storyId: id(1), date: '2026-12-08', views: 2 }, { storyId: id(1), date: '2026-12-09', views: 7 }, { storyId: id(1), date: '2026-12-10', views: 11 }, { date: '2026-12-10', views: -4 }, { date: '2026-12-10', views: 'invalid' }])) };
    const unlocks = { aggregate: vi.fn().mockResolvedValue(empty ? [] : [{ _id: '2026-12-08', total: 9 }, { _id: '2026-12-10', total: 11 }]) };
    type D = ConstructorParameters<typeof AuthorsService>;
    const service = new AuthorsService({} as D[0], { findOne: () => chain(empty ? null : { followerCount: 3 }) } as unknown as D[1], { find: () => chain(storyRows) } as unknown as D[2], {} as D[3], { find: () => chain(chapters) } as unknown as D[4], {} as D[5], comments as unknown as D[6], { find: () => chain(empty ? [] : [{ _id: id(6), type: 'SYSTEM', isRead: false, storyId: { slug: 'qa' }, chapterId: { chapterNumber: 1 } }]) } as unknown as D[7], follows as unknown as D[8], ratings as unknown as D[9], { findOne: () => chain(empty ? null : { balance: 123 }) } as unknown as D[10], daily as unknown as D[11], unlocks as unknown as D[12]);
    const result = await service.getAuthorOverview(String(id(9)), query);
    if (!empty) {
      expect(result.stats.walletBalance).toBe(123);
      expect(result.stats.totalWords).toBe(7000);
      expect(result.stats.totalFollowers).toBe(5);
      expect(result.stats.totalCoins).toBe('startDate' in query ? 11 : 20);
    }
    actual[JSON.stringify({ empty, query })] = { result, comments: comments.countDocuments.mock.calls, ratings: ratings.countDocuments.mock.calls, follows: follows.countDocuments.mock.calls, daily: daily.find.mock.calls, unlocks: unlocks.aggregate.mock.calls };
  }
  const normalized = JSON.parse(JSON.stringify(actual));
  const fixture = fileURLToPath(new URL('./fixtures/overview-contract.json', import.meta.url));
  if (process.env.QUALITY_CAPTURE_OVERVIEW === '1') { expect(existsSync(fixture), 'Original Studio overview cannot be overwritten').toBe(false); writeFileSync(fixture, JSON.stringify(normalized, null, 2)); }
  expect(normalized).toEqual(JSON.parse(readFileSync(fixture, 'utf8')));
});
