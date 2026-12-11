import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import { type Model } from 'mongoose';
import { CoinPackagesService } from '../../../../../src/modules/coin-packages/services/coin-packages.service.js';
import { type CoinPackageDocument } from '../../../../../src/modules/coin-packages/schemas/coin-package.schema.js';
import { type Transaction } from '../../../../../src/modules/payments/schemas/transaction.schema.js';
import { ErrorCode } from '../../../../../src/common/enums/error-code.enum.js';

const id = '000000000000000000000001';
function setup() {
  const saves: string[] = [];
  const pkg = { _id: id, name: 'Original', description: 'Original description' as string | null, price: 10000, coinAmount: 100, bonusCoin: 0, totalCoin: 100, isActive: false, isFeatured: true, sortOrder: 3, save: vi.fn(async () => { saves.push('package'); return pkg; }) };
  const packages = { findById: vi.fn().mockReturnValue({ exec: vi.fn().mockResolvedValue(pkg) }), findOne: vi.fn().mockResolvedValue(null) };
  const service = new CoinPackagesService(packages as unknown as Model<CoinPackageDocument>, {} as Model<Transaction>);
  return { service, packages, pkg, saves };
}

describe('coin-package update behavior before order extraction', () => {
  it('retains all supplied fields, trims names/descriptions and preserves explicit false/zero', async () => {
    const { service, packages, pkg } = setup();
    await expect(service.update(id, { name: '  Gói [QA].+  ', description: '  mô tả  ', price: 15000, coinAmount: 150, bonusCoin: 0, isActive: true, isFeatured: false })).resolves.toBe(pkg);
    expect(pkg).toMatchObject({ name: 'Gói [QA].+', description: 'mô tả', price: 15000, coinAmount: 150, bonusCoin: 0, totalCoin: 150, isActive: true, isFeatured: false, sortOrder: 3 });
    const filter = packages.findOne.mock.calls[0][0] as { _id: unknown; name: { $regex: RegExp } };
    expect(filter._id).toEqual({ $ne: id });
    expect(filter.name.$regex.flags).toBe('i');
    expect(filter.name.$regex.test('gÓI [qa].+')).toBe(true);
    expect(filter.name.$regex.test('Gói QAxyz')).toBe(false);
    expect(pkg.save).toHaveBeenCalledTimes(1);
  });

  it('rejects a duplicate name before changing other fields or saving', async () => {
    const { service, packages, pkg } = setup();
    packages.findOne.mockResolvedValue({ _id: 'other' });
    await expect(service.update(id, { name: 'duplicate', price: 20000, sortOrder: 1 })).rejects.toMatchObject({ status: 409, response: ErrorCode.COIN_PACKAGE_NAME_EXISTS });
    expect(pkg).toMatchObject({ name: 'Original', price: 10000, sortOrder: 3 });
    expect(pkg.save).not.toHaveBeenCalled();
    expect(packages.findOne).toHaveBeenCalledTimes(1);
  });

  it.each(['', '  '])('normalizes an empty description to null: %j', async description => {
    const { service, pkg } = setup();
    await service.update(id, { description });
    expect(pkg.description).toBeNull();
    expect(pkg.name).toBe('Original');
  });

  it.each([undefined, 0, -1, 3])('keeps sort order and avoids target queries for %s', async sortOrder => {
    const { service, packages, pkg } = setup();
    await service.update(id, { sortOrder });
    expect(pkg.sortOrder).toBe(3);
    expect(packages.findOne).not.toHaveBeenCalled();
    expect(pkg.save).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])('moves to another order with the original swap and save sequence (occupied=%s)', async occupied => {
    const { service, packages, pkg, saves } = setup();
    const other = { sortOrder: 1, save: vi.fn(async () => { saves.push('other'); }) };
    packages.findOne.mockResolvedValue(occupied ? other : null);
    await service.update(id, { sortOrder: 1 });
    expect(packages.findOne).toHaveBeenCalledWith({ _id: { $ne: id }, sortOrder: 1 });
    expect(pkg.sortOrder).toBe(1);
    expect(saves).toEqual(occupied ? ['other', 'package'] : ['package']);
    expect(other.sortOrder).toBe(occupied ? 3 : 1);
  });

  it('propagates a swap save error before changing/saving the current order', async () => {
    const { service, packages, pkg } = setup();
    const failure = new Error('save failed');
    packages.findOne.mockResolvedValue({ sortOrder: 1, save: vi.fn().mockRejectedValue(failure) });
    await expect(service.update(id, { sortOrder: 1 })).rejects.toBe(failure);
    expect(pkg.sortOrder).toBe(3);
    expect(pkg.save).not.toHaveBeenCalled();
  });

  it.each([{ price: 7000 }, { coinAmount: 200 }, { bonusCoin: 100 }])('preserves the payout validation before sort queries: %j', async dto => {
    const { service, packages, pkg } = setup();
    await expect(service.update(id, { ...dto, sortOrder: 1 })).rejects.toThrow('nhuận bút');
    expect(packages.findOne).not.toHaveBeenCalled();
    expect(pkg.save).not.toHaveBeenCalled();
  });

  it('still validates economics on activation while allowing metadata-only edits of an old invalid package', async () => {
    const { service, pkg } = setup();
    pkg.price = 6000;
    await expect(service.update(id, { isActive: true })).rejects.toThrow('nhuận bút');
    expect(pkg.isActive).toBe(false);
    await expect(service.update(id, { description: 'metadata only' })).resolves.toBe(pkg);
    expect(pkg.price).toBe(6000);
  });

  it('rejects malformed or missing package IDs before writing', async () => {
    const { service, packages } = setup();
    await expect(service.update('invalid', {})).rejects.toMatchObject({ status: 400, response: ErrorCode.INVALID_OBJECT_ID });
    expect(packages.findById).not.toHaveBeenCalled();
    packages.findById.mockReturnValue({ exec: vi.fn().mockResolvedValue(null) });
    await expect(service.update(id, {})).rejects.toMatchObject({ status: 404, response: ErrorCode.COIN_PACKAGE_NOT_FOUND });
    expect(packages.findOne).not.toHaveBeenCalled();
  });
});
