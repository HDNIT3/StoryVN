import 'reflect-metadata';
import { expect, it, vi } from 'vitest';
import { Types } from 'mongoose';
import { FollowsService } from '../../../../../src/modules/follows/services/follows.service.js';

it.each([
  { counts: [], stories: 0, chapters: 0 },
  { counts: [0, 0], stories: 0, chapters: 0 },
  { counts: [1, 3, 0, 25], stories: 3, chapters: 29 },
  { counts: [-1, 0, 2], stories: 1, chapters: 2 },
])('preserves summary aggregation and ignores nonpositive counts: $counts', async ({ counts, stories, chapters }) => {
  const storyId = new Types.ObjectId();
  const chain = (rows: unknown[]) => {
    const query = { select: vi.fn(), lean: vi.fn(), exec: vi.fn().mockResolvedValue(rows) };
    query.select.mockReturnValue(query);
    query.lean.mockReturnValue(query);
    return query;
  };
  type Models = ConstructorParameters<typeof FollowsService>;
  const service = new FollowsService(
    { find: vi.fn().mockReturnValue(chain([{ targetId: storyId }])) } as unknown as Models[0],
    { find: vi.fn().mockReturnValue(chain([{ _id: storyId }])) } as unknown as Models[1],
    {} as Models[2], {} as Models[3], {} as Models[4], {} as Models[5],
  );
  const snapshots = new Map(counts.map((unreadChapterCount, index) => [String(index), { unreadChapterCount }]));
  Object.defineProperty(service, 'computeStoryUpdateSnapshots', { value: vi.fn().mockResolvedValue(snapshots) });
  await expect(service.getFollowedUpdatesSummary(String(new Types.ObjectId()))).resolves.toEqual({ unreadStoriesCount: stories, unreadChaptersCount: chapters });
  expect([...snapshots.values()].map(value => value.unreadChapterCount)).toEqual(counts);
});
