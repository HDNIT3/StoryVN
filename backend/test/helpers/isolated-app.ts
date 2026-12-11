import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getConnectionToken } from '@nestjs/mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import type { Connection } from 'mongoose';
import { vi } from 'vitest';
import { RedisService } from '../../src/modules/redis/redis.service.js';
import { MailService } from '../../src/modules/mail/mail.service.js';
import { HttpExceptionFilter } from '../../src/common/filters/http-exception.filter.js';

/** Never imports AppModule until all external connections have been isolated. */
export async function isolatedApp() {
  const replica = await MongoMemoryReplSet.create({
    replSet: { count: 1 }, binary: { version: '8.2.6' },
  });
  vi.stubEnv('MONGODB_URI', replica.getUri('QA_TEST_quality'));
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('GEMINI_API_KEY', '');
  vi.stubEnv('UPLOAD_CLOUD', 'false');
  vi.stubEnv('JWT_SECRET', 'QA_TEST_quality_access_secret');
  vi.stubEnv('JWT_REFRESH_SECRET', 'QA_TEST_quality_refresh_secret');
  const { AppModule } = await import('../../src/app.module.js');
  const cache = new Map<string, { value: unknown; expires: number }>();
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(RedisService).useValue({
      get: async (key: string) => {
        const item = cache.get(key);
        return item && item.expires > Date.now() ? item.value : null;
      },
      set: async (key: string, value: unknown, ttl = 3600) => {
        cache.set(key, { value, expires: Date.now() + ttl * 1000 });
      },
      del: async (keys: string | string[]) => {
        for (const key of [keys].flat()) cache.delete(key);
      },
      checkRateLimit: async () => true,
    })
    .overrideProvider(MailService).useValue(Object.fromEntries(
      Object.getOwnPropertyNames(MailService.prototype)
        .filter(name => name !== 'constructor')
        .map(name => [name, vi.fn().mockResolvedValue(undefined)]),
    ))
    .compile();
  const app = module.createNestApplication({ logger: false });
  app.setGlobalPrefix('api');
  app.enableCors();
  app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
  app.useGlobalFilters(new HttpExceptionFilter());
  await app.init();
  const db = app.get<Connection>(getConnectionToken());
  return { app, db, async close() { await app.close(); await replica.stop(); vi.unstubAllEnvs(); } };
}
