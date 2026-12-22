import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { hash } from 'bcrypt';
import { decode } from 'jsonwebtoken';
import request from 'supertest';
import { MailService } from '../src/modules/mail/mail.service.js';
import { isolatedApp } from './helpers/isolated-app.js';

let fixture: Awaited<ReturnType<typeof isolatedApp>>;
const password = 'TestPassword123!';
const api = () => request(fixture.app.getHttpServer());

beforeAll(async () => {
  fixture = await isolatedApp();
  expect(fixture.db.name).toBe('QA_TEST_quality');
  expect(fixture.db.host).toBe('127.0.0.1');
}, 180000);

afterAll(async () => { await fixture?.close(); });

async function account(email: string, role = 'USER') {
  return fixture.db.model('User').create({
    email, displayName: 'QA Account', passwordHash: await hash(password, 4),
    role, status: 'ACTIVE', versionToken: 0,
  });
}

function login(email: string, input = password) {
  return api().post('/api/auth/login').send({ email, password: input });
}

it('auth lifecycle including session revocation and OTP reset', async () => {
  const email = 'auth-flow@example.test';
  await account(email);
  await login(email, 'WrongPassword').expect(400);
  const first = (await login(email).expect(200)).body.data;
  const tokens = fixture.db.collection('refresh_tokens');
  const payload = decode(first.refreshToken);
  if (!payload || typeof payload === 'string' || !payload.jti) throw new Error('Missing refresh token ID');
  const filter = { jti: payload.jti };
  expect(await tokens.findOne(filter)).toMatchObject({ revokedAt: null });

  const profile = () => api().get('/api/users/profile');
  await profile().expect(401);
  await profile().auth(first.accessToken, { type: 'bearer' }).expect(200);
  const refresh = () => api().post('/api/auth/refresh').send({ refreshToken: first.refreshToken });
  const second = (await refresh().expect(200)).body.data;
  expect((await tokens.findOne(filter))?.revokedAt).toBeInstanceOf(Date);
  await refresh().expect(401);
  await api().post('/api/auth/logout').auth(second.accessToken, { type: 'bearer' })
    .send({ refreshToken: second.refreshToken, allDevices: false }).expect(200);
  await profile().auth(second.accessToken, { type: 'bearer' }).expect(401);

  const session = (await login(email).expect(200)).body.data;
  await api().post('/api/auth/logout').auth(session.accessToken, { type: 'bearer' })
    .send({ allDevices: true }).expect(200);
  await profile().auth(session.accessToken, { type: 'bearer' }).expect(401);

  const mail = vi.mocked(fixture.app.get(MailService));
  await api().post('/api/auth/forgot-password').send({ email }).expect(200);
  const otp = mail.sendForgotPasswordOtp.mock.calls.at(-1)?.[2];
  expect(otp).toMatch(/^[0-9]{6}$/);
  const newPassword = 'ChangedPassword123!';
  const reset = (code?: string) => api().post('/api/auth/reset-password')
    .send({ email, otp: code, newPassword });
  await reset(otp === '111111' ? '222222' : '111111').expect(400);
  await reset(otp).expect(200);
  await login(email).expect(400);
  await login(email, newPassword).expect(200);
}, 30000);

it('author request lifecycle including approval and edit lock', async () => {
  const email = 'applicant@example.test';
  const admin = 'moderator@example.test';
  const user = await account(email);
  await account(admin, 'ADMIN');
  const token = async (address: string) => (await login(address).expect(200)).body.data.accessToken;
  const applicant = await token(email);
  const moderator = await token(admin);
  const path = '/api/users/author-request';
  const read = (access: string) => api().get(path).auth(access, { type: 'bearer' }).expect(200);
  await read(applicant);
  const created = await api().post(path).auth(applicant, { type: 'bearer' })
    .send({ penName: 'Bút Danh Test' }).expect(201);
  const id = created.body.data.request._id;
  expect((await read(applicant)).body.data.request._id).toBe(id);
  const penName = 'Bút Danh Cập Nhật';
  await api().put(path).auth(applicant, { type: 'bearer' }).send({
    penName, biography: 'Tiểu sử tác giả đã được cập nhật bổ sung',
    bankName: 'Techcombank', bankAccountNumber: '190367890123', bankAccountName: 'THANH VIEN TEST',
  }).expect(200);
  const queue = await api().get(path + 's?status=PENDING&page=1&limit=5')
    .auth(moderator, { type: 'bearer' }).expect(200);
  expect(queue.body.data.items).toContainEqual(expect.objectContaining({ _id: id }));
  await api().patch(path + 's/' + id + '/review').auth(moderator, { type: 'bearer' })
    .send({ status: 'APPROVED', adminNote: 'Hồ sơ đầy đủ' }).expect(200);
  expect((await fixture.db.model('User').findById(user._id))?.role).toBe('AUTHOR');
  expect(await fixture.db.collection('author_profiles').findOne({ userId: user._id })).toMatchObject({ penName });
  const author = await token(email);
  expect((await read(author)).body.data).toMatchObject({ isAuthor: true, canEdit: false });
  await api().put(path).auth(author, { type: 'bearer' }).send({ penName: 'Sửa Trộm' }).expect(400);
}, 30000);
