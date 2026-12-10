import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { type Model } from 'mongoose';
import { describe, expect, it, vi } from 'vitest';
import { ErrorCode } from '../../../common/enums/error-code.enum.js';
import { hashOtp, comparePassword } from '../../../common/utils/hash.util.js';
import { MailService } from '../../mail/mail.service.js';
import { RedisService } from '../../redis/redis.service.js';
import { UsersService } from '../../users/services/users.service.js';
import { type RefreshTokenDocument } from '../schemas/refresh-token.schema.js';
import { AuthService } from './auth.service.js';

function setup() {
  const cache = new Map<string, unknown>();
  const redis = {
    get: vi.fn(async (key: string) => cache.get(key)),
    set: vi.fn(async (key: string, value: unknown) => { cache.set(key, value); }),
    del: vi.fn(async (keys: string | string[]) => { for (const key of [keys].flat()) cache.delete(key); }),
  };
  const users = { findByEmail: vi.fn(), updatePasswordHash: vi.fn() };
  const refreshTokens = { updateMany: vi.fn().mockResolvedValue({}) };
  const service = new AuthService(
    users as unknown as UsersService, redis as unknown as RedisService,
    {} as MailService, {} as JwtService, {} as ConfigService,
    refreshTokens as unknown as Model<RefreshTokenDocument>,
  );
  const dto = { email: 'Reader@example.test', otp: '123456' };
  const key = 'forgot-password:otp:reader@example.test';
  cache.set(key, { otpHash: hashOtp(dto.otp) });
  return { service, cache, redis, users, refreshTokens, dto, key };
}

describe('forgot-password OTP verification', () => {
  it('accepts a valid OTP without consuming it or extending its lifetime', async () => {
    const { service, redis, dto, cache, key } = setup();
    await expect(service.verifyPasswordOtp(dto)).resolves.toMatchObject({ success: true });
    expect(cache.has(key)).toBe(true);
    expect(redis.set).not.toHaveBeenCalled();
    expect(redis.del).not.toHaveBeenCalled();
  });

  it('rejects wrong codes and shares the attempt limit with password reset', async () => {
    const { service, dto, cache, key, users } = setup();
    const wrong = { ...dto, otp: '000000' };
    await expect(service.verifyPasswordOtp(wrong)).rejects.toMatchObject({ response: ErrorCode.INVALID_OTP });
    expect(cache.get('forgot-password:otp:attempts:reader@example.test')).toBe(1);
    cache.set('forgot-password:otp:attempts:reader@example.test', 4);
    await expect(service.resetPassword({ ...wrong, newPassword: 'newpassword' }))
      .rejects.toMatchObject({ response: ErrorCode.OTP_ATTEMPTS_EXCEEDED });
    expect(cache.has(key)).toBe(false);
    expect(users.updatePasswordHash).not.toHaveBeenCalled();
  });

  it('rechecks expiry when resetting even after OTP verification succeeded', async () => {
    const { service, dto, cache, key, users } = setup();
    await service.verifyPasswordOtp(dto);
    cache.delete(key);
    await expect(service.resetPassword({ ...dto, newPassword: 'newpassword' }))
      .rejects.toMatchObject({ response: ErrorCode.OTP_EXPIRED_OR_NOT_FOUND });
    expect(users.updatePasswordHash).not.toHaveBeenCalled();
  });

  it('resets with a valid OTP, revokes sessions and consumes the code', async () => {
    const { service, dto, cache, key, users, refreshTokens } = setup();
    users.findByEmail.mockResolvedValue({ _id: 'reader-id' });
    await service.verifyPasswordOtp(dto);
    await expect(service.resetPassword({ ...dto, newPassword: 'newpassword' }))
      .resolves.toMatchObject({ success: true });
    const [id, passwordHash] = users.updatePasswordHash.mock.calls[0];
    expect(id).toBe('reader-id');
    expect(await comparePassword('newpassword', passwordHash)).toBe(true);
    expect(refreshTokens.updateMany).toHaveBeenCalledWith(
      { userId: 'reader-id', revokedAt: null }, { revokedAt: expect.any(Date) },
    );
    expect(cache.has(key)).toBe(false);
    await expect(service.verifyPasswordOtp(dto))
      .rejects.toMatchObject({ response: ErrorCode.OTP_EXPIRED_OR_NOT_FOUND });
  });
});
