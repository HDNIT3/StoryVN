import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source = ts.transpileModule(fs.readFileSync(new URL('../lib/context/AuthContext.tsx', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
function setup({ expired = false, refreshStatus = 'refreshed', onRefresh, onLogout } = {}) {
  const state = { access: 'A', refresh: 'refresh:A', clears: 0, cacheClears: 0, requests: [], calls: [] };
  const refs = [];
  const tokens = {
    getStoredAccessToken: () => state.access, getStoredRefreshToken: () => state.refresh,
    decodeJwtPayloadClient: value => value ? { sub: value.replace('refresh:', '') } : null,
    isJwtExpired: () => expired,
    clearTokens: () => { state.clears++; state.access = null; state.refresh = null; },
  };
  const isolated = { exports: {} };
  vm.runInNewContext(source, {
    module: isolated, exports: isolated.exports,
    require: name => {
      if (name === 'react') return { createContext: () => ({ Provider: 'provider' }), useState: value => [value, () => {}], useRef: value => { const ref = { current: value }; refs.push(ref); return ref; }, useCallback: fn => fn, useEffect: () => {} };
      if (name === 'react/jsx-runtime') return { jsx: (_, props) => props.value };
      if (name === '@tanstack/react-query') return { useQueryClient: () => ({ clear: () => { state.cacheClears++; } }) };
      if (name === '@/lib/auth-tokens') return tokens;
      if (name === '@/lib/api') return { ensureTokenRefreshed: async () => {
        state.calls.push('refresh');
        if (onRefresh) await onRefresh(state, refs);
        else if (refreshStatus === 'refreshed') state.refresh = 'refresh:A:rotated';
        return { status: refreshStatus, token: 'A' };
      } };
      if (name === '@/features/auth') return { authService: { logout: async payload => {
        state.calls.push('logout'); state.requests.push(JSON.parse(JSON.stringify(payload)));
        return onLogout ? onLogout(state, refs) : { success: true };
      } } };
      return {};
    },
  });
  return { state, api: isolated.exports.AuthProvider({ children: null }) };
}
test('global logout forwards allDevices and only clears the current session after server success', async () => {
  let finish;
  const f = setup({ onLogout: () => new Promise(resolve => { finish = resolve; }) });
  const pending = f.api.logoutAllDevices('A');
  assert.deepEqual(f.state.requests, [{ allDevices: true, refreshToken: 'refresh:A' }]);
  assert.equal(f.state.clears, 0); assert.equal(f.state.cacheClears, 0);
  finish({ success: true });
  assert.equal(await pending, true); assert.equal(f.state.clears, 1); assert.equal(f.state.cacheClears, 1);
});
test('server failures do not pretend all devices were logged out or clear the local session', async () => {
  for (const response of ['reject', 'unsuccessful']) {
    const f = setup({ onLogout: () => response === 'reject' ? Promise.reject({ statusCode: 503, message: 'Offline' }) : { success: false, message: 'Failed' } });
    await assert.rejects(f.api.logoutAllDevices('A'));
    assert.equal(f.state.access, 'A'); assert.equal(f.state.clears, 0); assert.equal(f.state.cacheClears, 0);
  }
});
test('expired access refreshes before global logout and uses the rotated refresh credential', async () => {
  const f = setup({ expired: true });
  assert.equal(await f.api.logoutAllDevices('A'), true);
  assert.deepEqual(f.state.calls, ['refresh', 'logout']);
  assert.equal(f.state.requests[0].refreshToken, 'refresh:A:rotated');
});
test('failed refresh prevents global logout without reporting success', async () => {
  for (const refreshStatus of ['unauthorized', 'transient_error']) {
    const f = setup({ expired: true, refreshStatus });
    await assert.rejects(f.api.logoutAllDevices('A'));
    assert.equal(f.state.requests.length, 0); assert.equal(f.state.clears, 0);
  }
});
test('a changed account during refresh or logout is never cleared by the old action', async () => {
  const switchAccount = (state, refs) => { state.access = 'B'; state.refresh = 'refresh:B'; refs[1].current++; };
  for (const stage of ['refresh', 'logout']) {
    const f = setup(stage === 'refresh'
      ? { expired: true, onRefresh: switchAccount }
      : { onLogout: (state, refs) => { switchAccount(state, refs); return { success: true }; } });
    assert.equal(await f.api.logoutAllDevices('A'), false);
    assert.equal(f.state.access, 'B'); assert.equal(f.state.clears, 0);
    if (stage === 'refresh') assert.equal(f.state.requests.length, 0);
  }
});
test('current-device and local-only logout preserve their existing behavior', async () => {
  for (const localOnly of [false, true]) {
    const f = setup({ onLogout: () => Promise.reject(new Error('offline')) });
    await f.api.logout({ localOnly });
    assert.equal(f.state.clears, 1);
    assert.deepEqual(f.state.requests, localOnly ? [] : [{ refreshToken: 'refresh:A' }]);
  }
});
test('a confirmation for another account never refreshes, revokes or clears the current session', async () => {
  for (const expired of [false, true]) {
    const f = setup({ expired });
    f.state.access = 'B'; f.state.refresh = 'refresh:B';
    assert.equal(await f.api.logoutAllDevices('A'), false);
    assert.deepEqual(f.state.calls, []);
    assert.equal(f.state.clears, 0); assert.equal(f.state.cacheClears, 0);
    assert.equal(f.state.access, 'B'); assert.equal(f.state.refresh, 'refresh:B');
  }
});
