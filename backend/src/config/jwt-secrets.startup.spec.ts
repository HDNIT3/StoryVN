import 'reflect-metadata';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import mongoose from 'mongoose';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const configure = ConfigModule.forRoot.bind(ConfigModule);
beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('JWT_SECRET', undefined);
  vi.stubEnv('JWT_REFRESH_SECRET', undefined);
  // Exercise AppModule's real validator, with no access to a developer's .env.
  vi.spyOn(ConfigModule, 'forRoot').mockImplementation(options => configure({ ...options, ignoreEnvFile: true }));
  vi.spyOn(mongoose, 'createConnection').mockImplementation(() => { throw new Error('Database access forbidden in startup configuration tests'); });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

describe('application startup requires JWT secrets before database initialization', () => {
  it.each([
    [undefined, undefined, 'JWT_SECRET, JWT_REFRESH_SECRET'],
    [undefined, 'qa-refresh-only', 'JWT_SECRET'],
    ['qa-access-only', undefined, 'JWT_REFRESH_SECRET'],
    ['', 'qa-refresh-only', 'JWT_SECRET'],
    ['qa-access-only', '', 'JWT_REFRESH_SECRET'],
    [' \t ', 'qa-refresh-only', 'JWT_SECRET'],
    ['qa-access-only', ' \t ', 'JWT_REFRESH_SECRET'],
  ])('refuses startup for access=%j and refresh=%j', async (access, refresh, missing) => {
    vi.stubEnv('JWT_SECRET', access);
    vi.stubEnv('JWT_REFRESH_SECRET', refresh);
    const startup = async () => {
      const { AppModule } = await import('../app.module.js');
      return Test.createTestingModule({ imports: [AppModule] }).compile();
    };
    await expect(startup()).rejects.toThrow(`Missing required configuration: ${missing}`);
    expect(mongoose.createConnection).not.toHaveBeenCalled();
  });
});
