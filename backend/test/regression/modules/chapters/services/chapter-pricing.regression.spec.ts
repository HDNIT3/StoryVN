import 'reflect-metadata';
import { expect, it, vi } from 'vitest';
import { Types } from 'mongoose';
import { plainToInstance } from 'class-transformer';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ChaptersService } from '../../../../../src/modules/chapters/services/chapters.service.js';
import { CreateChapterDto } from '../../../../../src/modules/chapters/dto/create-chapter.dto.js';
import { ErrorCode } from '../../../../../src/common/enums/error-code.enum.js';

it('preserves initial chapter pricing defaults, positive-price validation and previous-chapter rule', async () => {
  const storyId = new Types.ObjectId('000000000000000000000001');
  const actual: Record<string, unknown> = {};
  const cases = [undefined, true, false].flatMap(isFree =>
    [undefined, null, 0, -1, 1, 99].flatMap(coinPrice =>
      [undefined, true, false].map(requirePreviousChapter =>
        ({ isFree, coinPrice, requirePreviousChapter }))));
  for (const { isFree, coinPrice, requirePreviousChapter } of cases) {
    const writes: object[] = [];
    const model = Object.assign(class {
      _id = new Types.ObjectId('000000000000000000000002');
      constructor(data: object) { writes.push(data); Object.assign(this, data); }
      async save() { return this; }
    }, { findOne: vi.fn(() => { const q = { sort: vi.fn(), select: vi.fn(), lean: vi.fn().mockResolvedValue(null) }; q.sort.mockReturnValue(q); q.select.mockReturnValue(q); return q; }) });
    type D = ConstructorParameters<typeof ChaptersService>;
    const storyModel = { db: { transaction: async (work: (session: object) => Promise<unknown>) => work({}) }, updateOne: vi.fn().mockResolvedValue({ matchedCount: 1 }) };
    const service = new ChaptersService(model as unknown as D[0], storyModel as unknown as D[1], {} as D[2], {} as D[3]);
    const stats = vi.fn().mockResolvedValue(undefined), submitted = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(service, 'verifyStoryOwnership', { value: vi.fn().mockResolvedValue({ _id: storyId }) });
    Object.defineProperty(service, 'updateStoryStats', { value: stats });
    Object.defineProperty(service, 'notifyChapterSubmitted', { value: submitted });
    const dto = plainToInstance(CreateChapterDto, { storyId: String(storyId), title: ' QA title ', content: 'QA content', isFree, coinPrice, requirePreviousChapter });
    const key = JSON.stringify({ isFree, coinPrice, requirePreviousChapter });
    if (isFree === false && (!coinPrice || coinPrice <= 0)) {
      await expect(service.createChapter(String(storyId), dto)).rejects.toMatchObject({ status: 400, response: ErrorCode.CHAPTER_COIN_INVALID });
      expect(writes).toEqual([]);
      expect(stats).not.toHaveBeenCalled();
      actual[key] = { rejected: true };
    } else {
      const result = await service.createChapter(String(storyId), dto);
      expect(result).toMatchObject({ title: 'QA title', chapterNumber: 1, isFree: isFree ?? true, coinPrice: isFree === false ? coinPrice : 0, requirePreviousChapter: isFree === false ? requirePreviousChapter ?? false : false });
      expect(stats).toHaveBeenCalledWith(storyId);
      expect(submitted).not.toHaveBeenCalled();
      actual[key] = { result, writes };
    }
  }
  const normalized = JSON.parse(JSON.stringify(actual));
  const fixture = fileURLToPath(new URL('./fixtures/chapter-pricing.json', import.meta.url));
  if (process.env.QUALITY_CAPTURE_CHAPTER_PRICING === '1') { expect(existsSync(fixture), 'Original chapter pricing cannot be overwritten').toBe(false); writeFileSync(fixture, JSON.stringify(normalized, null, 2)); }
  expect(JSON.stringify(normalized)).not.toContain('scheduledAt');
  const expected = JSON.parse(readFileSync(fixture, 'utf8'), (key, value) => key === 'scheduledAt' ? undefined : value);
  expect(normalized).toEqual(expected);
});
