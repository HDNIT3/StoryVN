import { describe, expect, it, vi } from 'vitest';
import { Types } from 'mongoose';
import { GenresService } from '../../../../src/modules/genres/services/genres.service.js';
import { TagsService } from '../../../../src/modules/tags/services/tags.service.js';
import { ErrorCode } from '../../../../src/common/enums/error-code.enum.js';

function fixture(kind: 'genre' | 'tag') {
  const id = String(new Types.ObjectId());
  const document = { name: 'Tên cũ', slug: 'ten-cu', description: 'cũ', isActive: true, save: vi.fn() };
  document.save.mockResolvedValue(document);
  const model = { findById: vi.fn().mockResolvedValue(document), findOne: vi.fn().mockResolvedValue(null) };
  const events = { taxonomyChanged: vi.fn() };
  const service = kind === 'genre' ? new GenresService(model as never, {} as never, events as never) : new TagsService(model as never, {} as never, events as never);
  const errors = kind === 'genre' ? { name: ErrorCode.CATEGORY_NAME_EXISTS, slug: ErrorCode.CATEGORY_SLUG_EXISTS, missing: ErrorCode.CATEGORY_NOT_FOUND } : { name: ErrorCode.TAG_NAME_EXISTS, slug: ErrorCode.TAG_SLUG_EXISTS, missing: ErrorCode.TAG_NOT_FOUND };
  return { id, document, model, events, service, errors };
}

describe.each(['genre', 'tag'] as const)('%s identity update regression', kind => {
  it('trims names, treats regex characters literally, and regenerates an available slug before saving', async () => {
    const f = fixture(kind);
    expect(await f.service.update(f.id, { name: '  A+B (mới)  ' })).toBe(f.document);
    expect(f.document).toMatchObject({ name: 'A+B (mới)', slug: 'ab-moi' });
    const filter = f.model.findOne.mock.calls[0][0];
    expect(filter.name.$regex.test('A+B (mới)')).toBe(true);
    expect(filter.name.$regex.test('AAAB mới')).toBe(false);
    expect(f.model.findOne).toHaveBeenNthCalledWith(2, { slug: 'ab-moi', _id: { $ne: f.id } });
    expect(f.events.taxonomyChanged).toHaveBeenCalledWith(kind === 'genre' ? 'genreIds' : 'tagIds', f.id);
    expect(f.document.save.mock.invocationCallOrder[0]).toBeLessThan(f.events.taxonomyChanged.mock.invocationCallOrder[0]);
  });

  it('keeps the previous slug when an automatically generated slug is already taken', async () => {
    const f = fixture(kind);
    f.model.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce({ slug: 'ten-moi' } as never);
    await f.service.update(f.id, { name: 'Tên mới' });
    expect(f.document.name).toBe('Tên mới'); expect(f.document.slug).toBe('ten-cu');
    expect(f.document.save).toHaveBeenCalledOnce();
  });

  it('uses an explicit normalized slug and does not probe the automatic slug', async () => {
    const f = fixture(kind);
    await f.service.update(f.id, { name: 'Tên mới', slug: '  Đường Riêng  ', isActive: false });
    expect(f.document).toMatchObject({ name: 'Tên mới', slug: 'duong-rieng', isActive: false });
    expect(f.model.findOne).toHaveBeenCalledTimes(2);
    expect(f.model.findOne).toHaveBeenLastCalledWith({ slug: 'duong-rieng', _id: { $ne: f.id } });
  });

  it('retains the conflict response and does not save or emit when the name or explicit slug conflicts', async () => {
    for (const field of ['name', 'slug'] as const) {
      const f = fixture(kind);
      f.model.findOne.mockResolvedValue({ _id: new Types.ObjectId() } as never);
      await expect(f.service.update(f.id, { [field]: 'trùng' })).rejects.toMatchObject({ response: f.errors[field] });
      expect(f.document.save).not.toHaveBeenCalled(); expect(f.events.taxonomyChanged).not.toHaveBeenCalled();
    }
  });

  it('preserves no-op and empty-name behavior including embedding event decisions', async () => {
    const f = fixture(kind);
    await f.service.update(f.id, { name: 'Tên cũ' });
    expect(f.events.taxonomyChanged).not.toHaveBeenCalled();
    await f.service.update(f.id, { name: '' });
    expect(f.document.name).toBe('Tên cũ');
    expect(f.events.taxonomyChanged).toHaveBeenCalledOnce();
  });

  it('propagates storage failures and emits no indexing event when saving fails', async () => {
    const f = fixture(kind);
    const error = new Error('QA taxonomy save unavailable');
    f.document.save.mockRejectedValue(error);
    await expect(f.service.update(f.id, { isActive: false })).rejects.toBe(error);
    expect(f.events.taxonomyChanged).not.toHaveBeenCalled();
  });

  it('keeps invalid and missing identity responses', async () => {
    const f = fixture(kind);
    await expect(f.service.update('bad', {})).rejects.toMatchObject({ response: ErrorCode.INVALID_OBJECT_ID });
    expect(f.model.findById).not.toHaveBeenCalled();
    f.model.findById.mockResolvedValue(null as never);
    await expect(f.service.update(f.id, {})).rejects.toMatchObject({ response: f.errors.missing });
  });
});
