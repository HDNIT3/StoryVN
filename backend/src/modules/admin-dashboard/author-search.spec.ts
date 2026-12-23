import { describe, expect, it } from 'vitest';
import { authorCandidates, authorPage } from './author-search.js';

const row = {
  _id: 'a',
  name: 'Đỗ An - Hạ Vũ',
  penName: 'Hạ Vũ',
  stories: 2,
  chapters: 4,
  views: 9,
};

describe('dashboard author search', () => {
  it.each(['do an', ' HẠ  vu ', 'HA VU'])(
    'finds display name or pen name: %s',
    (q) => {
      expect(authorCandidates([row], { q })).toEqual([row]);
    },
  );
  it('validates ranges even with no results', () => {
    expect(() =>
      authorCandidates([], { minStories: 1, maxStories: 0 }),
    ).toThrow();
  });
  it('combines all bounds inclusively and respects zero', () => {
    const options = [row, { ...row, _id: 'b', views: 0 }];
    expect(
      authorPage(options, {
        minStories: 2,
        maxStories: 2,
        minChapters: 4,
        maxChapters: 4,
        minViews: 9,
        maxViews: 9,
      }).items,
    ).toEqual([row]);
    expect(authorPage(options, { maxViews: 0 }).items).toEqual([options[1]]);
    expect(authorPage(options, { minChapters: 5 }).total).toBe(0);
    expect(authorPage(options, { maxStories: 1 }).total).toBe(0);
  });
  it('paginates after sorting with a stable tie breaker', () => {
    const rows = Array.from({ length: 9 }, (_, i) => ({
      ...row,
      _id: String(9 - i),
      chapters: i,
    }));
    expect(authorPage(rows, { page: 2 })).toEqual({
      items: [rows[0]],
      total: 9,
      page: 2,
      totalPages: 2,
    });
    expect(
      authorPage(rows, { sort: 'chapters', direction: 'asc' }).items[0],
    ).toBe(rows[0]);
    expect(authorPage(rows, { page: 3 }).items).toEqual([]);
  });
});
