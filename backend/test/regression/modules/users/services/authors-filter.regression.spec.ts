import 'reflect-metadata';
import { expect, it, vi } from 'vitest';
import { Types } from 'mongoose';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { AuthorsService } from '../../../../../src/modules/users/services/authors.service.js';
import { AuthorBioFilter, AuthorSortOption, QueryAuthorsDto } from '../../../../../src/modules/users/dto/query-authors.dto.js';

it('preserves public author filters, source scoping, sort pipeline and empty pagination', async () => {
  const id = (n: number) => new Types.ObjectId(String(n).padStart(24, '0'));
  const actual: Record<string, unknown> = {};
  const chain = (value: unknown) => { const q = { lean: vi.fn(), exec: vi.fn().mockResolvedValue(value), select: vi.fn() }; q.lean.mockReturnValue(q); q.select.mockReturnValue(q); return q; };
  for (const sortBy of Object.values(AuthorSortOption)) for (const hasBio of [undefined, AuthorBioFilter.YES, AuthorBioFilter.NO]) for (const genreId of [undefined, String(id(10)), 'qa-genre', 'missing-genre']) {
    const users = { find: vi.fn().mockReturnValue(chain([{ _id: id(9) }])) };
    const profiles = { find: vi.fn((filter: { status?: string }) => chain(filter.status ? [{ _id: id(4), penName: 'QA tác giả' }] : [])), aggregate: vi.fn().mockResolvedValue([]), countDocuments: vi.fn().mockResolvedValue(0) };
    const stories = { distinct: vi.fn(async (_key: string, filter: { progressState?: string; genreIds?: Types.ObjectId }) => filter.genreIds && filter.progressState ? [id(2)] : filter.progressState ? [id(2), id(3)] : [id(1), id(2)]), aggregate: vi.fn().mockResolvedValue([{ _id: id(2), latestStoryUpdate: new Date('2026-01-01') }]) };
    // UPDATED uses find instead of aggregate after the pen-name search query.
    profiles.find.mockImplementationOnce(() => chain([{ _id: id(4), penName: 'QA tác giả' }])).mockImplementation(() => chain([]));
    const genres = { findOne: vi.fn((filter: { slug: string }) => chain(filter.slug === 'missing-genre' ? null : { _id: id(10) })) };
    type Deps = ConstructorParameters<typeof AuthorsService>;
    const service = new AuthorsService(users as unknown as Deps[0], profiles as unknown as Deps[1], stories as unknown as Deps[2], genres as unknown as Deps[3], {} as Deps[4], {} as Deps[5], {} as Deps[6], {} as Deps[7], {} as Deps[8], {} as Deps[9], {} as Deps[10], {} as Deps[11]);
    const query = Object.assign(new QueryAuthorsDto(), { page: -1, limit: 999, sortBy, hasBio, genreId, progressState: 'COMPLETED', search: ' @QA tác giả ' });
    const result = await service.getAuthorsList(query);
    expect(result.items).toEqual([]);
    expect(result.pagination).toMatchObject({ page: 1, limit: 50 });
    if (genreId === 'missing-genre') expect(users.find).not.toHaveBeenCalled();
    actual[JSON.stringify({ sortBy, hasBio, genreId })] = { result, users: users.find.mock.calls, profiles: profiles.find.mock.calls, aggregate: profiles.aggregate.mock.calls, counts: profiles.countDocuments.mock.calls, stories: stories.distinct.mock.calls, genres: genres.findOne.mock.calls };
  }
  const normalized = JSON.parse(JSON.stringify(actual, (_key, value: unknown) => value instanceof RegExp ? { regex: value.source, flags: value.flags } : value));
  const fixture = fileURLToPath(new URL('./fixtures/authors-filters.json', import.meta.url));
  if (process.env.QUALITY_CAPTURE_AUTHOR_FILTERS === '1') {
    expect(existsSync(fixture), 'Original author filters cannot be overwritten').toBe(false);
    writeFileSync(fixture, JSON.stringify(normalized, null, 2));
  }
  expect(normalized).toEqual(JSON.parse(readFileSync(fixture, 'utf8')));
});
