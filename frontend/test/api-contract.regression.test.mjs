import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source = ts.transpileModule(fs.readFileSync(new URL('../lib/api.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const plain = value => JSON.parse(JSON.stringify(value));
const token = (subject, version = 0) => `header.${Buffer.from(JSON.stringify({ sub: subject, exp: 9999999999, version })).toString('base64url')}.signature`;
function setup(fetchImpl, { access = null, refresh = null, browser = true } = {}) {
  const state = { access, refresh, clears: 0, saves: 0, events: [], toasts: [], fetches: [] };
  const tokens = {
    getStoredAccessToken: () => state.access, getStoredRefreshToken: () => state.refresh,
    decodeJwtPayloadClient: value => { try { return JSON.parse(Buffer.from(value.split('.')[1], 'base64url').toString()); } catch { return null; } },
    isJwtExpired: value => !value, clearTokens: () => { state.clears++; state.access = null; state.refresh = null; },
    saveTokens: (access, refresh) => { state.saves++; state.access = access; state.refresh = refresh; }, syncSessionCookies: () => {},
  };
  const isolated = { exports: {} };
  vm.runInNewContext(source, {
    module: isolated, exports: isolated.exports, process: { env: { NEXT_PUBLIC_API_URL: 'https://qa.invalid/api/' } },
    require: name => name === './auth-tokens' ? tokens : { toast: { error: message => state.toasts.push(message) } },
    fetch: (url, options) => { state.fetches.push({ url, options }); return fetchImpl(url, options); }, Error, FormData, URL, navigator: {},
    ...(browser ? { window: { dispatchEvent: event => state.events.push(event.type) } } : {}),
    CustomEvent: class { constructor(type) { this.type = type; } },
  });
  return { ...isolated.exports, state };
}
const json = (status, data, statusText = '') => new Response(JSON.stringify(data), { status, statusText, headers: { 'Content-Type': 'application/json' } });

test('API methods preserve URLs, JSON/FormData bodies, headers, option forwarding and return values', async () => {
  const f = setup(async () => json(200, { success: true, data: 'QA' }), { access: token('A') });
  for (const method of ['get', 'delete']) assert.equal((await f.api[method]('/resource?q=qa', { cache: 'no-store', headers: { Authorization: 'custom', 'X-QA': '1' }, skipAuthLogout: true })).success, true);
  for (const method of ['post', 'put', 'patch']) for (const body of [undefined, null, { name: 'Độc giả QA' }]) await f.api[method]('resource', body);
  const form = new FormData(); form.set('qa', 'content');
  await f.api.upload('/upload', form, { headers: { 'X-QA': 'upload' } });
  await f.api.get('https://other.invalid/qa');
  assert.equal(f.state.fetches[0].url, 'https://qa.invalid/api/resource?q=qa');
  assert.deepEqual(plain(f.state.fetches[0].options), { method: 'GET', cache: 'no-store', headers: { 'Content-Type': 'application/json', Authorization: 'custom', 'X-QA': '1' } });
  for (const [index, method] of ['POST', 'PUT', 'PATCH'].entries()) for (const [bodyIndex, expected] of [undefined, 'null', '{"name":"Độc giả QA"}'].entries()) {
    const call = f.state.fetches[2 + index * 3 + bodyIndex];
    assert.equal(call.options.method, method); assert.equal(call.options.body, expected);
    assert.equal(call.options.headers.Authorization, `Bearer ${token('A')}`);
  }
  assert.equal(f.state.fetches[11].options.body, form);
  assert.equal('Content-Type' in f.state.fetches[11].options.headers, false);
  assert.equal(f.state.fetches[12].url, 'https://other.invalid/qa');
});

test('API error decoding preserves messages, arrays, gateway defaults, text and null-body behavior', async () => {
  const actual = {};
  for (const status of [400, 401, 403, 404, 500, 502, 503, 504]) for (const [index, body] of [{ message: 'QA message' }, { error: 'QA error' }, { message: ['First', 'Second'] }, {}, { message: 'Failed to fetch' }, null].entries()) {
    const f = setup(async () => json(status, body, 'QA status'));
    await assert.rejects(f.api.get('/resource'), error => {
      if (body === null) assert.equal(error.name, 'TypeError');
      actual[`${status}/${index}`] = error instanceof Error ? { name: error.name, message: error.message } : plain(error);
      return true;
    });
    assert.equal(f.state.fetches.length, 1); assert.equal(f.state.clears, 0);
  }
  const fixture = new URL('./fixtures/api-errors.json', import.meta.url);
  if (process.env.QUALITY_CAPTURE_API_CONTRACT === '1') { assert.equal(fs.existsSync(fixture), false, 'Original API errors cannot be overwritten'); fs.writeFileSync(fixture, JSON.stringify(actual, null, 2)); }
  assert.deepEqual(actual, JSON.parse(fs.readFileSync(fixture, 'utf8')));
  const text = setup(async () => new Response('QA plain text', { status: 200 }));
  assert.equal(await text.api.get('/text'), 'QA plain text');
  const badText = setup(async () => new Response('private error', { status: 400, statusText: 'QA status' }));
  await assert.rejects(badText.api.get('/text'), { message: 'QA status', statusCode: 400 });
});

test('network failures preserve abort identity and toast behavior in browser/server contexts', async () => {
  for (const browser of [false, true]) {
    const abort = new Error('cancelled'); abort.name = 'AbortError';
    const cancelled = setup(async () => { throw abort; }, { browser });
    await assert.rejects(cancelled.api.get('/qa'), error => error === abort);
    assert.deepEqual(cancelled.state.toasts, []);
    const offline = setup(async () => { throw new Error('QA offline'); }, { browser });
    await assert.rejects(offline.api.get('/qa'), { message: 'Website chưa hoạt động vui lòng chờ', statusCode: 0, error: 'QA offline' });
    assert.deepEqual(offline.state.toasts, browser ? ['Website chưa hoạt động vui lòng chờ'] : []);
  }
});

test('credential endpoints in relative/absolute forms never refresh or clear sessions after 401', async () => {
  for (const path of ['/auth/login', 'auth/register', '/api/auth/google', '/auth/verify-register?qa=1', '/auth/resend-register-otp', '/auth/refresh', '/auth/logout', '/auth/forgot-password', '/auth/verify-password-otp', '/auth/reset-password', 'https://qa.invalid/api/auth/login?qa=1', '/auth/login/extra']) {
    const f = setup(async () => json(401, { message: 'QA invalid credentials' }), { access: token('A'), refresh: 'refresh-A' });
    await assert.rejects(f.api.post(path, {}), { statusCode: 401, message: 'QA invalid credentials' });
    assert.equal(f.state.fetches.length, 1); assert.equal(f.state.clears, 0); assert.deepEqual(f.state.events, []);
  }
});

test('transient refresh failures keep tokens and produce 503 without logout', async () => {
  for (const failure of ['http-500', 'missing-tokens', 'network']) {
    const f = setup(async url => {
      if (!url.includes('/auth/refresh')) return json(401, {});
      if (failure === 'network') throw new Error('offline');
      return json(failure === 'http-500' ? 500 : 200, {});
    }, { access: token('A'), refresh: 'refresh-A' });
    // Force refresh even when the same stored token would otherwise be considered valid.
    await assert.rejects(f.api.get('/resource'), { statusCode: 503, message: 'Website chưa hoạt động vui lòng chờ' });
    assert.equal(f.state.fetches.length, 2); assert.equal(f.state.access, token('A')); assert.equal(f.state.clears, 0); assert.deepEqual(f.state.events, []);
  }
});

test('a refreshed request retries at most once and preserves its complete options', async () => {
  let resourceCalls = 0;
  const f = setup(async url => url.includes('/auth/refresh') ? json(200, { data: { accessToken: token('A', 1), refreshToken: 'refresh-new' } }) : json(++resourceCalls === 1 ? 401 : 200, { success: true }), { access: token('A'), refresh: 'refresh-A' });
  await f.api.patch('/resource', { qa: true }, { headers: { 'X-QA': '1' }, cache: 'no-store', skipAuthLogout: true });
  assert.equal(resourceCalls, 2); assert.equal(f.state.clears, 0); assert.equal(f.state.saves, 1);
  assert.deepEqual(plain(f.state.fetches[2].options), { method: 'PATCH', cache: 'no-store', body: '{"qa":true}', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token('A', 1)}`, 'X-QA': '1' } });
});

test('a second resource 401 never starts another refresh', async () => {
  let refreshes = 0, resources = 0;
  const f = setup(async url => {
    if (url.includes('/auth/refresh')) { refreshes++; return json(200, { data: { accessToken: token('A', 1) } }); }
    resources++; return json(401, { message: 'Still unauthorized' });
  }, { access: token('A'), refresh: 'refresh-A' });
  await assert.rejects(f.api.get('/resource'), { statusCode: 401, message: 'Still unauthorized' });
  assert.equal(refreshes, 1); assert.equal(resources, 2); assert.equal(f.state.clears, 0);
});

test('refresh 400/401/403 retain conditional logout behavior and original expiry message', async () => {
  for (const status of [400, 401, 403]) for (const skipAuthLogout of [false, true]) {
    const f = setup(async url => json(url.includes('/auth/refresh') ? status : 401, {}), { access: token('A'), refresh: 'refresh-A' });
    await assert.rejects(f.api.get('/resource', { skipAuthLogout }), { statusCode: 401, message: 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại' });
    assert.equal(f.state.clears, skipAuthLogout ? 0 : 1);
    assert.deepEqual(f.state.events, skipAuthLogout ? [] : ['auth:logout']);
  }
});

test('long errors allow more reading time and respect explicit durations', () => {
  const code = ts.transpileModule(fs.readFileSync(new URL('../lib/toast.ts', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(code, { exports });
  const { toast } = exports;
  let items;
  const unsubscribe = toast.subscribe(value => { items = value; });
  toast.error('a'.repeat(60));
  toast.error('b'.repeat(61));
  toast.success('c'.repeat(61));
  toast.error('d'.repeat(61), { duration: 10000 });
  assert.deepEqual(Array.from(items, item => item.duration), [4000, 8000, 4000, 10000]);
  unsubscribe();
});

test('API error-message helper retains array filtering, original strings and fallback selection', () => {
  const { getApiErrorMessage } = setup(async () => json(200, {}));
  assert.equal(getApiErrorMessage({ message: ' QA ' }, 'fallback'), ' QA ');
  assert.equal(getApiErrorMessage({ statusCode: 409, message: 'Tên thẻ đã tồn tại.' }, 'fallback'), 'Tên thẻ đã tồn tại.');
  assert.equal(getApiErrorMessage({ statusCode: 500, message: 'private server details' }, 'fallback'), 'Máy chủ đang gặp sự cố. Vui lòng thử lại sau.');
  assert.equal(getApiErrorMessage({ message: 'Failed to fetch' }, 'fallback'), 'fallback');
  assert.equal(getApiErrorMessage({ message: ['First', '', 123, '  ', 'Second'] }, 'fallback'), 'First, Second');
  for (const error of [null, undefined, 'text', {}, { message: '' }, { message: [' ', 1] }]) assert.equal(getApiErrorMessage(error, 'fallback'), 'fallback');
});
