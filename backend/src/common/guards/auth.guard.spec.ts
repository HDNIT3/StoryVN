import { describe, expect, it, vi } from 'vitest';
import { AuthGuard } from './auth.guard.js';
import { UserStatus } from '../../modules/users/schemas/user.schema.js';

describe('AuthGuard session revocation', () => {
  async function authorize(isPublic: boolean, versionToken: number | undefined, userVersion: number, blacklisted = false) {
    const request: any = { headers: { authorization: 'Bearer test-token' }, query: {} };
    const user = { _id: 'test-user', status: UserStatus.ACTIVE, versionToken: userVersion };
    const guard = new AuthGuard(
      { getAllAndOverride: () => isPublic } as any,
      { verifyAsync: vi.fn().mockResolvedValue({ sub: user._id, tokenType: 'access', versionToken }) } as any,
      { get: vi.fn().mockResolvedValue(blacklisted) } as any,
      { findById: vi.fn().mockResolvedValue(user) } as any,
      { get: () => 'test-secret' } as any,
    );
    const context: any = { switchToHttp: () => ({ getRequest: () => request }), getHandler: () => ({}), getClass: () => ({}) };
    return { result: await guard.canActivate(context), request };
  }

  it.each([0, undefined])('treats revoked version %s as guest on public paid-content routes', async (version) => {
    const { request, result } = await authorize(true, version, 1);
    expect(result).toBe(true);
    expect(request.user).toBeUndefined();
    expect(request.token).toBeUndefined();
  });

  it('keeps current valid optional authentication', async () => {
    const { request } = await authorize(true, 1, 1);
    expect(request.user._id).toBe('test-user');
  });

  it('treats blacklisted tokens as guests', async () => {
    const { request } = await authorize(true, 1, 1, true);
    expect(request.user).toBeUndefined();
  });

  it.each([0, undefined])('rejects revoked version %s on protected routes', async (version) => {
    await expect(authorize(false, version, 1)).rejects.toMatchObject({ status: 401 });
  });
});
