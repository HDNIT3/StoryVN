import { describe, expect, it, vi } from 'vitest';
import { AuthGuard } from '../../../../src/common/guards/auth.guard.js';
import { UserStatus } from '../../../../src/modules/users/schemas/user.schema.js';
import { ErrorCode } from '../../../../src/common/enums/error-code.enum.js';

function fixture(isPublic: boolean) {
  const user = { _id: 'qa-user', status: UserStatus.ACTIVE, versionToken: 2 };
  const request: any = { headers: {}, query: {} };
  const jwt = { verifyAsync: vi.fn().mockResolvedValue({ sub: 'qa-user', tokenType: 'access', versionToken: 2 }) };
  const cache = { get: vi.fn().mockResolvedValue(null) };
  const users = { findById: vi.fn().mockResolvedValue(user) };
  const config = { get: vi.fn().mockReturnValue('qa-secret') };
  const guard = new AuthGuard({ getAllAndOverride: () => isPublic } as never, jwt as never, cache as never, users as never, config as never);
  const context = { switchToHttp: () => ({ getRequest: () => request }), getHandler: () => ({}), getClass: () => ({}) };
  return { user, request, jwt, cache, users, config, run: () => guard.canActivate(context as never) };
}

describe('authentication guard public/protected behavior', () => {
  it.each([true, false])('uses Bearer credentials before query credentials (public=%s)', async isPublic => {
    const f = fixture(isPublic);
    f.request.headers.authorization = 'Bearer  qa-header  ';
    f.request.query.token = 'qa-query';
    expect(await f.run()).toBe(true);
    expect(f.request.user).toBe(f.user);
    expect(f.request.token).toBe('qa-header');
    expect(f.jwt.verifyAsync).toHaveBeenCalledWith('qa-header', { secret: 'qa-secret' });
  });

  it.each([true, false])('supports a query token when the header uses another scheme (public=%s)', async isPublic => {
    const f = fixture(isPublic);
    f.request.headers.authorization = 'Basic qa';
    f.request.query.token = '  qa-query  ';
    await f.run();
    expect(f.request.token).toBe('qa-query');
  });

  it.each([true, false])('does not fall back from an empty Bearer header to the query (public=%s)', async isPublic => {
    const f = fixture(isPublic);
    f.request.headers.authorization = 'Bearer    ';
    f.request.query.token = 'qa-query';
    if (isPublic) expect(await f.run()).toBe(true);
    else await expect(f.run()).rejects.toMatchObject({ response: ErrorCode.UNAUTHORIZED });
    expect(f.jwt.verifyAsync).not.toHaveBeenCalled();
    expect(f.request.user).toBeUndefined();
  });

  it.each([true, false])('never verifies a token without the configured secret (public=%s)', async isPublic => {
    const f = fixture(isPublic);
    f.config.get.mockReturnValue(undefined as never);
    f.request.query.token = 'qa-query';
    if (isPublic) expect(await f.run()).toBe(true);
    else await expect(f.run()).rejects.toMatchObject({ response: ErrorCode.TOKEN_EXPIRED });
    expect(f.jwt.verifyAsync).not.toHaveBeenCalled();
    expect(f.request.user).toBeUndefined();
  });

  it.each([
    ['blacklisted', 'cache', true, ErrorCode.TOKEN_REVOKED],
    ['bad signature', 'jwtError', null, ErrorCode.TOKEN_EXPIRED],
    ['missing payload', 'payload', null, ErrorCode.UNAUTHORIZED],
    ['missing subject', 'payload', { tokenType: 'access' }, ErrorCode.UNAUTHORIZED],
    ['refresh credentials', 'payload', { sub: 'qa-user', tokenType: 'refresh' }, ErrorCode.UNAUTHORIZED],
    ['missing user', 'user', null, ErrorCode.USER_NOT_FOUND],
    ['banned user', 'user', { status: UserStatus.BANNED, versionToken: 2 }, ErrorCode.ACCOUNT_BANNED],
    ['stale session', 'payload', { sub: 'qa-user', tokenType: 'access', versionToken: 1 }, ErrorCode.TOKEN_EXPIRED],
  ] as const)('retains the protected error and optional guest response for %s', async (_name, kind, value, error) => {
    for (const isPublic of [true, false]) {
      const f = fixture(isPublic);
      f.request.query.token = 'qa-query';
      if (kind === 'cache') f.cache.get.mockResolvedValue(value);
      if (kind === 'jwtError') f.jwt.verifyAsync.mockRejectedValue(new Error('QA signature invalid'));
      if (kind === 'payload') f.jwt.verifyAsync.mockResolvedValue(value);
      if (kind === 'user') f.users.findById.mockResolvedValue(value);
      if (isPublic) {
        expect(await f.run()).toBe(true);
        expect(f.request.user).toBeUndefined();
        expect(f.request.token).toBeUndefined();
      } else await expect(f.run()).rejects.toMatchObject({ response: error });
    }
  });

  it('keeps cache and user storage errors visible on protected routes and treats them as guests on public routes', async () => {
    for (const isPublic of [true, false]) for (const storage of ['cache', 'users'] as const) {
      const f = fixture(isPublic);
      f.request.query.token = 'qa-query';
      const failure = new Error('QA storage unavailable');
      if (storage === 'cache') f.cache.get.mockRejectedValue(failure);
      else f.users.findById.mockRejectedValue(failure);
      if (isPublic) { expect(await f.run()).toBe(true); expect(f.request.user).toBeUndefined(); }
      else await expect(f.run()).rejects.toBe(failure);
    }
  });
});
