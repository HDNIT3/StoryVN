import mongoose, { Types } from 'mongoose';
import { afterEach, describe, expect, it, vi } from 'vitest';

const argv = process.argv;
const exitCode = process.exitCode;
afterEach(() => { process.argv = argv; process.exitCode = exitCode; vi.unstubAllEnvs(); vi.restoreAllMocks(); });
function cursor<T>(rows: T[]) {
  return { sort() { return this; }, async *[Symbol.asyncIterator]() { yield* rows; } };
}
async function run(apply: boolean, fail = false) {
  vi.resetModules(); vi.stubEnv('MONGODB_URI', 'mongodb://qa.invalid/never-connected');
  process.argv = ['node', 'qa-backfill', ...(apply ? ['--apply'] : [])];
  const ids = [1, 2, 3].map(value => new Types.ObjectId(value.toString().padStart(24, '0')));
  const rows = [{ _id: ids[0], penName: 'Đặng Sơn' }, { _id: ids[1], penName: 'Dang Son' }, { _id: ids[2] }];
  let collided = false;
  const profiles = {
    find: vi.fn((filter: Record<string, unknown>) => filter.slug ? cursor([{ slug: 'DANG-SON' }, { slug: '   ' }]) : cursor(rows)),
    updateOne: vi.fn(async (filter: any, update: any) => {
      if (fail) throw new Error('QA storage unavailable');
      if (String(filter._id) === String(ids[2])) return { modifiedCount: 0 };
      if (update.$set.slug === 'dang-son-3' && !collided) { collided = true; throw { code: 11000, keyPattern: { slug: 1 } }; }
      return { modifiedCount: 1 };
    }),
  };
  const close = vi.fn().mockResolvedValue(undefined);
  vi.spyOn(mongoose, 'createConnection').mockReturnValue({ asPromise: async () => ({ collection: () => profiles, close }) } as never);
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  await import('../../../src/migrations/backfill-author-slugs.js');
  await vi.waitFor(() => expect(close).toHaveBeenCalledOnce());
  if (fail) await vi.waitFor(() => expect(error).toHaveBeenCalledWith('QA storage unavailable'));
  else expect(error).not.toHaveBeenCalled();
  return { ids, profiles, log };
}

describe('author slug backfill with no external connection', () => {
  it('plans deterministic case-insensitive collisions and fallback names without writes', async () => {
    const f = await run(false);
    expect(f.profiles.updateOne).not.toHaveBeenCalled();
    expect(f.log.mock.calls.map(([message]) => message)).toEqual([
      String(f.ids[0]) + ' → dang-son-2', String(f.ids[1]) + ' → dang-son-3', String(f.ids[2]) + ' → tac-gia',
      'Dự kiến cập nhật slug cho 3 hồ sơ.',
    ]);
  });

  it('retries slug races and preserves concurrently updated profiles and summary counters', async () => {
    const f = await run(true);
    expect(f.profiles.updateOne.mock.calls.map(([, update]) => update.$set.slug)).toEqual(['dang-son-2', 'dang-son-3', 'dang-son-4', 'tac-gia']);
    expect(f.profiles.updateOne.mock.calls.every(([filter]) => filter.$or[0].slug === null && String(filter.$or[1].slug) === String(/^\s*$/))).toBe(true);
    expect(f.log.mock.calls.map(([message]) => message)).toEqual([
      String(f.ids[0]) + ' → dang-son-2', String(f.ids[1]) + ' → dang-son-4',
      'Đã cập nhật slug cho 2 hồ sơ.', 'Đã bỏ qua 1 hồ sơ được cập nhật trong lúc chạy.',
    ]);
  });

  it('closes the connection and keeps a failing exit status on unrelated storage failures', async () => {
    const f = await run(true, true);
    expect(process.exitCode).toBe(1);
    expect(f.profiles.updateOne).toHaveBeenCalledOnce();
    expect(f.log).not.toHaveBeenCalled();
  });
});
