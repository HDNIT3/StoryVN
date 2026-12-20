import 'reflect-metadata';
import { afterEach, expect, it, vi } from 'vitest';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { type Model, Types } from 'mongoose';
import { DiscoveryService } from '../../../../../src/modules/stories/services/discovery.service.js';
import { RankingsQueryDto } from '../../../../../src/modules/stories/dto/discovery.dto.js';
import { type Story } from '../../../../../src/modules/stories/schemas/story.schema.js';
import { type StoryDailyView } from '../../../../../src/modules/stories/schemas/story-daily-view.schema.js';
import { type ChapterUnlock } from '../../../../../src/modules/chapters/schemas/chapter-unlock.schema.js';
import { type Follow } from '../../../../../src/modules/follows/schemas/follow.schema.js';
import { type ReadingHistory } from '../../../../../src/modules/reading-history/schemas/reading-history.schema.js';
import { type StoryRating } from '../../../../../src/modules/story-ratings/schemas/story-rating.schema.js';
import { type Chapter } from '../../../../../src/modules/chapters/schemas/chapter.schema.js';
import { type AuthorProfile } from '../../../../../src/modules/users/schemas/author-profile.schema.js';

afterEach(() => vi.useRealTimers());

it('preserves ranking pipelines and pagination with the moderator-hidden exclusion for every metric and date range', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-10T10:00:00Z'));
  const captured: Record<string, unknown> = {};
  const rows = [1, 2, 3].map(n => ({ _id: new Types.ObjectId(String(n).padStart(24, '0')), title: `QA${n}`, metricValue: n, stats: { viewCount: n } }));
  let current: { source?: string; pipeline?: unknown };
  const model = (source: string) => ({ aggregate: vi.fn((pipeline: unknown) => {
    current = { source, pipeline };
    return { exec: vi.fn().mockResolvedValue(rows) };
  }) });
  const service = new DiscoveryService(model('stories') as unknown as Model<Story>, model('views') as unknown as Model<StoryDailyView>, model('unlocks') as unknown as Model<ChapterUnlock>, model('follows') as unknown as Model<Follow>, {} as Model<ReadingHistory>, model('ratings') as unknown as Model<StoryRating>, {} as Model<Chapter>, {} as Model<AuthorProfile>);
  const periods = [
    { timeFrame: 'all' }, { timeFrame: 'day' }, { timeFrame: 'week' }, { timeFrame: 'month' }, { timeFrame: 'year' },
    { dateMode: 'day', date: '2024-02-29' }, { dateMode: 'day', date: '2025-02-29' }, { dateMode: 'day', date: 'bad-date' },
    { dateMode: 'month', month: '2024-02' }, { dateMode: 'month', month: '2024-13' }, { dateMode: 'month', month: '0099-02' },
    { dateMode: 'year', year: '2026' }, { dateMode: 'year', year: '2027' }, { dateMode: 'year', year: '1999' },
  ];
  for (const metric of ['views', 'follows', 'rating', 'purchases', 'revenue'] as const) for (const period of periods) {
    const query = Object.assign(new RankingsQueryDto(), { timeFrame: 'week', metric, page: 2, limit: 2 }, period);
    const result = await service.rankings(query);
    expect(result.items.map(row => row.rank)).toEqual([3, 4]);
    expect(result.hasNextPage).toBe(true);
    expect(result.items.map(row => String(row._id))).toEqual(rows.slice(0, 2).map(row => String(row._id)));
    captured[JSON.stringify({ metric, ...period })] = { ...current!, result };
  }
  const fixture = fileURLToPath(new URL('./fixtures/ranking-pipelines.json', import.meta.url));
  const actual = JSON.parse(JSON.stringify(captured));
  if (process.env.QUALITY_CAPTURE_RANKINGS === '1') {
    expect(existsSync(fixture), 'The ranking baseline cannot be overwritten').toBe(false);
    writeFileSync(fixture, JSON.stringify(actual, null, 2));
  }
  const expected = JSON.parse(readFileSync(fixture, 'utf8')) as Record<string, {
    pipeline: { $match?: Record<string, unknown> }[];
  }>;
  // Keep the historical baseline intact. The sole intended pipeline change is
  // excluding moderator-hidden stories from each public story match.
  let publicMatches = 0;
  for (const snapshot of Object.values(expected)) {
    for (const stage of snapshot.pipeline) {
      if (stage.$match?.status === 'PUBLISHED' && stage.$match.visibility === 'PUBLIC') {
        stage.$match.hiddenByModerator = { $ne: true };
        publicMatches++;
      }
    }
  }
  expect(publicMatches).toBe(70);
  expect(actual).toEqual(expected);
});
