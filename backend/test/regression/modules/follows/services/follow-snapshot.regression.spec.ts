import 'reflect-metadata';
import { afterEach, expect, it, vi } from 'vitest';
import { Types } from 'mongoose';
import { FollowsService } from '../../../../../src/modules/follows/services/follows.service.js';

const storyId = new Types.ObjectId('650000000000000000000001');
const userId = new Types.ObjectId('650000000000000000000002');
const date = (day: number) => new Date(`2026-12-${String(day).padStart(2, '0')}T00:00:00Z`);
const chapter = (number: number) => ({ _id: new Types.ObjectId(number.toString(16).padStart(24, '0')), storyId, chapterNumber: number, title: `Chapter ${number}`, wordCount: 100, releasedAt: date(number) });

function setup(chapters = [chapter(4), chapter(3), chapter(2), chapter(1)], cutoff = 4) {
  const query = { select: vi.fn(), sort: vi.fn(), lean: vi.fn(), exec: vi.fn().mockResolvedValue(chapters) };
  for (const method of ['select', 'sort', 'lean'] as const) query[method].mockReturnValue(query);
  const chapterModel = { aggregate: vi.fn().mockResolvedValue([{ _id: storyId, minUnreleasedNumber: cutoff }]), find: vi.fn().mockReturnValue(query) };
  const history = { aggregate: vi.fn().mockResolvedValue([{ _id: { chapterId: chapter(2)._id } }, { _id: { chapterId: chapter(2)._id } }, {}]) };
  type Models = ConstructorParameters<typeof FollowsService>;
  const service = new FollowsService({} as Models[0], {} as Models[1], {} as Models[2], {} as Models[3], chapterModel as unknown as Models[4], history as unknown as Models[5]);
  type Follow = { targetId: Types.ObjectId; createdAt?: Date; updatesSeenAt?: Date | null; _id?: Types.ObjectId };
  const snapshots = (rows: Follow[]) => (service as unknown as { computeStoryUpdateSnapshots(user: Types.ObjectId, follows: Follow[]): Promise<Map<string, unknown>> }).computeStoryUpdateSnapshots(userId, rows);
  return { snapshots, chapterModel, history, query };
}

afterEach(() => vi.useRealTimers());

it('preserves the published prefix, read progress, strict seen cutoff and oldest unread target', async () => {
  vi.useFakeTimers(); vi.setSystemTime(date(10));
  const f = setup();
  const result = await f.snapshots([{ targetId: storyId, createdAt: date(1) }]);
  const expectedBrief = (number: number, isRead: boolean, isUnread: boolean) => ({ _id: String(chapter(number)._id), chapterNumber: number, title: `Chapter ${number}`, wordCount: 100, releasedAt: date(number), isRead, isUnread });
  expect(result.get(String(storyId))).toEqual({ latestChapter: expectedBrief(3, false, true), recentNewChapters: [expectedBrief(3, false, true)], unreadChapterCount: 1, hasUnread: true, lastReadChapterNumber: 2, targetChapterNumber: 3, followedAt: date(1), updatesSeenAt: null });
  expect(f.chapterModel.find.mock.calls[0][0]).toMatchObject({ status: 'PUBLISHED' });
  expect(JSON.stringify(f.chapterModel.find.mock.calls[0][0])).not.toContain('scheduledAt');
});

it('keeps no-chapter snapshots and avoids querying for an empty follow list', async () => {
  const f = setup([]);
  expect(await f.snapshots([])).toEqual(new Map());
  expect(f.chapterModel.find).not.toHaveBeenCalled();
  const result = await f.snapshots([{ targetId: storyId }]);
  expect(result.get(String(storyId))).toEqual({ latestChapter: null, recentNewChapters: [], unreadChapterCount: 0, hasUnread: false, lastReadChapterNumber: null, targetChapterNumber: null, followedAt: new Date(0), updatesSeenAt: null });
});

it('preserves seen-time equality, recent fallback and legacy word-count fallback', async () => {
  const f = setup([{ ...chapter(3), wordCount: undefined as unknown as number }, chapter(2), chapter(1)]);
  const result = await f.snapshots([{ targetId: storyId, createdAt: date(1), updatesSeenAt: date(3) }]);
  expect(result.get(String(storyId))).toMatchObject({ latestChapter: { chapterNumber: 3, wordCount: 0 }, recentNewChapters: [{ chapterNumber: 3 }, { chapterNumber: 2 }, { chapterNumber: 1 }], unreadChapterCount: 0, hasUnread: false, lastReadChapterNumber: 2, targetChapterNumber: 3, updatesSeenAt: date(3) });
});

it('propagates storage failures without returning a successful empty snapshot', async () => {
  const f = setup(); const failure = new Error('isolated storage failure');
  f.chapterModel.aggregate.mockRejectedValueOnce(failure);
  await expect(f.snapshots([{ targetId: storyId }])).rejects.toBe(failure);
});
