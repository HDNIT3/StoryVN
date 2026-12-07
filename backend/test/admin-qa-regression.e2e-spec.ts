import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Connection, type Model } from 'mongoose';
import { hash } from 'bcrypt';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { User, UserRole, UserStatus, type UserDocument } from '../src/modules/users/schemas/user.schema.js';
import { RedisService } from '../src/modules/redis/redis.service.js';
import { MailService } from '../src/modules/mail/mail.service.js';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter.js';

describe('QA regressions: real HTTP guards, queries and persistence', () => {
  let app: INestApplication;
  let replica: MongoMemoryReplSet;
  let db: Connection;
  const tokens: Record<string, string> = {};
  const users: Record<string, UserDocument> = {};
  beforeAll(async () => {
    replica = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.2.6' } });
    vi.stubEnv('MONGODB_URI', replica.getUri('QA_TEST_admin_regressions'));
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('GEMINI_API_KEY', '');
    vi.stubEnv('UPLOAD_CLOUD', 'false');
    vi.stubEnv('JWT_SECRET', 'QA_TEST_only_regression_secret');
    vi.stubEnv('JWT_REFRESH_SECRET', 'QA_TEST_only_refresh_secret');
    const { AppModule } = await import('../src/app.module.js');
    const cache = new Map<string, unknown>();
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(RedisService).useValue({
        get: async (key: string) => cache.get(key) ?? null,
        set: async (key: string, value: unknown) => { cache.set(key, value); },
        del: async (key: string) => cache.delete(key),
        checkRateLimit: async () => true,
      })
      .overrideProvider(MailService).useValue(Object.fromEntries(
        Object.getOwnPropertyNames(MailService.prototype)
          .filter(name => name !== 'constructor')
          .map(name => [name, vi.fn().mockResolvedValue(undefined)]),
      ))
      .compile();
    app = module.createNestApplication({ logger: false });
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
    db = app.get<Connection>(getConnectionToken());
    const userModel = app.get<Model<UserDocument>>(getModelToken(User.name));
    const passwordHash = await hash('QA_TEST_password_123!', 4);
    for (const role of [UserRole.ADMIN, UserRole.MANAGER, UserRole.USER, UserRole.AUTHOR, 'OTHER'] as const) {
      users[role] = await userModel.create({ email: `qa_test_${role.toLowerCase()}@example.invalid`, displayName: 'QA_TEST_' + role, passwordHash, role: role === 'OTHER' ? UserRole.USER : role, status: UserStatus.ACTIVE });
      const login = await request(app.getHttpServer()).post('/api/auth/login').send({ email: users[role].email, password: 'QA_TEST_password_123!' }).expect(200);
      tokens[role] = login.body.data.accessToken;
    }
    // Test fixtures only; production connections and external mail/cache are never used.
    await db.collection('transactions').insertOne({ userId: users.USER._id, orderCode: 'QA_TEST_PRIVATE_ORDER', status: 'SUCCESS', amount: 20000, coinAmount: 200, totalCoin: 200, bonusCoin: 0, createdAt: new Date() });
    await db.collection('author_requests').insertOne({ userId: users.OTHER._id, penName: 'QA_TEST_PEN', status: 'PENDING', bankName: 'QA_TEST_BANK', bankAccountNumber: 'QA_TEST_PRIVATE_BANK', bankAccountName: 'QA_TEST_PRIVATE_OWNER', createdAt: new Date() });
  }, 180000);
  afterAll(async () => { await app?.close(); await replica?.stop(); vi.unstubAllEnvs(); });
  const get = (role: string, url: string) => request(app.getHttpServer()).get('/api' + url).set('Authorization', 'Bearer ' + tokens[role]);

  it.each(['/admin/dashboard/financial-summary', '/admin/dashboard/overview', '/payments/admin/transactions'])('only Admin can read global finance %s', async url => {
    await get('ADMIN', url).expect(200);
    await get('MANAGER', url).expect(403);
  });
  it('preserves Manager content statistics access', async () => { await get('MANAGER', '/admin/dashboard/content').expect(200); });
  it('requires authentication and transaction ownership (Admin may inspect)', async () => {
    const url = '/payments/transactions/QA_TEST_PRIVATE_ORDER';
    await request(app.getHttpServer()).get('/api' + url).expect(401);
    await get('OTHER', url).expect(404);
    await get('MANAGER', url).expect(404);
    await get('USER', url).expect(200);
    await get('ADMIN', url).expect(200);
  });
  it('excludes bank fields and bank-based search for Manager author reviews', async () => {
    const admin = await get('ADMIN', '/users/author-requests').expect(200);
    expect(admin.body.data.items[0].bankAccountNumber).toBe('QA_TEST_PRIVATE_BANK');
    const manager = await get('MANAGER', '/users/author-requests').expect(200);
    expect(JSON.stringify(manager.body)).not.toContain('QA_TEST_PRIVATE_BANK');
    expect(JSON.stringify(manager.body)).not.toContain('QA_TEST_PRIVATE_OWNER');
    const inferred = await get('MANAGER', '/users/author-requests?search=QA_TEST_PRIVATE_BANK').expect(200);
    expect(inferred.body.data.items).toHaveLength(0);
  });
  it.each(['/admin/users', '/admin/stories', '/admin/chapters', '/coin-packages/admin', '/payments/admin/transactions', '/categories', '/tags', '/admin/comments', '/admin/ratings', '/wallet/admin'])('handles literal regex characters in %s', async url => {
    await get('ADMIN', url + '?search=%5B').expect(200);
  });
  it.each(['/categories', '/tags'])('rejects whitespace name in %s', async url => {
    await request(app.getHttpServer()).post('/api' + url).set('Authorization', 'Bearer ' + tokens.ADMIN).send({ name: '   ' }).expect(400);
  });

  it.each(['USER', 'MANAGER', 'ADMIN'])('rejects changing an author to %s without changing their account or sessions', async role => {
    const filter = { _id: users.AUTHOR._id };
    const before = await db.collection('users').findOne(filter);
    const sessionsBefore = await db.collection('refresh_tokens').find({ userId: users.AUTHOR._id }).toArray();
    const result = await request(app.getHttpServer())
      .patch(`/api/admin/users/${String(users.AUTHOR._id)}/role`)
      .set('Authorization', 'Bearer ' + tokens.ADMIN)
      .send({ role }).expect(400);
    expect(result.body.error).toBe('CANNOT_CHANGE_AUTHOR_ROLE');
    expect(await db.collection('users').findOne(filter)).toEqual(before);
    expect(await db.collection('refresh_tokens').find({ userId: users.AUTHOR._id }).toArray()).toEqual(sessionsBefore);
  });

  it.each(['USER', 'MANAGER', 'AUTHOR'])('requires the separate approval flow instead of assigning AUTHOR to %s', async target => {
    const before = await db.collection('users').findOne({ _id: users[target]._id });
    await request(app.getHttpServer())
      .patch(`/api/admin/users/${String(users[target]._id)}/role`)
      .set('Authorization', 'Bearer ' + tokens.ADMIN)
      .send({ role: 'AUTHOR' }).expect(400);
    expect(await db.collection('users').findOne({ _id: users[target]._id })).toEqual(before);
  });

  it.each(['USER', 'MANAGER', 'AUTHOR'])('preserves the Admin-only role-change permission for %s', async actor => {
    await request(app.getHttpServer())
      .patch(`/api/admin/users/${String(users.OTHER._id)}/role`)
      .set('Authorization', 'Bearer ' + tokens[actor])
      .send({ role: 'MANAGER' }).expect(403);
  });

  it('preserves Admin changing USER to MANAGER and back, including manager profile activation', async () => {
    const userModel = app.get<Model<UserDocument>>(getModelToken(User.name));
    const target = await userModel.create({ email: 'qa_test_role_changes@example.invalid', displayName: 'QA_TEST_role_changes', role: UserRole.USER, status: UserStatus.ACTIVE });
    const change = (role: string) => request(app.getHttpServer())
      .patch(`/api/admin/users/${String(target._id)}/role`)
      .set('Authorization', 'Bearer ' + tokens.ADMIN).send({ role });
    await change('MANAGER').expect(200);
    expect((await db.collection('users').findOne({ _id: target._id }))?.role).toBe('MANAGER');
    expect((await db.collection('manager_profiles').findOne({ userId: target._id }))?.status).toBe('ACTIVE');
    await change('USER').expect(200);
    expect((await db.collection('users').findOne({ _id: target._id }))?.role).toBe('USER');
    expect((await db.collection('manager_profiles').findOne({ userId: target._id }))?.status).toBe('INACTIVE');
  });

  it('still prevents an Admin from changing their own role', async () => {
    await request(app.getHttpServer())
      .patch(`/api/admin/users/${String(users.ADMIN._id)}/role`)
      .set('Authorization', 'Bearer ' + tokens.ADMIN)
      .send({ role: 'MANAGER' }).expect(400);
    expect((await db.collection('users').findOne({ _id: users.ADMIN._id }))?.role).toBe('ADMIN');
  });
});
