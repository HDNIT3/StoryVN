import { BadRequestException } from '@nestjs/common';
import type { Types } from 'mongoose';
import { normalizeSearch } from '../search/utils/search.util.js';
import type { AuthorSearchQueryDto } from './author-search-query.dto.js';

export interface AuthorOption {
  _id: string;
  name: string;
  penName: string | null;
}

export interface AuthorMetrics extends AuthorOption {
  stories: number;
  chapters: number;
  views: number;
}

export function authorCandidates(
  options: AuthorOption[],
  query: AuthorSearchQueryDto,
) {
  for (const [min, max] of [
    [query.minStories, query.maxStories],
    [query.minChapters, query.maxChapters],
    [query.minViews, query.maxViews],
  ]) {
    if (min !== undefined && max !== undefined && min > max) {
      throw new BadRequestException(
        'Giá trị từ không được vượt quá giá trị đến.',
      );
    }
  }
  const keyword = normalizeSearch(query.q ?? '');
  return options.filter((option) =>
    normalizeSearch(option.name).includes(keyword),
  );
}

export function addActivity(
  owners: Map<string, AuthorMetrics>,
  field: 'chapters' | 'views',
  totals: { _id: Types.ObjectId; count: number }[],
) {
  for (const total of totals) {
    const owner = owners.get(total._id.toString());
    if (owner) owner[field] += total.count;
  }
}

function between(value: number, min = 0, max = Infinity) {
  return value >= min && value <= max;
}

export function authorPage(
  authors: AuthorMetrics[],
  query: AuthorSearchQueryDto,
) {
  const { page = 1, sort = 'views', direction = 'desc' } = query;
  const limit = 8;
  const filtered = authors.filter(
    (row) =>
      between(row.stories, query.minStories, query.maxStories) &&
      between(row.chapters, query.minChapters, query.maxChapters) &&
      between(row.views, query.minViews, query.maxViews),
  );
  filtered.sort(
    (a, b) =>
      (a[sort] - b[sort]) * (direction === 'asc' ? 1 : -1) ||
      a.name.localeCompare(b.name, 'vi') ||
      a._id.localeCompare(b._id),
  );
  return {
    items: filtered.slice((page - 1) * limit, page * limit),
    page,
    total: filtered.length,
    totalPages: Math.ceil(filtered.length / limit),
  };
}
