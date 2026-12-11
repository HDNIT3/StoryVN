import 'reflect-metadata';
import { expect, it, vi } from 'vitest';
import { Types } from 'mongoose';
import { StoriesService } from '../../../../../src/modules/stories/services/stories.service.js';
import { AdminStoriesService } from '../../../../../src/modules/stories/services/admin-stories.service.js';
import { QueryMyStoriesDto } from '../../../../../src/modules/stories/dto/query-my-stories.dto.js';
import { AdminQueryStoriesDto } from '../../../../../src/modules/stories/dto/admin-query-stories.dto.js';

it.each(['author', 'admin'] as const)('%s list retains all stats and defaults for normal and period sorting', async kind => {
  const ids = [1, 2, 3].map(n => new Types.ObjectId(String(n).padStart(24, '0')));
  const period = { viewsToday: 4, viewsWeek: 5, viewsMonth: 6, viewsYear: 7 };
  for (const sortBy of ['createdAt', 'viewsToday']) {
    const rawItems = ids.map((_id, index) => ({ _id, title: `QA${index}`, stats: index === 0 ? { viewCount: 123, ratingCount: 9, customLegacyMetric: 88, viewsToday: 999 } : index === 1 ? { viewCount: 0 } : null, revisions: [] }));
    const q = { select: vi.fn(), populate: vi.fn(), sort: vi.fn(), skip: vi.fn(), limit: vi.fn(), lean: vi.fn(), exec: vi.fn().mockResolvedValue(rawItems) };
    for (const method of ['select', 'populate', 'sort', 'skip', 'limit', 'lean'] as const) q[method].mockReturnValue(q);
    const model = { find: vi.fn().mockReturnValue(q), countDocuments: vi.fn().mockResolvedValue(3) };
    type AuthorDeps = ConstructorParameters<typeof StoriesService>;
    type AdminDeps = ConstructorParameters<typeof AdminStoriesService>;
    const service = kind === 'author'
      ? new StoriesService(model as unknown as AuthorDeps[0], {} as AuthorDeps[1], {} as AuthorDeps[2], {} as AuthorDeps[3], {} as AuthorDeps[4], {} as AuthorDeps[5])
      : new AdminStoriesService(model as unknown as AdminDeps[0], {} as AdminDeps[1], {} as AdminDeps[2], {} as AdminDeps[3]);
    Object.defineProperty(service, 'computePeriodViewsMap', { value: vi.fn().mockResolvedValue(new Map([[String(ids[0]), period]])) });
    const query = Object.assign(kind === 'author' ? new QueryMyStoriesDto() : new AdminQueryStoriesDto(), { sortBy, sortOrder: 'desc', page: 1, limit: 10 });
    const result = service instanceof StoriesService ? await service.getMyStories(new Types.ObjectId(), query) : await service.findAll(query);
    expect(result.items).toHaveLength(3);
    expect(result.items.find(row => String(row._id) === String(ids[0])).stats).toEqual({ viewCount: 123, ratingCount: 9, customLegacyMetric: 88, ...period });
    for (const id of ids.slice(1)) expect(result.items.find(row => String(row._id) === String(id)).stats).toEqual({ viewCount: 0, viewsToday: 0, viewsWeek: 0, viewsMonth: 0, viewsYear: 0 });
    for (const row of result.items) {
      expect(row).not.toHaveProperty('revisions');
      expect(row.pendingRevision).toBeNull();
      if (kind === 'admin') expect(row.isPendingReview).toBe(false);
      else expect(row).not.toHaveProperty('isPendingReview');
    }
  }
});
