import { describe, expect, it, vi } from 'vitest';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';
import { AuthorsService } from './authors.service.js';

function query<T>(value: T) {
  const result = Object.assign(Promise.resolve(value), {
    select: vi.fn(), lean: vi.fn(), exec: vi.fn().mockResolvedValue(value),
    sort: vi.fn(), skip: vi.fn(), limit: vi.fn(), populate: vi.fn(),
  });
  for (const key of ['select', 'lean', 'sort', 'skip', 'limit', 'populate'] as const)
    result[key].mockReturnValue(result);
  return result;
}

function fixture(hasStories = true) {
  const authorId = new Types.ObjectId();
  const storyId = new Types.ObjectId();
  const chapterId = new Types.ObjectId();
  const readerId = new Types.ObjectId();
  const users = { find: vi.fn((_filter: unknown) => query([{ _id: readerId }])) };
  const stories = { find: vi.fn(() => query(hasStories ? [{ _id: storyId, title: 'Tác phẩm', slug: 'tac-pham' }] : [])) };
  const chapters = { find: vi.fn(() => query([{ _id: chapterId, storyId, chapterNumber: 1, title: 'Chương một' }])) };
  const unlocks = {
    aggregate: vi.fn().mockResolvedValue([{ _id: chapterId, unlockCount: 1, totalCoins: 12 }]),
    countDocuments: vi.fn().mockResolvedValue(1),
    find: vi.fn(() => query([{ _id: new Types.ObjectId(), chapterId, coinPrice: 12, unlockedAt: new Date('2026-01-01'), userId: { _id: readerId, displayName: 'Độc giả' } }])),
  };
  const service: AuthorsService = Reflect.construct(AuthorsService, [users, {}, stories, {}, chapters, {}, {}, {}, {}, {}, {}, {}, unlocks]);
  return { service, authorId: authorId.toHexString(), storyId, chapterId, readerId, users, stories, chapters, unlocks };
}

describe('author revenue search and story scope', () => {
  it.each(['[', '.*', 'A.B', '(a|b)', '\\', '^Độc giả$'])('treats search %s as literal text and keeps the chapter ownership scope', async (search) => {
    const f = fixture();
    await f.service.getAuthorRevenueHistory(f.authorId, { search });
    const filter = f.users.find.mock.calls[0]?.[0] as unknown as { $or: { displayName: { $regex: string } }[] };
    const regex = new RegExp(filter.$or[0].displayName.$regex, 'i');
    expect(regex.test(search)).toBe(true);
    if (search === '.*') expect(regex.test('unrelated reader')).toBe(false);
    if (search === 'A.B') expect(regex.test('AxB')).toBe(false);
    expect(f.unlocks.countDocuments).toHaveBeenCalledWith({
      chapterId: { $in: [f.chapterId] },
      $or: [{ chapterId: { $in: [] } }, { userId: { $in: [f.readerId] } }],
    });
  });

  it('rejects oversized search before database queries', async () => {
    const f = fixture();
    await expect(f.service.getAuthorRevenueHistory(f.authorId, { search: 'a'.repeat(201) })).rejects.toBeInstanceOf(BadRequestException);
    expect(f.stories.find).not.toHaveBeenCalled();
  });

  it.each(['bad-id', '', '123'])('rejects malformed story ID %s instead of dropping the filter', async (storyId) => {
    const f = fixture();
    await expect(f.service.getAuthorRevenueHistory(f.authorId, { storyId })).rejects.toBeInstanceOf(BadRequestException);
    expect(f.stories.find).not.toHaveBeenCalled();
  });

  it.each([true, false])('rejects unowned or missing story even when author has stories: %s', async (hasStories) => {
    const f = fixture(hasStories);
    await expect(f.service.getAuthorRevenueHistory(f.authorId, { storyId: new Types.ObjectId().toHexString() })).rejects.toBeInstanceOf(NotFoundException);
    expect(f.chapters.find).not.toHaveBeenCalled();
    expect(f.unlocks.aggregate).not.toHaveBeenCalled();
  });

  it('preserves revenue and scoping for valid owned IDs, including uppercase IDs', async () => {
    const f = fixture();
    const result = await f.service.getAuthorRevenueHistory(f.authorId, { storyId: f.storyId.toHexString().toUpperCase() });
    expect(f.stories.find).toHaveBeenCalledWith({ authorId: new Types.ObjectId(f.authorId) });
    expect(f.chapters.find).toHaveBeenCalledWith({ storyId: { $in: [f.storyId] } });
    expect(result.summary.totalCoinsEarned).toBe(12);
    expect(result.items[0].coinPrice).toBe(12);
  });

  it('preserves the unfiltered revenue request', async () => {
    const f = fixture();
    const result = await f.service.getAuthorRevenueHistory(f.authorId);
    expect(result.meta.total).toBe(1);
    expect(result.summary.totalCoinsEarned).toBe(12);
  });
});
