import { ChapterStatus } from '../chapters/schemas/chapter.schema.js';
import type { Story, StoryStatus } from '../stories/schemas/story.schema.js';
import type { resolveDateRange } from '../../common/utils/date-range.util.js';

type DateRange = ReturnType<typeof resolveDateRange>;
type ContentStory = Pick<Story, '_id' | 'title' | 'slug' | 'authorId' | 'genreIds' | 'status' | 'createdAt'>;
export interface ContentStoryRow {
  _id: string; title: string; slug: string; authorId: string; authorName: string;
  status: StoryStatus; newStory: boolean; chapters: number; publishedChapters: number; pendingChapters: number; views: number;
}
interface ContentRowContext {
  allTime: boolean; range: DateRange; counts: { stories: number };
  storyStatuses: Record<string, number>; categories: Map<string, number>;
  day: (date: string) => { stories: number }; authorNames: Map<string, string>;
}
interface OverviewTimelineContext {
  allTime: boolean; range: DateRange; firstActivity: any[][];
  revenueByDayMap: Map<string, { revenue: number; coins: number; txCount: number }>;
  userByDayMap: Map<string, number>; viewsByDayMap: Map<string, number>;
}

export function contentStoryRow(story: ContentStory, { allTime, range, counts, storyStatuses, categories, day, authorNames }: ContentRowContext): [string, ContentStoryRow] {
  const createdAt = story.createdAt;
  const inPeriod = allTime || (!!createdAt && createdAt >= range.start && createdAt < range.endExclusive);
  if (inPeriod) {
    counts.stories++;
    storyStatuses[story.status] = (storyStatuses[story.status] || 0) + 1;
    for (const genreId of story.genreIds || []) {
      const id = genreId.toString();
      categories.set(id, (categories.get(id) || 0) + 1);
    }
    if (createdAt) day(new Date(createdAt.getTime() + 7 * 3600000).toISOString().slice(0, 10)).stories++;
  }
  return [story._id.toString(), {
    _id: story._id.toString(), title: story.title, slug: story.slug,
    authorId: story.authorId?.toString() || '', authorName: authorNames.get(story.authorId?.toString()) || 'Tác giả',
    status: story.status, newStory: inPeriod, chapters: 0, publishedChapters: 0, pendingChapters: 0, views: 0,
  }];

}

export function buildOverviewTimeline({ allTime, range, firstActivity, revenueByDayMap, userByDayMap, viewsByDayMap }: OverviewTimelineContext) {
  const todayKey = range.endDate;
  const recordedDates = [
    ...firstActivity.flatMap((rows) => rows[0]?.first ? [new Date(new Date(rows[0].first).getTime() + 7 * 3600000).toISOString().slice(0, 10)] : []),
    ...revenueByDayMap.keys(),
    ...userByDayMap.keys(),
    ...viewsByDayMap.keys(),
  ].filter((key) => typeof key === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(key) && key <= todayKey).sort((a, b) => a.localeCompare(b));
  const timelineStart = allTime ? (recordedDates[0] || todayKey) : range.startDate;
  const timelineEnd = allTime ? todayKey : range.endDate;
  const timelineKeys: string[] = [];
  for (let cursor = new Date(`${timelineStart}T00:00:00Z`), end = new Date(`${timelineEnd}T00:00:00Z`); cursor <= end; cursor = new Date(cursor.getTime() + 24 * 60 * 60 * 1000)) {
    timelineKeys.push(cursor.toISOString().slice(0, 10));
  }

  // Tạo danh sách liên tục các ngày
  const chartTimeline: Array<{
    date: string;
    label: string;
    revenue: number;
    coins: number;
    transactions: number;
    newUsers: number;
    views: number;
  }> = [];

  for (const dateStr of timelineKeys) {
    const [, mm, dd] = dateStr.split('-');
    const label = allTime ? dateStr : `${dd}/${mm}`;

    const revData = revenueByDayMap.get(dateStr) || { revenue: 0, coins: 0, txCount: 0 };
    const newUsers = userByDayMap.get(dateStr) || 0;
    const views = viewsByDayMap.get(dateStr) || 0;

    chartTimeline.push({
      date: dateStr,
      label,
      revenue: revData.revenue,
      coins: revData.coins,
      transactions: revData.txCount,
      newUsers,
      views,
    });
  }

  return chartTimeline;
}

export function accumulateContentActivity({ rows, chapterGroups, viewGroups, counts, chapterStatuses, day }: {
  rows: Map<string, ContentStoryRow>; chapterGroups: any[]; viewGroups: any[];
  counts: { chapters: number; views: number }; chapterStatuses: Record<string, number>;
  day: (date: string) => { chapters: number; views: number };
}): number {
  let pendingChapterCount = 0;
  for (const group of chapterGroups) {
    const row = rows.get(group._id.storyId.toString());
    if (!row) continue;
    row.chapters += group.count;
    if (group._id.status === ChapterStatus.PUBLISHED) row.publishedChapters += group.count;
    if (group._id.pendingReview) {
      row.pendingChapters += group.count;
      pendingChapterCount += group.count;
    }
    counts.chapters += group.count;
    chapterStatuses[group._id.status] = (chapterStatuses[group._id.status] || 0) + group.count;
    day(group._id.date).chapters += group.count;
  }
  for (const group of viewGroups) {
    const row = rows.get(group._id.storyId.toString());
    if (!row) continue;
    row.views += group.views;
    counts.views += group.views;
    day(group._id.date).views += group.views;
  }
  return pendingChapterCount;
}

export function dashboardGrowth(current: number, previous: number): number {
  if (previous > 0) return Math.round(((current - previous) / previous) * 100);
  return current > 0 ? 100 : 0;
}

export function summarizeTransactionStatuses(txStatusCounts: any[]): Record<string, number> {
  const txStatusMap: Record<string, number> = {
    SUCCESS: 0,
    PENDING: 0,
    FAILED: 0,
  };
  for (const item of txStatusCounts) {
    if (item._id && txStatusMap.hasOwnProperty(item._id)) {
      txStatusMap[item._id] = item.count;
    }
  }

  return txStatusMap;
}

export function summarizeRatingDistribution(ratingStarsAgg: any[]) {
  const ratingDistribution: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let sumScore = 0;
  let validRatingsCount = 0;
  for (const item of ratingStarsAgg) {
    if (item._id >= 1 && item._id <= 5) {
      ratingDistribution[item._id] = item.count;
      sumScore += item._id * item.count;
      validRatingsCount += item.count;
    }
  }
  const averageRatingScore = validRatingsCount > 0 ? Number((sumScore / validRatingsCount).toFixed(1)) : 5.0;

  return { ratingDistribution, averageRatingScore };
}
