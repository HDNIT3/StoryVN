import type { PeriodViews } from './story-period-views.js';

export function storyListStats<T extends { viewCount?: number | null }>(
  stats: T | null | undefined,
  period: PeriodViews | undefined,
) {
  const views = period || {
    viewsToday: 0,
    viewsWeek: 0,
    viewsMonth: 0,
    viewsYear: 0,
  };
  return {
    ...(stats || {}),
    viewCount: stats?.viewCount ?? 0,
    viewsToday: views.viewsToday,
    viewsWeek: views.viewsWeek,
    viewsMonth: views.viewsMonth,
    viewsYear: views.viewsYear,
  };
}
