import { combinations } from './fixtures/combinations.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const compiled = ts.transpileModule(fs.readFileSync(new URL('../lib/context/AuthContext.tsx', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
function setup({ access = 'A', refresh = 'refresh:A', expired = false, refreshStatus = 'refreshed', profile = { _id: 'A', role: 'USER' }, failure, mutate } = {}) {
  const state = { access, refresh, clears: 0, events: [], cookies: [], profiles: 0, refreshes: 0 };
  const callbacks = [], refs = [];
  const react = { createContext: () => ({ Provider: 'provider' }), useRef: value => { const ref = { current: value }; refs.push(ref); return ref; }, useState: value => [value, () => {}], useEffect: () => {}, useCallback: callback => { callbacks.push(callback); return callback; } };
  const tokens = {
    getStoredAccessToken: () => state.access, getStoredRefreshToken: () => state.refresh,
    clearTokens: () => { state.clears++; state.access = null; state.refresh = null; },
    isJwtExpired: () => expired, decodeJwtPayloadClient: value => value ? { sub: value.replace('refresh:', '') } : null,
    syncSessionCookies: (...args) => state.cookies.push(args),
  };
  const isolated = { exports: {} };
  vm.runInNewContext(compiled, {
    module: isolated, exports: isolated.exports,
    require: name => {
      if (name === 'react') return react;
      if (name === 'react/jsx-runtime') return { jsx: () => null };
      if (name === '@tanstack/react-query') return { useQueryClient: () => ({ clear: () => {} }) };
      if (name === '@/lib/auth-tokens') return tokens;
      if (name === '@/features/user') return { userService: { getProfile: async () => { state.profiles++; mutate?.(state, refs); if (failure) throw failure; return { data: { user: profile } }; } } };
      if (name === '@/lib/api') return { ensureTokenRefreshed: async () => { state.refreshes++; mutate?.(state, refs); return { status: refreshStatus, token: 'A' }; } };
      return { authService: {} };
    }, window: { dispatchEvent: event => state.events.push(event.type) }, CustomEvent: class { constructor(type) { this.type = type; } },
  });
  isolated.exports.AuthProvider({ children: null });
  return { state, refs, fetchProfile: callbacks[0] };
}

test('profile refresh preserves absent credentials, transient errors and silent/explicit unauthorized behavior', async () => {
  for (const [silent, status] of combinations(
    [false, true],
    ['refreshed', 'unauthorized', 'transient_error'],
  )) {
    const f = setup({ expired: true, refreshStatus: status });
    const result = await f.fetchProfile(0, { silentAuthFailure: silent });
    assert.equal(result?._id ?? null, status === 'refreshed' ? 'A' : null);
    assert.equal(f.state.profiles, status === 'refreshed' ? 1 : 0);
    assert.equal(f.state.clears, status === 'unauthorized' ? 1 : 0);
    assert.deepEqual(f.state.events, status === 'unauthorized' && !silent ? ['auth:logout'] : []);
  }
  const f = setup({ access: null, refresh: null });
  assert.equal(await f.fetchProfile(0), null); assert.equal(f.state.clears, 1); assert.equal(f.state.profiles, 0);
});

test('profile failures only clear rejected credentials and retain network/server-error sessions', async () => {
  for (const statusCode of [0, 401, 403, 500, undefined]) for (const silent of [false, true]) {
    const f = setup({ failure: { statusCode } });
    assert.equal(await f.fetchProfile(0, { silentAuthFailure: silent }), null);
    const rejected = statusCode === 401 || statusCode === 403;
    assert.equal(f.state.clears, rejected ? 1 : 0);
    assert.deepEqual(f.state.events, rejected && !silent ? ['auth:logout'] : []);
  }
});

test('stale profile/refresh results do not overwrite another account or synchronize stale cookies', async () => {
  for (const expired of [false, true]) {
    const f = setup({ expired, mutate: state => { state.access = 'B'; state.refresh = 'refresh:B'; } });
    assert.equal(await f.fetchProfile(0), undefined);
    assert.deepEqual(f.state.cookies, []); assert.equal(f.state.clears, 0);
  }
  const wrongSubject = setup({ profile: { _id: 'B', role: 'ADMIN' } });
  assert.equal(await wrongSubject.fetchProfile(0), undefined);
  assert.deepEqual(wrongSubject.state.cookies, []);
  const staleGeneration = setup(); staleGeneration.refs[1].current = 1;
  assert.equal(await staleGeneration.fetchProfile(0), undefined); assert.equal(staleGeneration.state.profiles, 0);
});
