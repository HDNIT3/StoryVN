import 'reflect-metadata';
import { afterEach, expect, it, vi } from 'vitest';
import { Types } from 'mongoose';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { AuthorAnalyticsService } from '../../../../../src/modules/users/services/author-analytics.service.js';

afterEach(() => vi.useRealTimers());
it('preserves full analytics output for period boundaries, missing dates, ratings and orphan unlocks', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-10T10:00:00Z'));
  const oid = (n: number) => new Types.ObjectId(String(n).padStart(24, '0'));
  const storyId = oid(1), chapterId = oid(2), orphan = oid(3);
  const actual: Record<string, unknown> = {};
  const chain = (rows: unknown[]) => { const q = { select: vi.fn(), lean: vi.fn(), exec: vi.fn().mockResolvedValue(rows) }; q.select.mockReturnValue(q); q.lean.mockReturnValue(q); return q; };
  const cases = [false, true].flatMap(empty =>
    [{}, { startDate: '2026-12-09', endDate: '2026-12-10' }, { startDate: '2026-12-10', endDate: '2026-12-10' }].map(query =>
      ({ empty, query })));
  for (const { empty, query } of cases) {
    const stories = [{ _id: storyId, title: 'QA', slug: 'qa', status: 'PUBLISHED', stats: { viewCount: 321 }, createdAt: new Date('2026-12-08T17:00:00Z') }, { _id: orphan, title: 'No dates', slug: 'qa-no-date', status: 'DRAFT' }];
    const chapters = [{ _id: chapterId, storyId, chapterNumber: 2, title: 'QA chapter', status: 'PUBLISHED', isFree: false, wordCount: 1234, viewCount: 35, createdAt: new Date('2026-12-09T17:00:00Z') }, { _id: oid(4), storyId: orphan, chapterNumber: 1, title: 'Undated', status: 'DRAFT', isFree: true }];
    const aggregate = (rows: unknown[]) => ({ aggregate: vi.fn().mockResolvedValue(empty ? [] : rows) });
    type Dependencies = ConstructorParameters<typeof AuthorAnalyticsService>;
    const service = new AuthorAnalyticsService(
      { find: vi.fn().mockReturnValue(chain(empty ? [] : stories)) } as unknown as Dependencies[0],
      { find: vi.fn().mockReturnValue(chain(empty ? [] : chapters)) } as unknown as Dependencies[1],
      aggregate([{ _id: { storyId, date: '2026-12-08' }, count: 7 }, { _id: { storyId, date: '2026-12-09' }, count: 12 }, { _id: { storyId, date: '2026-12-10' }, count: 5 }]) as unknown as Dependencies[2],
      aggregate([0, 1, 2.5, 5, 6, '4', 'bad'].map((rating, i) => ({ _id: { storyId: i === 1 ? orphan : storyId, date: i % 2 ? '2026-12-10' : '2026-12-08', rating }, count: 2 }))) as unknown as Dependencies[3],
      aggregate([{ _id: { storyId, date: '2026-12-10' }, count: 3 }]) as unknown as Dependencies[4],
      aggregate([{ _id: { storyId, date: '2026-12-08' }, count: 1 }, { _id: { storyId, date: '2026-12-10' }, count: 2 }]) as unknown as Dependencies[5],
      aggregate([{ _id: { chapterId, date: '2026-12-08' }, count: 1, coins: 7 }, { _id: { chapterId, date: '2026-12-10' }, count: 2, coins: 15 }, { _id: { chapterId: orphan, date: '2026-12-10' }, count: 99, coins: 999 }]) as unknown as Dependencies[6],
    );
    const result = await service.getAnalytics(String(oid(9)), query);
    if (!empty) {
      expect(result.snapshot.words).toBe(1234);
      expect(result.snapshot.ratings).toBe(6);
      expect(result.snapshot.ratingAverage).toBe(3.33);
      expect(result.period.coins).toBe('startDate' in query ? 15 : 22);
    }
    actual[JSON.stringify({ empty, query })] = result;
  }
  const fixture = fileURLToPath(new URL('./fixtures/analytics-contract.json', import.meta.url));
  const normalized = JSON.parse(JSON.stringify(actual));
  if (process.env.QUALITY_CAPTURE_ANALYTICS === '1') {
    expect(existsSync(fixture), 'The original analytics contract cannot be overwritten').toBe(false);
    writeFileSync(fixture, JSON.stringify(normalized, null, 2));
  }
  expect(normalized).toEqual(JSON.parse(readFileSync(fixture, 'utf8')));
});
