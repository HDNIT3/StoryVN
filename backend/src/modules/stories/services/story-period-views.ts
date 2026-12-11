import type { Model, Types } from 'mongoose';
import { getStandardPeriodStartKeys } from '../../../common/utils/date-key.util.js';
import type { StoryDailyViewDocument } from '../schemas/story-daily-view.schema.js';

export interface PeriodViews {
  viewsToday: number;
  viewsWeek: number;
  viewsMonth: number;
  viewsYear: number;
}

function addViews(
  entry: PeriodViews,
  date: string,
  views: number,
  keys: ReturnType<typeof getStandardPeriodStartKeys>,
): void {
  if (date === keys.todayKey) entry.viewsToday += views;
  if (date >= keys.weekStartKey) entry.viewsWeek += views;
  if (date >= keys.monthStartKey) entry.viewsMonth += views;
  if (date >= keys.yearStartKey) entry.viewsYear += views;
}

/** The same rolling calendar periods are used by author and moderation views. */
export async function computeStoryPeriodViews(
  model: Model<StoryDailyViewDocument> | undefined,
  storyIds: Types.ObjectId[],
): Promise<Map<string, PeriodViews>> {
  const result = new Map<string, PeriodViews>();
  if (!model || storyIds.length === 0) return result;
  const keys = getStandardPeriodStartKeys();
  const docs = await model.find({
    storyId: { $in: storyIds }, date: { $gte: keys.yearStartKey },
  }).select('storyId date views').lean().exec();

  for (const doc of docs) {
    const id = doc.storyId?.toString();
    if (!id) continue;
    const views = Number(doc.views) || 0;
    if (views <= 0) continue;
    let entry = result.get(id);
    if (!entry) {
      entry = { viewsToday: 0, viewsWeek: 0, viewsMonth: 0, viewsYear: 0 };
      result.set(id, entry);
    }
    addViews(entry, doc.date, views, keys);
  }
  return result;
}
