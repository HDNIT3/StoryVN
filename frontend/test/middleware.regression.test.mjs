import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const { NextRequest, NextResponse } = require('next/server');
const now = Date.parse('2026-12-10T10:00:00Z');
class FixedDate extends Date { static now() { return now; } }
const compiled = ts.transpileModule(fs.readFileSync(new URL('../middleware.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const isolated = { exports: {} };
vm.runInNewContext(compiled, { module: isolated, exports: isolated.exports, Date: FixedDate, URL, atob, require: name => { assert.equal(name, 'next/server'); return { NextResponse }; } });
const { middleware, config } = isolated.exports;
const jwt = payload => `header.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.signature`;
function run(path, { token, role, refresh } = {}) {
  const cookie = [['accessToken', token], ['user_role', role], ['has_refresh_token', refresh]].filter(([, value]) => value !== undefined).map(([key, value]) => `${key}=${value}`).join('; ');
  const request = new NextRequest(`https://qa.invalid${path}`, { headers: { cookie } });
  const response = middleware(request);
  return { status: response.status, location: response.headers.get('location'), rewrite: response.headers.get('x-middleware-rewrite'), next: response.headers.get('x-middleware-next') };
}

test('middleware keeps the original route/cookie/JWT matrix using real Next requests and responses', () => {
  const tokens = {
    none: undefined, malformed: 'bad', invalidBase64: 'a.?.b', invalidJson: `a.${Buffer.from('bad-json').toString('base64url')}.b`,
    noSubject: jwt({ role: 'ADMIN' }), noExpiry: jwt({ sub: 'QA', role: 'AUTHOR' }),
    expired: jwt({ sub: 'QA', role: 'USER', exp: now / 1000 - 1 }), boundary: jwt({ sub: 'QA', role: 'AUTHOR', exp: now / 1000 }),
    validAdmin: jwt({ sub: 'QA', role: 'ADMIN', exp: now / 1000 + 1 }), validManager: jwt({ sub: 'QA', role: 'MANAGER', exp: now / 1000 + 1 }), validAuthor: jwt({ sub: 'Độc giả QA', role: 'AUTHOR', exp: now / 1000 + 1 }), validUser: jwt({ sub: 'QA', role: 'USER', exp: now / 1000 + 1 }),
  };
  const paths = ['/quan-ly', '/quan-ly/truyen?q=QA%20test&page=2', '/quan-ly-other', '/tac-gia/tong-quan', '/tac-gia/tong-quan/qa', '/tac-gia/tong-quan-other', '/tac-gia/tac-pham', '/tac-gia/chuong-truyen/qa', '/tac-gia', '/tac-gia/qa', '/tac-gia/dang-ky', '/dang-nhap?returnUrl=%2Fquan-ly', '/dang-ky', '/dang-nhap/qa', '/', '/ho-so'];
  const actual = {};
  for (const path of paths) for (const [name, token] of Object.entries(tokens)) for (const role of [undefined, '', 'ADMIN', 'MANAGER', 'AUTHOR', 'USER']) for (const refresh of [undefined, '0', '1']) actual[JSON.stringify([path, name, role, refresh])] = run(path, { token, role, refresh });
  const fixture = new URL('./fixtures/middleware.json', import.meta.url);
  if (process.env.QUALITY_CAPTURE_MIDDLEWARE === '1') { assert.equal(fs.existsSync(fixture), false, 'Original middleware contract cannot be overwritten'); fs.writeFileSync(fixture, JSON.stringify(actual, null, 2)); }
  assert.deepEqual(actual, JSON.parse(fs.readFileSync(fixture, 'utf8')));
});

test('protected guests preserve the complete encoded return URL', () => {
  for (const path of ['/quan-ly/truyen?q=QA%20test&page=2', '/tac-gia/tac-pham?tab=QA']) {
    const result = run(path);
    assert.equal(result.status, 307);
    const location = new URL(result.location);
    assert.equal(location.pathname, '/dang-nhap');
    assert.equal(location.searchParams.get('returnUrl'), path);
  }
});

test('refreshable sessions, role-cookie precedence and author-studio rewrites stay unchanged', () => {
  const expired = jwt({ sub: 'QA', role: 'USER', exp: now / 1000 - 1 });
  assert.equal(run('/tac-gia/tong-quan', { token: expired, role: 'AUTHOR' }).next, '1');
  assert.equal(run('/quan-ly', { refresh: '1' }).next, '1');
  assert.equal(run('/dang-nhap', { token: expired }).next, '1');
  assert.equal(run('/tac-gia/tong-quan', { token: jwt({ sub: 'QA', role: 'ADMIN' }) }).rewrite, 'https://qa.invalid/_not-found');
  assert.equal(run('/quan-ly', { token: jwt({ sub: 'QA', role: 'ADMIN' }), role: 'USER' }).location, 'https://qa.invalid/ho-so');
});

test('the matcher list retains exactly the original protected and authentication routes', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(config.matcher)), ['/quan-ly/:path*', '/tac-gia/tong-quan/:path*', '/tac-gia/tac-pham/:path*', '/tac-gia/chuong-truyen/:path*', '/dang-nhap', '/dang-ky']);
});
