import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Controller, Get, type INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { SwaggerModule } from '@nestjs/swagger';
import request from 'supertest';
import { ErrorCode } from '../enums/error-code.enum.js';
import { RateLimit, RateLimitGuard } from './rate-limit.guard.js';

@Controller('rate-limit-test')
class RateLimitTestController {
  @Get()
  @RateLimit(2, 30)
  read() { return { ok: true }; }

  @Get('api/docs-shadow')
  @RateLimit(2, 30)
  docsLookalike() { return { ok: true }; }

  @Get('default')
  defaults() { return { ok: true }; }
}

describe('rate limit HTTP bypass protection', () => {
  let app: INestApplication;
  const counters = new Map<string, number>();
  const checkRateLimit = vi.fn(async (key: string, limit: number) => {
    const next = (counters.get(key) || 0) + 1;
    counters.set(key, next);
    return next <= limit;
  });
  beforeAll(async () => {
    const module = await Test.createTestingModule({ controllers: [RateLimitTestController] }).compile();
    app = module.createNestApplication({ logger: false });
    app.setGlobalPrefix('api');
    app.useGlobalGuards(new RateLimitGuard(new Reflector(), { checkRateLimit } as never));
    SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, {
      openapi: '3.0.0', info: { title: 'Rate limit test', version: '1.0' },
    }));
    await app.init();
  });
  beforeEach(() => { counters.clear(); checkRateLimit.mockClear(); });
  afterAll(async () => { await app?.close(); });

  it.each(['?next=/api/docs', '?next=/api/docs-json', '?next=%2Fapi%2Fdocs', ''])(
    'applies the same quota even when the query contains docs %s', async suffix => {
      const http = app.getHttpServer();
      await request(http).get('/api/rate-limit-test').expect(200);
      await request(http).get('/api/rate-limit-test' + suffix).expect(200);
      await request(http).get('/api/rate-limit-test' + suffix).expect(429);
      expect(new Set(checkRateLimit.mock.calls.map(([key]) => key)).size).toBe(1);
      expect(checkRateLimit).toHaveBeenCalledWith(expect.any(String), 2, 30);
    },
  );

  it('does not exempt a controller path containing the docs substring', async () => {
    for (const status of [200, 200, 429]) {
      await request(app.getHttpServer()).get('/api/rate-limit-test/api/docs-shadow').expect(status);
    }
    expect(checkRateLimit).toHaveBeenCalledTimes(3);
  });

  it('does not allow forged proxy headers to create a new quota on a direct connection', async () => {
    const http = app.getHttpServer();
    await request(http).get('/api/rate-limit-test')
      .set('X-Forwarded-For', '203.0.113.1').expect(200);
    await request(http).get('/api/rate-limit-test')
      .set('X-Forwarded-For', '203.0.113.2, 198.51.100.1').expect(200);
    await request(http).get('/api/rate-limit-test')
      .set('X-Forwarded-For', '203.0.113.3')
      .set('X-Real-IP', '203.0.113.4')
      .set('Forwarded', 'for=203.0.113.5').expect(429);
    const keys = checkRateLimit.mock.calls.map(([key]) => key);
    expect(new Set(keys).size).toBe(1);
    expect(keys[0]).not.toContain('203.0.113.');
  });

  it('uses the nearest untrusted client when Express trusts only the actual proxy', async () => {
    const express = app.getHttpAdapter().getInstance();
    express.set('trust proxy', 'loopback');
    try {
      for (const [header, status] of [
        ['203.0.113.1, 198.51.100.7', 200],
        ['203.0.113.2, 198.51.100.7', 200],
        ['203.0.113.3, 198.51.100.7', 429],
      ] as const) {
        await request(app.getHttpServer()).get('/api/rate-limit-test').set('X-Forwarded-For', header).expect(status);
      }
      expect(new Set(checkRateLimit.mock.calls.map(([key]) => key)).size).toBe(1);
      expect(checkRateLimit.mock.calls[0][0]).toContain('198.51.100.7');
      await request(app.getHttpServer()).get('/api/rate-limit-test')
        .set('X-Forwarded-For', '198.51.100.8').expect(200);
    } finally {
      express.set('trust proxy', false);
    }
  });

  it('preserves the default quota and HTTP 429 response', async () => {
    checkRateLimit.mockResolvedValueOnce(false);
    const response = await request(app.getHttpServer()).get('/api/rate-limit-test/default').expect(429);
    expect(response.body).toEqual(ErrorCode.TOO_MANY_REQUESTS);
    expect(checkRateLimit).toHaveBeenCalledWith(expect.any(String), 60, 60);
  });

  it('serves the real Swagger UI and JSON without consuming controller quota', async () => {
    await request(app.getHttpServer()).get('/api/docs/').expect(200);
    const response = await request(app.getHttpServer()).get('/api/docs-json').expect(200);
    expect(response.body.openapi).toBe('3.0.0');
    expect(checkRateLimit).not.toHaveBeenCalled();
  });
});
