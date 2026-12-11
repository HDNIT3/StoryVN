import 'reflect-metadata';
import { expect, it } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { QueryGenreDto } from '../../../../src/modules/genres/dto/query-genre.dto.js';
import { QueryTagDto } from '../../../../src/modules/tags/dto/query-tag.dto.js';

it('preserves taxonomy query transformation, validation messages and Swagger property metadata', async () => {
  const actual: Record<string, unknown> = {};
  const inputs = [{}, ...[true, false, 'true', 'false', 'TRUE', '', '1', 1, 0, null].flatMap(value => [{ isActive: value }, { all: value }]), { search: ' QA ', page: '2', limit: '25', sortBy: 'name', sortOrder: 'asc' }, { search: 123, page: 0, limit: -1, sortBy: 'wrong', sortOrder: 'ASC' }, { search: null, sortBy: null, sortOrder: null }, ...['createdAt', 'updatedAt', 'slug'].map(sortBy => ({ sortBy }))];
  for (const Dto of [QueryGenreDto, QueryTagDto]) {
    const metadata = Object.fromEntries(['search', 'isActive', 'all', 'sortBy', 'sortOrder', 'page', 'limit'].map(property => [property, Reflect.getMetadata('swagger/apiModelProperties', Dto.prototype, property)]));
    const cases = [];
    for (const input of inputs) {
      const instance = plainToInstance(Dto, input);
      const errors = await validate(instance, { whitelist: true, forbidNonWhitelisted: true });
      cases.push({ input, value: Object.fromEntries(Object.entries(instance)), skip: instance.skip, errors: errors.map(({ property, constraints, value }) => ({ property, constraints, value })).sort((a, b) => a.property.localeCompare(b.property)) });
    }
    actual[Dto.name] = { metadata, cases };
  }
  // Swagger's `type` values are constructors: serialize their names for comparison.
  const normalized = JSON.parse(JSON.stringify(actual, (_key, value: unknown) => typeof value === 'function' ? value.name : value));
  const fixture = fileURLToPath(new URL('./fixtures/taxonomy-query.json', import.meta.url));
  if (process.env.QUALITY_CAPTURE_TAXONOMY_QUERY === '1') {
    expect(existsSync(fixture), 'The original query contract cannot be overwritten').toBe(false);
    writeFileSync(fixture, JSON.stringify(normalized, null, 2));
  }
  expect(normalized).toEqual(JSON.parse(readFileSync(fixture, 'utf8')));
});
