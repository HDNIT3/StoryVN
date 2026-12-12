import mongoose, { Types } from 'mongoose';
import { afterEach, describe, expect, it, vi } from 'vitest';

const argv = process.argv;
const exitCode = process.exitCode;
afterEach(() => {
  process.argv = argv; process.exitCode = exitCode;
  vi.unstubAllEnvs(); vi.restoreAllMocks();
});

async function migrationFixture(apply: boolean) {
  vi.resetModules();
  vi.stubEnv('MONGODB_URI', 'mongodb://qa.invalid/never-connected');
  process.argv = ['node', 'qa-author-slugs', ...(apply ? ['--apply'] : [])];
  const ids = Array.from({ length: 5 }, () => new Types.ObjectId());
  const existing = [
    { _id: new Types.ObjectId(), userId: ids[0], penName: 'Keep', slug: 'kept', status: 'ACTIVE' },
    { _id: new Types.ObjectId(), userId: ids[1], penName: 'Đặng Sơn', status: 'ACTIVE' },
    { _id: new Types.ObjectId(), userId: ids[2], penName: 'Đặng Sơn', status: 'ACTIVE' },
    { _id: new Types.ObjectId(), userId: ids[3], penName: 'Dang Son', status: 'ACTIVE' },
  ];
  const profiles = {
    find: vi.fn(() => ({ sort: () => ({ toArray: async () => existing }) })),
    updateOne: vi.fn().mockResolvedValue({ modifiedCount: 1 }), createIndex: vi.fn().mockResolvedValue('slug_1'),
  };
  const authorRows = ids.map((_id, index) => ({ _id, displayName: index === 4 ? 'Dang Son' : 'QA', username: index === 1 ? ' Legacy-Author ' : index === 2 ? 'me' : undefined, role: 'AUTHOR' }));
  const users = {
    find: vi.fn(() => ({ sort: () => ({ toArray: async () => authorRows }) })),
    countDocuments: vi.fn().mockResolvedValue(3),
    indexes: vi.fn().mockResolvedValue([{ name: '_id_', key: { _id: 1 } }, { name: 'username_1', key: { username: 1 } }, { name: 'compound_username', key: { username: 1, email: 1 } }, { name: 'email_1', key: { email: 1 } }]),
    dropIndex: vi.fn().mockResolvedValue(undefined), updateMany: vi.fn().mockResolvedValue({ modifiedCount: 3 }),
  };
  const close = vi.fn().mockResolvedValue(undefined);
  vi.spyOn(mongoose, 'createConnection').mockReturnValue({ asPromise: async () => ({ collection: (name: string) => name === 'users' ? users : profiles, close }) } as never);
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  await import('../../../src/migrations/author-slugs.js');
  await vi.waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(errors).not.toHaveBeenCalled();
  return { ids, profiles, users, log };
}

describe('legacy author-slug migration behavior without any external connection', () => {
  it('plans only, preserving the dry-run guarantee', async () => {
    const f = await migrationFixture(false);
    expect(f.profiles.updateOne).not.toHaveBeenCalled();
    expect(f.profiles.createIndex).not.toHaveBeenCalled();
    expect(f.users.dropIndex).not.toHaveBeenCalled();
    expect(f.users.updateMany).not.toHaveBeenCalled();
    expect(f.log).toHaveBeenCalledWith('Dự kiến chuyển 4 hồ sơ tác giả và xóa username khỏi 3 tài khoản.');
  });

  it('retains legacy paths, reserved names, collision suffixes, upsert data and index operations', async () => {
    const f = await migrationFixture(true);
    expect(f.profiles.updateOne.mock.calls.map(([, update]) => update.$set.slug)).toEqual(['legacy-author', 'dang-son', 'dang-son-2', 'dang-son-3']);
    expect(f.profiles.updateOne).not.toHaveBeenCalledWith({ userId: f.ids[0] }, expect.anything(), expect.anything());
    expect(f.profiles.updateOne).toHaveBeenLastCalledWith({ userId: f.ids[4] }, { $set: { slug: 'dang-son-3' }, $setOnInsert: { penName: 'Dang Son', status: 'ACTIVE' } }, { upsert: true });
    expect(f.profiles.createIndex).toHaveBeenCalledWith({ slug: 1 }, { unique: true, sparse: true });
    expect(f.users.dropIndex.mock.calls.map(([name]) => name)).toEqual(['username_1', 'compound_username']);
    expect(f.users.updateMany).toHaveBeenCalledWith({ username: { $exists: true } }, { $unset: { username: '' } });
    expect(f.log).toHaveBeenCalledWith('Đã chuyển 4 hồ sơ tác giả và xóa username khỏi 3 tài khoản.');
  });
});
