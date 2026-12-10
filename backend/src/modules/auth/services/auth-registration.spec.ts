import 'reflect-metadata';
import { ConflictException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { type Model } from 'mongoose';
import { describe, expect, it, vi } from 'vitest';
import { AuthService } from './auth.service.js';
import { ErrorCode } from '../../../common/enums/error-code.enum.js';
import { UsersService } from '../../users/services/users.service.js';
import { RedisService } from '../../redis/redis.service.js';
import { MailService } from '../../mail/mail.service.js';
import { type RefreshTokenDocument } from '../schemas/refresh-token.schema.js';
import { hashOtp } from '../../../common/utils/hash.util.js';

function setup() {
  const cache = new Map<string, unknown>();
  const users = { findByEmail: vi.fn().mockResolvedValue(null), create: vi.fn() };
  const redis = {
    get: vi.fn(async (key: string) => cache.get(key)),
    set: vi.fn(async (key: string, value: unknown) => { cache.set(key, value); }),
    del: vi.fn(async (keys: string | string[]) => { for (const key of [keys].flat()) cache.delete(key); }),
  };
  const mail = { sendRegisterOtp: vi.fn().mockResolvedValue(undefined) };
  const service = new AuthService(
    users as unknown as UsersService,
    redis as unknown as RedisService,
    mail as unknown as MailService,
    {} as JwtService,
    {} as ConfigService,
    {} as Model<RefreshTokenDocument>,
  );
  return { service, users, redis, mail };
}

describe('registration duplicate errors after OTP', () => {
  it('can send OTP for a new email, then fail on the obsolete username index without misreporting duplicate email', async () => {
    const { service, users, mail, redis } = setup();
    const dto = { email: 'new@example.test', displayName: 'Độc giả', password: 'test-password' };
    await expect(service.register(dto)).resolves.toMatchObject({ success: true });
    const otp = mail.sendRegisterOtp.mock.calls[0][2] as string;
    const databaseError = Object.assign(new Error('E11000 username_1 dup key {username: null}'), {
      code: 11000, keyPattern: { username: 1 }, keyValue: { username: null },
    });
    users.create.mockRejectedValue(databaseError);
    await expect(service.verifyRegister({ email: dto.email, otp })).rejects.toBe(databaseError);
    expect(users.findByEmail).toHaveBeenCalledTimes(2);
    expect(await redis.get(`register:otp:${dto.email}`)).toMatchObject({ otpHash: hashOtp(otp) });
  });

  it('reports email conflict when another request creates the same email after the check', async () => {
    const { service, users, redis } = setup();
    await redis.set('register:otp:new@example.test', { otpHash: hashOtp('123456'), email: 'new@example.test' });
    users.create.mockRejectedValue({ code: 11000, keyPattern: { email: 1 }, keyValue: { email: 'new@example.test' } });
    const result = service.verifyRegister({ email: 'new@example.test', otp: '123456' });
    await expect(result).rejects.toBeInstanceOf(ConflictException);
    await expect(result).rejects.toMatchObject({ response: ErrorCode.EMAIL_ALREADY_EXISTS });
  });

  it('does not label a duplicate on another field as an email conflict when key metadata is absent', async () => {
    const { service, users, redis } = setup();
    await redis.set('register:otp:new@example.test', { otpHash: hashOtp('123456'), email: 'new@example.test' });
    const error = { code: 11000 };
    users.create.mockRejectedValue(error);
    await expect(service.verifyRegister({ email: 'new@example.test', otp: '123456' })).rejects.toBe(error);
  });
});
