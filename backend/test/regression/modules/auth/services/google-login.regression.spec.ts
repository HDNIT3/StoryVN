import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { type Model, Types } from 'mongoose';
import { AuthService } from '../../../../../src/modules/auth/services/auth.service.js';
import { ErrorCode } from '../../../../../src/common/enums/error-code.enum.js';
import { UsersService } from '../../../../../src/modules/users/services/users.service.js';
import { RedisService } from '../../../../../src/modules/redis/redis.service.js';
import { MailService } from '../../../../../src/modules/mail/mail.service.js';
import { UserRole, UserStatus } from '../../../../../src/modules/users/schemas/user.schema.js';
import { type RefreshTokenDocument } from '../../../../../src/modules/auth/schemas/refresh-token.schema.js';
import { hashPassword } from '../../../../../src/common/utils/hash.util.js';

const google = vi.hoisted(() => ({ verify: vi.fn(), client: vi.fn() }));
vi.mock('google-auth-library', () => ({ OAuth2Client: class {
  constructor(id: unknown) { google.client(id); }
  verifyIdToken(input: unknown) { return google.verify(input); }
} }));
vi.mock('../../../../../src/common/utils/hash.util.js', async importOriginal => ({
  ...await importOriginal<typeof import('../../../../../src/common/utils/hash.util.js')>(),
  hashPassword: vi.fn(async (password: string) => `hashed:${password}`),
}));

const identity = { sub: 'google-qa', email: 'QA@Example.Test', name: 'Google QA', picture: 'https://qa.invalid/avatar', email_verified: true };
const response = { success: true, message: 'Đăng nhập thành công', data: { accessToken: 'access', refreshToken: 'refresh' } };
const user = (overrides = {}) => ({ _id: new Types.ObjectId('000000000000000000000001'), email: 'qa@example.test', displayName: 'Existing QA', avatarUrl: null as string | null, passwordHash: 'existing-hash' as string | null, role: UserRole.USER, status: UserStatus.ACTIVE, versionToken: 2, save: vi.fn().mockResolvedValue(undefined), ...overrides });

function setup() {
  const users = { findByGoogleId: vi.fn().mockResolvedValue(null), findByEmail: vi.fn().mockResolvedValue(null), create: vi.fn().mockResolvedValue(user()) };
  const mail = { sendGoogleAccountCreated: vi.fn().mockResolvedValue(undefined) };
  const jwt = { signAsync: vi.fn().mockResolvedValueOnce('access').mockResolvedValueOnce('refresh'), decode: vi.fn().mockReturnValue({ exp: 1800000000 }) };
  const refresh = { create: vi.fn().mockResolvedValue(undefined) };
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  const service = new AuthService(users as unknown as UsersService, {} as RedisService, mail as unknown as MailService, jwt as unknown as JwtService, new ConfigService({ GOOGLE_CLIENT_ID: 'qa-client-id', JWT_SECRET: 'qa-access-secret', JWT_REFRESH_SECRET: 'qa-refresh-secret' }), refresh as unknown as Model<RefreshTokenDocument>);
  return { service, users, mail, jwt, refresh, fetchMock };
}

beforeEach(() => {
  vi.clearAllMocks();
  google.verify.mockResolvedValue({ getPayload: () => identity });
});
afterEach(() => vi.unstubAllGlobals());

describe('Google login behavior before identity extraction', () => {
  it('trims the ID token, uses its configured audience and does not relink an existing Google account', async () => {
    const { service, users, mail, refresh, fetchMock, jwt } = setup();
    const existing = user();
    users.findByGoogleId.mockResolvedValue(existing);
    await expect(service.googleLogin({ token: '  qa-token  ' })).resolves.toEqual(response);
    expect(google.client).toHaveBeenCalledWith('qa-client-id');
    expect(google.verify).toHaveBeenCalledWith({ idToken: 'qa-token', audience: 'qa-client-id' });
    expect(users.findByGoogleId).toHaveBeenCalledWith('google-qa');
    expect(users.findByEmail).not.toHaveBeenCalled();
    expect(existing.save).not.toHaveBeenCalled();
    expect(mail.sendGoogleAccountCreated).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(refresh.create).toHaveBeenCalledTimes(1);
    expect(jwt.signAsync.mock.calls[0][0]).toMatchObject({ sub: String(existing._id), role: UserRole.USER, versionToken: 2 });
    expect(jwt.signAsync).toHaveBeenNthCalledWith(1, expect.anything(), expect.objectContaining({ secret: 'qa-access-secret' }));
    expect(jwt.signAsync).toHaveBeenNthCalledWith(2, expect.anything(), expect.objectContaining({ secret: 'qa-refresh-secret' }));
  });

  it.each([
    { avatar: null, password: 'old-hash', picture: identity.picture },
    { avatar: 'https://qa.invalid/old', password: 'old-hash', picture: identity.picture },
    { avatar: null, password: null, picture: identity.picture },
    { avatar: null, password: null, picture: undefined },
  ])('links by normalized email while retaining avatar/password rules: %j', async ({ avatar, password, picture }) => {
    google.verify.mockResolvedValue({ getPayload: () => ({ ...identity, picture }) });
    const { service, users, mail } = setup();
    const existing = user({ avatarUrl: avatar, passwordHash: password });
    users.findByEmail.mockResolvedValue(existing);
    await expect(service.googleLogin({ token: 'token' })).resolves.toEqual(response);
    expect(users.findByEmail).toHaveBeenCalledWith('qa@example.test');
    expect(existing).toMatchObject({ googleId: identity.sub, avatarUrl: avatar || picture || null });
    expect(existing.save).toHaveBeenCalledTimes(1);
    expect(users.create).not.toHaveBeenCalled();
    if (password) {
      expect(existing.passwordHash).toBe(password);
      expect(hashPassword).not.toHaveBeenCalled();
      expect(mail.sendGoogleAccountCreated).not.toHaveBeenCalled();
    } else {
      const generated = vi.mocked(hashPassword).mock.calls[0][0];
      expect(generated).toMatch(/^Sv@[0-9a-f]{8}$/);
      expect(existing.passwordHash).toBe(`hashed:${generated}`);
      expect(mail.sendGoogleAccountCreated).toHaveBeenCalledWith('qa@example.test', existing.displayName, generated);
    }
  });

  it.each([identity, { ...identity, name: '', picture: undefined }, { ...identity, name: undefined, picture: '' }])('creates a new user with the original defaults: %j', async payload => {
    google.verify.mockResolvedValue({ getPayload: () => payload });
    const { service, users, mail } = setup();
    await expect(service.googleLogin({ token: 'token' })).resolves.toEqual(response);
    const generated = vi.mocked(hashPassword).mock.calls[0][0];
    expect(generated).toMatch(/^Sv@[0-9a-f]{8}$/);
    expect(users.create).toHaveBeenCalledWith({ email: 'qa@example.test', passwordHash: `hashed:${generated}`, displayName: payload.name || 'Độc giả', avatarUrl: payload.picture || null, googleId: 'google-qa', role: UserRole.USER, status: UserStatus.ACTIVE, versionToken: 0 });
    expect(mail.sendGoogleAccountCreated).toHaveBeenCalledWith('qa@example.test', 'Existing QA', generated);
  });

  it.each(['rejected', 'empty-payload', 'missing-email'])('uses userinfo fallback when ID verification gives %s', async reason => {
    if (reason === 'rejected') google.verify.mockRejectedValue(new Error('invalid token'));
    else google.verify.mockResolvedValue({ getPayload: () => reason === 'empty-payload' ? null : { sub: 'missing-email' } });
    const { service, users, fetchMock } = setup();
    fetchMock.mockResolvedValue({ ok: true, json: async () => identity });
    users.findByGoogleId.mockResolvedValue(user());
    await expect(service.googleLogin({ token: '  access-token  ' })).resolves.toEqual(response);
    expect(fetchMock).toHaveBeenCalledWith('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: 'Bearer access-token' } });
    expect(users.findByGoogleId).toHaveBeenCalledWith(identity.sub);
  });

  it.each(['http-error', 'network-error', 'invalid-json', 'empty', 'missing-email'])('preserves invalid-token errors for failed fallback: %s', async reason => {
    google.verify.mockRejectedValue(new Error('invalid token'));
    const { service, users, fetchMock, refresh } = setup();
    if (reason === 'network-error') fetchMock.mockRejectedValue(new Error('offline'));
    else fetchMock.mockResolvedValue({ ok: reason !== 'http-error', json: async () => {
      if (reason === 'invalid-json') throw new SyntaxError('bad json');
      return reason === 'empty' ? null : {};
    } });
    await expect(service.googleLogin({ token: 'token' })).rejects.toMatchObject({ status: 401, response: ErrorCode.INVALID_GOOGLE_TOKEN });
    expect(users.findByGoogleId).not.toHaveBeenCalled();
    expect(refresh.create).not.toHaveBeenCalled();
  });

  it('rejects a blank token before either external identity request', async () => {
    const { service, fetchMock } = setup();
    await expect(service.googleLogin({ token: ' \t ' })).rejects.toMatchObject({ status: 400, response: ErrorCode.INVALID_GOOGLE_TOKEN });
    expect(google.verify).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([false, undefined])('retains the strict false email-verification rule: %s', async verified => {
    google.verify.mockResolvedValue({ getPayload: () => ({ ...identity, email_verified: verified }) });
    const { service, users, refresh } = setup();
    users.findByGoogleId.mockResolvedValue(user());
    const login = service.googleLogin({ token: 'token' });
    if (verified === false) {
      await expect(login).rejects.toMatchObject({ status: 401, response: ErrorCode.GOOGLE_EMAIL_NOT_VERIFIED });
      expect(users.findByGoogleId).not.toHaveBeenCalled();
      expect(refresh.create).not.toHaveBeenCalled();
    } else await expect(login).resolves.toEqual(response);
  });

  it.each([false, true])('preserves the banned check and any earlier linking writes (link=%s)', async linking => {
    const { service, users, refresh } = setup();
    const banned = user({ status: UserStatus.BANNED });
    (linking ? users.findByEmail : users.findByGoogleId).mockResolvedValue(banned);
    await expect(service.googleLogin({ token: 'token' })).rejects.toMatchObject({ status: 403, response: ErrorCode.ACCOUNT_BANNED });
    expect(banned.save).toHaveBeenCalledTimes(linking ? 1 : 0);
    expect(refresh.create).not.toHaveBeenCalled();
  });

  it('keeps fire-and-forget welcome mail failure from failing login', async () => {
    const { service, mail } = setup();
    mail.sendGoogleAccountCreated.mockRejectedValue(new Error('mail unavailable'));
    await expect(service.googleLogin({ token: 'token' })).resolves.toEqual(response);
  });
});
