import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Connection, type Model } from 'mongoose';
import { hash } from 'bcrypt';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { User, UserRole, UserStatus, type UserDocument } from '../src/modules/users/schemas/user.schema.js';
import { RedisService } from '../src/modules/redis/redis.service.js';
import { MailService } from '../src/modules/mail/mail.service.js';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter.js';
import { UploadService } from '../src/modules/upload/upload.service.js';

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

  const searchPath = '/admin/dashboard/content/authors';
  it('allows staff to find pending applicants without exposing private data', async () => {
    for (const role of [UserRole.ADMIN, UserRole.MANAGER]) {
      const response = await get(role, searchPath + '?q=qa_test_pen&maxStories=0&page=1&sort=views&direction=asc').expect(200);
      expect(response.body.data.items).toEqual([{
        _id: users.OTHER._id.toString(), displayName: 'QA_TEST_OTHER', penName: 'QA_TEST_PEN',
        name: 'QA_TEST_OTHER - QA_TEST_PEN', stories: 0, chapters: 0, views: 0,
      }]);
    }
  });
  it('rejects anonymous and non-staff author searches', async () => {
    await request(app.getHttpServer()).get('/api' + searchPath).expect(401);
    for (const role of [UserRole.USER, UserRole.AUTHOR]) await get(role, searchPath).expect(403);
  });
  it.each(['minStories=-1', 'maxViews=1.5', 'page=0', 'minViews=10&maxViews=9',
    'sort=email', 'direction=x', 'minChapters=', 'maxStories=1&maxStories=2',
    'startDate=2026-01-02', 'q=' + 'a'.repeat(101), 'authorId=invalid',
  ])('rejects invalid author lookup %s', async query => {
    await get(UserRole.ADMIN, searchPath + '?' + query).expect(400);
  });

  async function personalAuthorFixture(role: UserRole, withProfile: boolean) {
    const userId = users[role]._id;
    if (withProfile) await db.model('AuthorProfile').create({ userId, penName: 'QA_TEST_PERSONAL_' + role,
      slug: 'qa-test-personal-' + role.toLowerCase(), bankName: 'QA_TEST_BANK',
      bankAccountNumber: '0012345678', bankAccountName: 'QA_TEST_OWNER' });
    const story = await db.model('Story').create({ authorId: userId, title: 'QA_TEST personal story',
      slug: 'qa-test-personal-' + randomUUID(), status: 'PUBLISHED' });
    const chapter = await db.model('Chapter').create({ storyId: story._id, chapterNumber: 1,
      title: 'QA_TEST personal chapter', content: '<p>QA_TEST</p>', status: 'PUBLISHED', isFree: false, coinPrice: 3000 });
    await db.model('ChapterUnlock').create({ userId: users.USER._id, chapterId: chapter._id, coinPrice: 3000 });
    return { userId, story };
  }

  it.each([false, true])('denies all 12 personal author APIs to Manager (legacy profile=%s), without touching data', async legacy => {
    const fixture = await personalAuthorFixture(UserRole.MANAGER, legacy);
    const withdrawal = await db.model('WithdrawalRequest').create({ authorId: fixture.userId, coinAmount: 3000,
      exchangeRate: 100, payoutPercent: 70, amount: 210000, bankName: 'QA_TEST_BANK', bankAccountNumber: 'QA_TEST_ACCOUNT',
      bankAccountName: 'QA_TEST_OWNER', status: 'PENDING', idempotencyKey: randomUUID() });
    const profileBefore = await db.collection('author_profiles').findOne({ userId: fixture.userId });
    const withdrawalBefore = await db.collection('withdrawal_requests').findOne({ _id: withdrawal._id });
    const accountBefore = await db.collection('users').findOne({ _id: fixture.userId });
    const cases: Array<[string, string, Record<string, string>?]> = [
      ['get', '/users/author-profile'], ['put', '/users/author-profile', { biography: 'QA_TEST forbidden edit' }],
      ['get', '/authors/me/analytics'], ['get', `/authors/me/stories/${String(fixture.story._id)}/analytics`],
      ['get', '/authors/me/overview'], ['get', '/authors/me/revenue-history'],
      ['get', '/authors/me/earnings'], ['get', '/authors/me/earnings/history'], ['get', '/authors/me/withdrawals'],
      ['post', '/authors/me/withdrawals', { idempotencyKey: randomUUID() }],
      ['get', `/authors/me/withdrawals/${String(withdrawal._id)}`],
      ['post', `/authors/me/withdrawals/${String(withdrawal._id)}/cancel`, {}],
    ];
    for (const [method, url, body] of cases) {
      let call = method === 'get' ? request(app.getHttpServer()).get('/api' + url)
        : method === 'put' ? request(app.getHttpServer()).put('/api' + url) : request(app.getHttpServer()).post('/api' + url);
      call = call.set('Authorization', 'Bearer ' + tokens.MANAGER);
      if (body) call = call.send(body);
      await call.expect(403);
    }
    expect(await db.collection('author_profiles').findOne({ userId: fixture.userId })).toEqual(profileBefore);
    expect(await db.collection('withdrawal_requests').findOne({ _id: withdrawal._id })).toEqual(withdrawalBefore);
    expect(await db.collection('users').findOne({ _id: fixture.userId })).toEqual(accountBefore);
    await db.collection('withdrawal_requests').deleteOne({ _id: withdrawal._id });
  });

  it.each([UserRole.AUTHOR, UserRole.ADMIN])('preserves all 12 personal author APIs for %s', async role => {
    const fixture = await personalAuthorFixture(role, true);
    await get(role, '/users/author-profile').expect(200);
    await request(app.getHttpServer()).put('/api/users/author-profile').set('Authorization', 'Bearer ' + tokens[role])
      .send({ biography: 'QA_TEST allowed edit' }).expect(200);
    for (const url of ['/authors/me/analytics', `/authors/me/stories/${String(fixture.story._id)}/analytics`,
      '/authors/me/overview', '/authors/me/revenue-history', '/authors/me/earnings', '/authors/me/earnings/history']) {
      await get(role, url).expect(200);
    }
    const created = await request(app.getHttpServer()).post('/api/authors/me/withdrawals')
      .set('Authorization', 'Bearer ' + tokens[role]).send({ idempotencyKey: randomUUID() }).expect(201);
    const id = created.body.data._id;
    await get(role, '/authors/me/withdrawals').expect(200);
    await get(role, `/authors/me/withdrawals/${id}`).expect(200);
    await request(app.getHttpServer()).post(`/api/authors/me/withdrawals/${id}/cancel`)
      .set('Authorization', 'Bearer ' + tokens[role]).send({}).expect(201);
  });

  it.each(['/admin/dashboard/financial-summary', '/admin/dashboard/overview', '/payments/admin/transactions'])('only Admin can read global finance %s', async url => {
    await get('ADMIN', url).expect(200);
    await get('MANAGER', url).expect(403);
  });
  it('preserves Manager content statistics access', async () => { expect((await get('MANAGER', '/admin/dashboard/content').expect(200)).body.data).toBeDefined(); });
  it('counts each chapter needing review once, including pending edits of published chapters', async () => {
    const author = await db.model('User').create({ email: 'qa_test_pending_edits@example.invalid',
      displayName: 'QA_TEST_PENDING_EDITS', role: 'AUTHOR', status: 'ACTIVE' });
    const story = await db.model('Story').create({ authorId: author._id, title: 'QA_TEST pending edits',
      slug: 'qa-test-pending-edits-' + randomUUID(), status: 'PUBLISHED' });
    const revision = (status: string) => ({ status, snapshot: { title: 'QA_TEST revision', content: '<p>QA_TEST revision</p>' } });
    const chapters = await db.model('Chapter').create([
      { storyId: story._id, chapterNumber: 1, title: 'QA_TEST new pending', content: '<p>QA_TEST</p>',
        status: 'PENDING_REVIEW', revisions: [revision('PENDING_REVIEW')] },
      { storyId: story._id, chapterNumber: 2, title: 'QA_TEST published pending edit', content: '<p>QA_TEST</p>',
        status: 'PUBLISHED', revisions: [revision('PENDING_REVIEW'), revision('PENDING_REVIEW')] },
      { storyId: story._id, chapterNumber: 3, title: 'QA_TEST approved edit', content: '<p>QA_TEST</p>',
        status: 'PUBLISHED', revisions: [revision('APPROVED')] },
      { storyId: story._id, chapterNumber: 4, title: 'QA_TEST rejected edit', content: '<p>QA_TEST</p>',
        status: 'PUBLISHED', revisions: [revision('REJECTED')] },
    ]);
    await db.collection('chapters').updateOne({ _id: chapters[1]._id }, { $set: { createdAt: new Date('2020-01-01') } });
    const counts = (await get('MANAGER', `/admin/chapters/counts?storyId=${String(story._id)}`).expect(200)).body.data;
    expect(counts.pending).toBe(2);
    for (const role of ['MANAGER', 'ADMIN']) {
      const data = (await get(role, `/admin/dashboard/content?authorId=${String(author._id)}`).expect(200)).body.data;
      expect(data.pending.chapters).toBe(counts.pending);
      expect(data.counts.chapters).toBe(4);
      expect(data.chapterStatuses).toEqual({ PENDING_REVIEW: 1, PUBLISHED: 3 });
      expect(data.stories[0].pendingChapters).toBe(2);
      expect(data.urgentQueue.chapters.map((item: { _id: string }) => item._id).sort())
        .toEqual([String(chapters[0]._id), String(chapters[1]._id)].sort());
      const bounded = (await get(role, `/admin/dashboard/content?authorId=${String(author._id)}&days=14`).expect(200)).body.data;
      expect(bounded.pending.chapters).toBe(1);
    }
  });
  it('serves matching non-financial charts to Manager and Admin while finance stays restricted', async () => {
    const genre = await db.collection('genres').insertOne({ name: 'QA_TEST chart genre' });
    const story = await db.model('Story').create({ authorId: users.AUTHOR._id, title: 'QA_TEST charts',
      slug: 'qa-test-charts-' + randomUUID(), status: 'PUBLISHED', genreIds: [genre.insertedId] });
    const now = new Date();
    await db.collection('story_ratings').insertMany([
      { storyId: story._id, userId: users.USER._id, rating: 5, status: 'VISIBLE', createdAt: now },
      { storyId: story._id, userId: users.OTHER._id, rating: 2, status: 'HIDDEN', createdAt: now },
      { storyId: story._id, userId: users.ADMIN._id, rating: 1, status: 'VISIBLE', createdAt: new Date(now.getTime() - 30 * 86400000) },
    ]);
    const overview = (await get('ADMIN', '/admin/dashboard/overview?days=14').expect(200)).body.data;
    for (const role of ['ADMIN', 'MANAGER']) {
      const data = (await get(role, '/admin/dashboard/content?days=14').expect(200)).body.data;
      expect(data.ratings).toEqual(overview.charts.ratings);
      expect(data.ratings[5]).toBeGreaterThan(0);
      expect(data.ratings[2]).toBeGreaterThan(0);
      expect(data.ratings[1]).toBe(0);
      expect(data.categories).toEqual(expect.arrayContaining(overview.charts.categories));
      expect(data).not.toHaveProperty('kpi.revenue');
      expect(data).not.toHaveProperty('recentTransactions');
    }
    await get('MANAGER', '/admin/dashboard/overview').expect(403);
    await get('MANAGER', '/admin/dashboard/financial-summary').expect(403);
    await get('USER', '/admin/dashboard/content').expect(403);
    await get('AUTHOR', '/admin/dashboard/content').expect(403);
  });
  it('hides disabled public package details while preserving Admin management and historical transactions', async () => {
    const pkg = await db.model('CoinPackage').create({ name: 'QA_TEST_Q16', price: 20000, coinAmount: 200, totalCoin: 200 });
    const id = String(pkg._id);
    const url = `/coin-packages/${id}`;
    const adminUrl = `/coin-packages/admin/${id}`;
    const orderCode = 'QA_TEST_Q16_HISTORY';
    await db.collection('transactions').insertOne({ userId: users.USER._id, packageId: pkg._id, orderCode,
      status: 'SUCCESS', amount: 20000, coinAmount: 200, bonusCoin: 0, totalCoin: 200,
      createdAt: new Date(), updatedAt: new Date() });
    const transactionBefore = await db.collection('transactions').findOne({ orderCode });
    await request(app.getHttpServer()).get('/api' + url).expect(200);
    const disable = await request(app.getHttpServer()).patch('/api' + url + '/toggle-status')
      .set('Authorization', 'Bearer ' + tokens.ADMIN).send({}).expect(200);
    expect(disable.body.data.isActive).toBe(false);
    await request(app.getHttpServer()).get('/api' + url).expect(404);
    for (const role of ['USER', 'AUTHOR', 'MANAGER', 'ADMIN']) await get(role, url).expect(404);
    const list = await request(app.getHttpServer()).get('/api/coin-packages').expect(200);
    expect(list.body.data.some((item: { _id: string }) => item._id === id)).toBe(false);
    await request(app.getHttpServer()).get('/api' + adminUrl).expect(401);
    for (const role of ['USER', 'AUTHOR', 'MANAGER']) await get(role, adminUrl).expect(403);
    const detail = await get('ADMIN', adminUrl).expect(200);
    expect(detail.body.data._id).toBe(id);
    expect(detail.body.data.isActive).toBe(false);
    const adminList = await get('ADMIN', '/coin-packages/admin?isActive=false').expect(200);
    expect(adminList.body.data.items.some((item: { _id: string }) => item._id === id)).toBe(true);
    await request(app.getHttpServer()).patch('/api' + url).set('Authorization', 'Bearer ' + tokens.ADMIN)
      .send({ description: 'QA_TEST disabled package remains editable' }).expect(200);
    await request(app.getHttpServer()).post('/api/payments/vnpay-create').set('Authorization', 'Bearer ' + tokens.USER)
      .send({ packageId: id }).expect(400);
    const history = await get('USER', '/payments/transactions').expect(200);
    expect(history.body.data.items.find((item: { orderCode: string }) => item.orderCode === orderCode)?.packageName).toBe('QA_TEST_Q16');
    const transaction = await get('USER', '/payments/transactions/' + orderCode).expect(200);
    expect(transaction.body.data.packageName).toBe('QA_TEST_Q16');
    expect(transaction.body.data.status).toBe('SUCCESS');
    expect(await db.collection('transactions').findOne({ orderCode })).toEqual(transactionBefore);
    await request(app.getHttpServer()).delete('/api' + url).set('Authorization', 'Bearer ' + tokens.ADMIN).expect(400);
    await request(app.getHttpServer()).patch('/api' + url + '/toggle-status')
      .set('Authorization', 'Bearer ' + tokens.ADMIN).send({}).expect(200);
    await request(app.getHttpServer()).get('/api' + url).expect(200);
    expect(await db.collection('transactions').findOne({ orderCode })).toEqual(transactionBefore);
  });
  it('validates public/Admin package detail IDs and preserves the economics route', async () => {
    for (const prefix of ['/coin-packages/', '/coin-packages/admin/']) {
      await get('ADMIN', prefix + 'invalid').expect(400);
      await get('ADMIN', prefix + '507f1f77bcf86cd799439077').expect(404);
    }
    const economics = await get('ADMIN', '/coin-packages/admin/economics').expect(200);
    expect(economics.body.data).toBeDefined();
  });
  it.each(['MANAGER', 'USER', 'AUTHOR'])('denies global wallets and adjustments to %s without changing balance', async role => {
    const wallet = { userId: users.OTHER._id };
    const before = await db.collection('wallets').findOne(wallet);
    await get(role, '/wallet/admin').expect(403);
    for (const direction of ['CREDIT', 'DEBIT']) {
      await request(app.getHttpServer()).post(`/api/wallet/admin/${String(users.OTHER._id)}/adjust`)
        .set('Authorization', 'Bearer ' + tokens[role]).send({ direction, amount: 1 }).expect(403);
    }
    expect(await db.collection('wallets').findOne(wallet)).toEqual(before);
    await get(role, '/wallet').expect(200);
  });
  it('preserves Admin wallet listing and credit/debit, and requires authentication', async () => {
    const path = `/api/wallet/admin/${String(users.OTHER._id)}/adjust`;
    await request(app.getHttpServer()).get('/api/wallet/admin').expect(401);
    await request(app.getHttpServer()).post(path).send({ direction: 'CREDIT', amount: 1 }).expect(401);
    await get('ADMIN', '/wallet/admin').expect(200);
    const before = await get('OTHER', '/wallet').expect(200);
    for (const direction of ['CREDIT', 'DEBIT']) {
      await request(app.getHttpServer()).post(path).set('Authorization', 'Bearer ' + tokens.ADMIN)
        .send({ direction, amount: 1 }).expect(200);
      const balance = await get('OTHER', '/wallet').expect(200);
      expect(balance.body.data.balance).toBe(before.body.data.balance + (direction === 'CREDIT' ? 1 : 0));
    }
  });
  it('restricts the full media library to Admin, preserving authenticated personal uploads', async () => {
    await request(app.getHttpServer()).get('/api/upload/media').expect(401);
    await get('ADMIN', '/upload/media?source=local').expect(200);
    const upload = vi.spyOn(app.get(UploadService), 'uploadImage').mockResolvedValue({
      url: '/QA_TEST_avatar.png', path: '/QA_TEST_avatar.png', originalName: 'qa.png', size: 1,
      mimeType: 'image/png', storage: 'local',
    });
    try {
      for (const role of ['MANAGER', 'USER', 'AUTHOR']) {
        await get(role, '/upload/media').expect(403);
        await request(app.getHttpServer()).post('/api/upload/image?folder=avatars')
          .set('Authorization', 'Bearer ' + tokens[role])
          .attach('file', Buffer.from([0]), { filename: 'qa.png', contentType: 'image/png' }).expect(201);
      }
      expect(upload).toHaveBeenCalledTimes(3);
      await request(app.getHttpServer()).post('/api/upload/image').expect(401);
    } finally { upload.mockRestore(); }
  });
  it('preserves Manager withdrawal list access', async () => { expect((await get('MANAGER', '/admin/withdrawals').expect(200)).body.data).toBeDefined(); });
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
  it.each(['ADMIN', 'MANAGER'])('finds author applications by email and display name for %s', async role => {
    for (const keyword of ['qa_test_other@example.invalid', 'QA_TEST_OTHER']) {
      const result = await get(role, '/users/author-requests?search=' + encodeURIComponent(keyword)).expect(200);
      expect(result.body.data.items.map((item: { penName: string }) => item.penName)).toEqual(['QA_TEST_PEN']);
    }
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

  it('preserves role changes and Manager access without creating a manager profile', async () => {
    const userModel = app.get<Model<UserDocument>>(getModelToken(User.name));
    const target = await userModel.create({ email: 'qa_test_role_changes@example.invalid', displayName: 'QA_TEST_role_changes', passwordHash: await hash('QA_TEST_password_123!', 4), role: UserRole.USER, status: UserStatus.ACTIVE });
    const change = (role: string) => request(app.getHttpServer())
      .patch(`/api/admin/users/${String(target._id)}/role`)
      .set('Authorization', 'Bearer ' + tokens.ADMIN).send({ role });
    await change('MANAGER').expect(200);
    expect((await db.collection('users').findOne({ _id: target._id }))?.role).toBe('MANAGER');
    const detail = await get('ADMIN', `/admin/users/${String(target._id)}`).expect(200);
    expect(detail.body.data.user.role).toBe('MANAGER');
    expect(detail.body.data).not.toHaveProperty('managerProfile');
    const login = await request(app.getHttpServer()).post('/api/auth/login')
      .send({ email: target.email, password: 'QA_TEST_password_123!' }).expect(200);
    await request(app.getHttpServer()).get('/api/admin/dashboard/content')
      .set('Authorization', 'Bearer ' + login.body.data.accessToken).expect(200);
    await change('USER').expect(200);
    await request(app.getHttpServer()).get('/api/admin/dashboard/content')
      .set('Authorization', 'Bearer ' + login.body.data.accessToken).expect(401);
    expect((await db.collection('users').findOne({ _id: target._id }))?.role).toBe('USER');
    expect(await db.db!.listCollections({ name: 'manager_profiles' }).toArray()).toHaveLength(0);
  });

  it('does not read, rewrite or delete legacy manager profiles when changing roles', async () => {
    const collection = db.collection('manager_profiles');
    const profile = { userId: users.OTHER._id, genreIds: [], status: 'INACTIVE', marker: 'QA_TEST_LEGACY' };
    const { insertedId } = await collection.insertOne(profile);
    const before = await collection.findOne({ _id: insertedId });
    for (const role of ['MANAGER', 'USER']) {
      await request(app.getHttpServer()).patch(`/api/admin/users/${String(users.OTHER._id)}/role`)
        .set('Authorization', 'Bearer ' + tokens.ADMIN).send({ role }).expect(200);
      const detail = await get('ADMIN', `/admin/users/${String(users.OTHER._id)}`).expect(200);
      expect(detail.body.data.user.role).toBe(role);
      expect(detail.body.data).not.toHaveProperty('managerProfile');
      expect(await collection.findOne({ _id: insertedId })).toEqual(before);
    }
  });

  it('still prevents an Admin from changing their own role', async () => {
    await request(app.getHttpServer())
      .patch(`/api/admin/users/${String(users.ADMIN._id)}/role`)
      .set('Authorization', 'Bearer ' + tokens.ADMIN)
      .send({ role: 'MANAGER' }).expect(400);
    expect((await db.collection('users').findOne({ _id: users.ADMIN._id }))?.role).toBe('ADMIN');
  });

  it('preserves Manager author review, story/chapter moderation and payout processing', async () => {
    const applicant = await db.model('User').create({ email: 'qa_test_manager_review@example.invalid',
      displayName: 'QA_TEST_MANAGER_REVIEW', role: 'USER', status: 'ACTIVE' });
    const application = await db.model('AuthorRequest').create({ userId: applicant._id,
      penName: 'QA_TEST_MANAGER_REVIEW', bankName: 'QA_TEST_BANK', bankAccountNumber: 'QA_TEST_ACCOUNT',
      bankAccountName: 'QA_TEST_OWNER', status: 'PENDING' });
    const review = await request(app.getHttpServer()).patch(`/api/users/author-requests/${String(application._id)}/review`)
      .set('Authorization', 'Bearer ' + tokens.MANAGER).send({ status: 'APPROVED' }).expect(200);
    expect(review.body.data.request).not.toHaveProperty('bankAccountNumber');
    expect((await db.collection('users').findOne({ _id: applicant._id }))?.role).toBe('AUTHOR');
    const story = await db.model('Story').create({ authorId: applicant._id, title: 'QA_TEST moderation preserved',
      slug: 'qa-test-moderation-preserved', status: 'PENDING_REVIEW' });
    const chapter = await db.model('Chapter').create({ storyId: story._id, chapterNumber: 1,
      title: 'QA_TEST moderation preserved', content: '<p>QA_TEST</p>', status: 'PENDING_REVIEW' });
    for (const [module, id] of [['stories', story._id], ['chapters', chapter._id]]) {
      await request(app.getHttpServer()).patch(`/api/admin/${module}/${String(id)}/approve`)
        .set('Authorization', 'Bearer ' + tokens.MANAGER).send({}).expect(200);
    }
    const withdrawal = await db.model('WithdrawalRequest').create({ authorId: applicant._id, coinAmount: 3000,
      exchangeRate: 100, payoutPercent: 70, amount: 210000, bankName: 'QA_TEST_BANK', bankAccountNumber: 'QA_TEST_ACCOUNT',
      bankAccountName: 'QA_TEST_OWNER', status: 'PENDING', idempotencyKey: randomUUID() });
    const url = `/admin/withdrawals/${String(withdrawal._id)}`;
    const detail = await get('MANAGER', url).expect(200);
    expect(detail.body.data.bankAccountNumber).toBe('QA_TEST_ACCOUNT');
    for (const [action, body] of [['process', {}], ['notes', { note: 'QA_TEST payout note' }],
      ['complete', { transactionCode: 'QA_TEST_MANAGER_PAYOUT' }]] as const) {
      await request(app.getHttpServer()).post('/api' + url + '/' + action)
        .set('Authorization', 'Bearer ' + tokens.MANAGER).send(body).expect(201);
    }
    expect((await get('MANAGER', url).expect(200)).body.data.status).toBe('COMPLETED');
  });
});
