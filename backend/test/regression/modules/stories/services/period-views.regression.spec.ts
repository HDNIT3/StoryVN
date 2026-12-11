import { afterEach, describe, expect, it, vi } from 'vitest';
import { Types } from 'mongoose';
import { StoriesService } from '../../../../../src/modules/stories/services/stories.service.js';
import { AdminStoriesService } from '../../../../../src/modules/stories/services/admin-stories.service.js';

type PeriodReader = { computePeriodViewsMap(ids: Types.ObjectId[]): Promise<Map<string, unknown>> };
function reader(kind: 'author' | 'admin', model?: unknown): PeriodReader {
  const service = kind === 'author'
    ? new StoriesService({} as never, {} as never, {} as never, {} as never, {} as never, {} as never, undefined, model as never)
    : new AdminStoriesService({} as never, {} as never, {} as never, {} as never, undefined, model as never);
  return service as unknown as PeriodReader;
}
afterEach(() => vi.useRealTimers());

describe.each(['author', 'admin'] as const)('%s rolling view statistics', kind => {
  it('keeps inclusive Vietnamese date boundaries, separate stories and positive view counts', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-31T17:00:00Z'));
    const first = new Types.ObjectId(), second = new Types.ObjectId();
    const rows = [
      { storyId: first, date: '2027-01-01', views: 2 },
      { storyId: first, date: '2026-12-26', views: 3 },
      { storyId: first, date: '2026-12-25', views: 5 },
      { storyId: first, date: '2026-12-03', views: 7 },
      { storyId: first, date: '2026-12-02', views: 11 },
      { storyId: first, date: '2026-01-02', views: 13 },
      { storyId: second, date: '2027-01-01', views: 17 },
      { storyId: first, date: '2027-01-01', views: 0 },
      { storyId: first, date: '2027-01-01', views: -1 },
      { storyId: first, date: '2027-01-01', views: Number.NaN },
      { date: '2027-01-01', views: 1000 },
    ];
    const query = { select: vi.fn().mockReturnThis(), lean: vi.fn().mockReturnThis(), exec: vi.fn().mockResolvedValue(rows) };
    const model = { find: vi.fn().mockReturnValue(query) };
    const result = await reader(kind, model).computePeriodViewsMap([first, second]);
    expect([...result]).toEqual([
      [String(first), { viewsToday: 2, viewsWeek: 5, viewsMonth: 17, viewsYear: 41 }],
      [String(second), { viewsToday: 17, viewsWeek: 17, viewsMonth: 17, viewsYear: 17 }],
    ]);
    expect(model.find).toHaveBeenCalledWith({ storyId: { $in: [first, second] }, date: { $gte: '2026-01-02' } });
    expect(query.select).toHaveBeenCalledWith('storyId date views');
  });

  it('does not query storage for empty story lists or an unavailable optional model', async () => {
    const model = { find: vi.fn() };
    expect(await reader(kind, model).computePeriodViewsMap([])).toEqual(new Map());
    expect(model.find).not.toHaveBeenCalled();
    expect(await reader(kind).computePeriodViewsMap([new Types.ObjectId()])).toEqual(new Map());
  });

  it('propagates storage errors rather than presenting fabricated zero counts', async () => {
    const error = new Error('QA statistics storage offline');
    const query = { select: () => query, lean: () => query, exec: vi.fn().mockRejectedValue(error) };
    await expect(reader(kind, { find: () => query }).computePeriodViewsMap([new Types.ObjectId()])).rejects.toBe(error);
  });
});
