// Run with: node --test frontend/scripts/api-session-races.test.mjs
// Compile the real API module in isolation; no browser or test dependency needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source = ts.transpileModule(fs.readFileSync(new URL('../lib/api.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const token = (sub, expired = false) => `header.${Buffer.from(JSON.stringify({ sub, exp: expired ? 1 : 9999999999 })).toString('base64url')}.signature`;
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
};
const response = (status, data) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });

function setup(fetchImpl, access = token('A', true), refresh = token('A')) {
  const state = { access, refresh, saves: 0, clears: 0, events: [] };
  const decode = (value) => { try { return JSON.parse(Buffer.from(value.split('.')[1], 'base64url')); } catch { return null; } };
  const tokens = {
    getStoredAccessToken: () => state.access,
    getStoredRefreshToken: () => state.refresh,
    decodeJwtPayloadClient: decode,
    isJwtExpired: (value) => !decode(value) || decode(value).exp <= Date.now() / 1000 + 5,
    saveTokens: (nextAccess, nextRefresh) => { state.saves++; state.access = nextAccess; state.refresh = nextRefresh; },
    clearTokens: () => { state.clears++; state.access = null; state.refresh = null; },
    syncSessionCookies: () => {},
  };
  const isolatedModule = { exports: {} };
  vm.runInNewContext(source, {
    module: isolatedModule, exports: isolatedModule.exports, process: { env: {} },
    require: (name) => name === './auth-tokens' ? tokens : { toast: { error: () => {} } },
    fetch: (...args) => fetchImpl(...args), navigator: {}, FormData,
    window: { dispatchEvent: (event) => state.events.push(event.type) },
    CustomEvent: class { constructor(type) { this.type = type; } },
  }, { filename: 'api.ts' });
  return { ...isolatedModule.exports, state };
}

for (const status of [200, 401]) {
  test(`late A refresh ${status} preserves B login`, async () => {
    const pending = deferred();
    const { ensureTokenRefreshed, state } = setup(() => pending.promise);
    const work = ensureTokenRefreshed(state.access);
    state.access = token('B'); state.refresh = token('B');
    pending.resolve(response(status, { data: { accessToken: token('A'), refreshToken: token('A') } }));
    const result = await work;
    assert.equal(result.status, 'refreshed');
    assert.equal(result.token, token('B'));
    assert.equal(state.access, token('B'));
    assert.equal(state.saves, 0); assert.equal(state.clears, 0);
  });
}

test('late A refresh cannot resurrect logout', async () => {
  const pending = deferred();
  const { ensureTokenRefreshed, state } = setup(() => pending.promise);
  const work = ensureTokenRefreshed(state.access);
  state.access = null; state.refresh = null;
  pending.resolve(response(200, { data: { accessToken: token('A'), refreshToken: token('A') } }));
  assert.equal((await work).status, 'transient_error');
  assert.equal(state.access, null); assert.equal(state.refresh, null);
  assert.equal(state.saves, 0); assert.equal(state.clears, 0);
});

test('switch while parsing successful refresh JSON cannot overwrite B', async () => {
  const body = deferred();
  const { ensureTokenRefreshed, state } = setup(async () => ({ ok: true, status: 200, json: () => body.promise }));
  const work = ensureTokenRefreshed(state.access);
  await Promise.resolve(); await Promise.resolve();
  state.access = token('B'); state.refresh = token('B');
  body.resolve({ data: { accessToken: token('A'), refreshToken: token('A') } });
  assert.equal((await work).token, token('B'));
  assert.equal(state.saves, 0);
});

test('B joining A refresh with expired B tokens gets transient result, then can refresh B', async () => {
  const pending = deferred(); let calls = 0;
  const { ensureTokenRefreshed, state } = setup(() => ++calls === 1 ? pending.promise : Promise.resolve(response(200, {
    data: { accessToken: token('B'), refreshToken: token('B') },
  })));
  const old = ensureTokenRefreshed(state.access);
  state.access = token('B', true); state.refresh = token('B');
  const current = ensureTokenRefreshed(state.access);
  pending.resolve(response(401, {}));
  assert.equal((await old).status, 'transient_error');
  assert.equal((await current).status, 'transient_error');
  assert.equal(state.access, token('B', true)); assert.equal(state.clears, 0);
  assert.equal((await ensureTokenRefreshed(state.access)).token, token('B'));
  assert.equal(calls, 2);
});

test('late A resource 401 neither replays under B nor clears B', async () => {
  const pending = deferred(); let calls = 0;
  const { api, state } = setup(() => { calls++; return pending.promise; });
  const work = api.get('/wallet', { skipAuthLogout: true });
  state.access = token('B'); state.refresh = token('B');
  pending.resolve(response(401, {}));
  await assert.rejects(work, { statusCode: 401 });
  assert.equal(calls, 1); assert.equal(state.access, token('B'));
  assert.equal(state.clears, 0); assert.equal(state.events.length, 0);
});

test('late refresh unauthorized during resource request cannot clear a new expired B session', async () => {
  const pending = deferred(); const started = deferred();
  const { api, state } = setup((url) => {
    if (url.endsWith('/auth/refresh')) { started.resolve(); return pending.promise; }
    return Promise.resolve(response(401, {}));
  });
  const work = api.get('/wallet');
  await started.promise;
  state.access = token('B', true); state.refresh = token('B');
  pending.resolve(response(401, {}));
  await assert.rejects(work, { statusCode: 401 });
  assert.equal(state.access, token('B', true));
  assert.equal(state.clears, 0); assert.equal(state.events.length, 0);
});

test('same-account rotated valid credentials retry the resource without another refresh', async () => {
  const pending = deferred(); let calls = 0;
  const { api, state } = setup(() => ++calls === 1 ? pending.promise : Promise.resolve(response(200, { success: true })));
  const work = api.get('/wallet');
  state.access = token('A'); state.refresh = 'rotated-refresh-A';
  pending.resolve(response(401, {}));
  assert.equal((await work).success, true);
  assert.equal(calls, 2); assert.equal(state.clears, 0);
});

test('a genuinely revoked current session still clears tokens and emits logout', async () => {
  const { api, state } = setup(async () => response(401, {}));
  await assert.rejects(api.get('/wallet'), { statusCode: 401 });
  assert.equal(state.access, null); assert.equal(state.refresh, null);
  assert.equal(state.clears, 1); assert.deepEqual(state.events, ['auth:logout']);
});

test('profile caller can defer auth cleanup until its session ownership guard runs', async () => {
  const { api, state } = setup(async () => response(401, {}));
  const originalAccess = state.access;
  await assert.rejects(api.get('/users/profile', { skipAuthLogout: true }), { statusCode: 401 });
  assert.equal(state.access, originalAccess);
  assert.equal(state.clears, 0); assert.equal(state.events.length, 0);
});

test('a normal refresh rotates tokens, retries resource, and emits refreshed event', async () => {
  let resourceCalls = 0;
  const { api, state } = setup(async (url) => url.endsWith('/auth/refresh')
    ? response(200, { data: { accessToken: token('A'), refreshToken: 'new-refresh-A' } })
    : response(++resourceCalls === 1 ? 401 : 200, { success: true }));
  assert.equal((await api.get('/wallet')).success, true);
  assert.equal(state.access, token('A')); assert.equal(state.refresh, 'new-refresh-A');
  assert.equal(state.saves, 1); assert.equal(state.clears, 0);
  assert.deepEqual(state.events, ['auth:token-refreshed']);
});

test('OTP verification remains a credential endpoint and never refreshes/logs out on 401', async () => {
  let calls = 0;
  const { api, state } = setup(async () => { calls++; return response(401, {}); });
  await assert.rejects(api.post('/auth/verify-password-otp', {}), { statusCode: 401 });
  assert.equal(calls, 1); assert.equal(state.clears, 0);
});
