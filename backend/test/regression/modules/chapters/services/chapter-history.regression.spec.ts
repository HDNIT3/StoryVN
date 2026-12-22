import 'reflect-metadata';
import { expect, it, vi } from 'vitest';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { Types } from 'mongoose';
import { ChaptersService } from '../../../../../src/modules/chapters/services/chapters.service.js';

it('preserves history ownership filters, selector resolution, revision metadata, sorting and pagination', async () => {
  const id = (n: number) => new Types.ObjectId(n.toString(16).padStart(24, '0'));
  const queries = [{}, { storyId: String(id(1)) }, { storyId: String(id(9)) }, { storyId: ' qa-story ' }, { storyId: 'missing' }, { chapterId: String(id(2)) }, { chapterId: '2' }, { chapterId: '0' }, { chapterId: 'not-a-number' }, { search: '  MATCH  ' }, { search: 'absent' }, { status: 'REJECTED' }, { page: 2, limit: 1 }, { page: -1, limit: 999 }];
  const actual: Record<string, unknown> = {};
  const cases = ['AUTHOR', 'ADMIN', 'MANAGER'].flatMap(role =>
    [true, false].flatMap(owned =>
      queries.map(query =>
        ({ role, owned, query }))));
  for (const { role, owned, query } of cases) {
    const calls: unknown[] = [];
    const chain = (value: unknown) => ({ select() { return this; }, populate() { return this; }, lean: async () => value });
    const story = { _id: id(1), authorId: id(3), title: 'Story QA', slug: 'qa-story' };
    const chapters = [{ _id: id(2), storyId: story, chapterNumber: 2, title: 'Chapter QA', status: 'PUBLISHED', revisions: [
      { _id: id(4), status: 'APPROVED', snapshot: { title: 'Match old', content: '<p>one two</p>', isFree: true }, createdAt: '2026-12-01T00:00:00Z' },
      { _id: id(5), status: 'REJECTED', snapshot: { title: 'Match newer', content: '<p>three four</p>', coinPrice: 10, isFree: false }, rejectReason: 'QA reason', createdAt: '2026-12-02T00:00:00Z' },
    ] }, { _id: id(6), storyId: id(1), chapterNumber: 3, revisions: [] }];
    const storyModel = {
      find: vi.fn(filter => { calls.push(['owned', filter]); return chain(owned ? [{ _id: id(1) }] : []); }),
      findOne: vi.fn(filter => { calls.push(['story', filter]); return chain(filter.slug === 'missing' ? null : story); }),
    };
    const chapterModel = {
      populate: vi.fn(async (items: unknown[]) => items),
      find: vi.fn(filter => { calls.push(['chapters', filter]); return chain(chapters); }),
      findOne: vi.fn(filter => { calls.push(['chapter', filter]); return chain(filter.chapterNumber === 0 ? null : { _id: id(2) }); }),
    };
    type D = ConstructorParameters<typeof ChaptersService>;
    const service = new ChaptersService(chapterModel as unknown as D[0], storyModel as unknown as D[1], {} as D[2], {} as D[3]);
    const result = await service.getAllChapterUpdatesHistory(id(3), role, query);
    if (role !== 'AUTHOR') expect(storyModel.find).not.toHaveBeenCalled();
    if (role === 'AUTHOR' && query.storyId === String(id(9))) expect(chapterModel.find).not.toHaveBeenCalled();
    actual[JSON.stringify({ role, owned, query })] = { result, calls };
  }
  const fixture = new URL('./fixtures/chapter-history.json', import.meta.url);
  const normalized = JSON.parse(JSON.stringify(actual));
  if (process.env.QUALITY_CAPTURE_CHAPTER_HISTORY === '1') {
    expect(existsSync(fixture), 'The pre-refactor history contract cannot be overwritten').toBe(false);
    writeFileSync(fixture, JSON.stringify(normalized, null, 2));
  }
  expect(normalized).toEqual(JSON.parse(readFileSync(fixture, 'utf8')));
});
