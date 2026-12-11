import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from '../../backend/node_modules/vite/dist/node/index.js';
import { chromium } from '../../.quality/tools/node_modules/playwright/index.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dir = path.join(root, 'frontend/test/fixtures/profile-sessions');
const origin = 'http://127.0.0.1:4338';
let server, browser, page;
const errors = [];
before(async () => {
  const hooks = path.join(dir, 'hooks.jsx');
  server = await createServer({ configFile: false, root: dir, cacheDir: path.join(root, '.quality/profile-sessions/.vite'),
    plugins: [{ name: 'isolated-profile-queries', enforce: 'pre', resolveId(source, importer) {
      if (source === './ProfileForumPostsSection' || (source === '../queries/useUserQueries' && importer?.replaceAll('\\', '/').includes('/features/user/components/'))) return hooks;
    } }],
    server: { host: '127.0.0.1', port: 4338, strictPort: true, fs: { allow: [root] } },
    resolve: { alias: [
      ...['@/features/auth', '@/features/user', '@/features/upload', '@/lib/toast', '@tanstack/react-query', 'next/navigation'].map(find => ({ find: new RegExp('^' + find + '$'), replacement: hooks })),
      { find: 'next/link', replacement: path.join(root, 'frontend/test/fixtures/ui/next-link.jsx') },
      { find: 'next/image', replacement: path.join(root, 'frontend/test/fixtures/ui/next-image.jsx') },
      { find: '@', replacement: path.join(root, 'frontend') },
      { find: 'react-dom', replacement: path.join(root, 'frontend/node_modules/react-dom') },
      { find: 'react', replacement: path.join(root, 'frontend/node_modules/react') },
    ] }, define: { 'process.env': '{}' }, esbuild: { jsx: 'automatic', jsxImportSource: 'react' },
  });
  await server.listen();
  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || chromium.executablePath(), headless: true });
  const context = await browser.newContext();
  page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await page.goto(origin); await page.waitForFunction(() => window.sessionReady);
});
after(async () => { await browser?.close(); await server?.close(); });
async function show(scenario = {}) { await page.evaluate(value => window.showSession(value), scenario); await page.getByRole('button', { name: 'Đăng xuất tất cả thiết bị', exact: true }).waitFor(); }
const events = () => page.evaluate(() => window.sessionEvents);
async function confirmLogout() {
  await page.getByRole('button', { name: 'Đăng xuất tất cả thiết bị', exact: true }).click();
  await page.getByRole('dialog').waitFor({ state: 'visible' });
  await page.getByRole('dialog').getByRole('button', { name: 'Đăng xuất tất cả thiết bị', exact: true }).click();
}
test('the profile exposes separate current-device and all-device logout with a cancellable confirmation', async () => {
  await show();
  assert.equal(await page.getByRole('button', { name: 'Đăng xuất', exact: true }).count(), 1);
  await page.getByRole('button', { name: 'Đăng xuất tất cả thiết bị', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Hủy', exact: true }).click();
  assert.equal((await events()).some(event => event.type === 'logout-request'), false);
});
test('confirmed logout waits for server success, then clears credentials and navigates to login', async () => {
  await show({ deferred: true }); await confirmLogout();
  await page.waitForFunction(() => typeof window.finishLogout === 'function');
  assert.equal(await page.getByRole('button', { name: 'Đang đăng xuất...', exact: true }).isDisabled(), true);
  assert.equal((await events()).some(event => event.type === 'navigate'), false);
  assert.ok(await page.evaluate(() => window.storedSession()));
  await page.evaluate(() => window.finishLogout());
  await page.waitForFunction(() => window.sessionEvents.some(event => event.type === 'navigate'));
  const result = await events();
  assert.deepEqual(result.find(event => event.type === 'logout-request').payload, { allDevices: true, refreshToken: 'refresh-qa' });
  assert.equal(result.some(event => event.type === 'success'), true);
  assert.equal(await page.evaluate(() => window.storedSession()), null);
});
test('failed all-device logout keeps the profile signed in and displays the server error', async () => {
  await show({ fail: true }); await confirmLogout();
  await page.waitForFunction(() => window.sessionEvents.some(event => event.type === 'error'));
  assert.equal((await events()).some(event => event.type === 'success' || event.type === 'navigate'), false);
  assert.ok(await page.evaluate(() => window.storedSession()));
  assert.equal(await page.getByRole('button', { name: 'Đăng xuất tất cả thiết bị', exact: true }).isEnabled(), true);
});
test('current-device logout keeps its existing request payload', async () => {
  await show(); await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
  await page.waitForFunction(() => window.sessionEvents.some(event => event.type === 'navigate'));
  assert.deepEqual((await events()).find(event => event.type === 'logout-request').payload, { refreshToken: 'refresh-qa' });
  assert.deepEqual(errors, []);
});
test('an old confirmation never logs out the account selected in another tab', async () => {
  await show();
  await page.getByRole('button', { name: 'Đăng xuất tất cả thiết bị', exact: true }).click();
  await page.getByRole('dialog').waitFor({ state: 'visible' });
  const other = await page.context().newPage();
  try {
    await other.goto(origin);
    await other.evaluate(() => {
      localStorage.setItem('accessToken', 'header.' + btoa(JSON.stringify({ sub: 'account-b', exp: 9999999999 })) + '.signature');
      localStorage.setItem('refreshToken', 'refresh-b');
    });
    await page.waitForFunction(() => document.body.textContent.includes('Account B'));
    await page.getByRole('dialog').getByRole('button', { name: 'Đăng xuất tất cả thiết bị', exact: true }).click();
    await page.waitForFunction(() => window.sessionEvents.some(event => event.type === 'warning' || event.type === 'logout-request'));
    const result = await events();
    assert.equal(result.some(event => event.type === 'logout-request' || event.type === 'navigate' || event.type === 'success'), false);
    assert.match(result.find(event => event.type === 'warning')?.text || '', /Tài khoản.*thay đổi/);
    assert.equal(await page.evaluate(() => localStorage.getItem('refreshToken')), 'refresh-b');
    assert.ok(await other.evaluate(() => localStorage.getItem('accessToken')));

    // A fresh confirmation belongs to B and may now revoke B's sessions.
    await confirmLogout();
    await page.waitForFunction(() => window.sessionEvents.some(event => event.type === 'navigate'));
    assert.deepEqual((await events()).find(event => event.type === 'logout-request').payload, { allDevices: true, refreshToken: 'refresh-b' });
    assert.equal(await other.evaluate(() => localStorage.getItem('accessToken')), null);
    assert.deepEqual(errors, []);
  } finally { await other.close(); }
});
test('an independent browser profile leaves the author dashboard when global logout revokes its still-unexpired token', async () => {
  await show({ role: 'AUTHOR' });
  const independent = await browser.newContext();
  await independent.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const authorPage = await independent.newPage();
  try {
    await authorPage.goto(origin + '/tac-gia/tong-quan');
    await authorPage.waitForFunction(() => window.sessionReady);
    await authorPage.evaluate(() => window.showSession({ role: 'AUTHOR', authorLayout: true }));
    await authorPage.getByRole('heading', { name: 'Tổng quan tác giả', exact: true }).waitFor();
    await confirmLogout();
    await page.waitForFunction(() => window.sessionEvents.some(event => event.type === 'navigate'));
    // Separate Chrome profiles do not share localStorage or receive each other's storage events.
    assert.ok(await authorPage.evaluate(() => window.storedSession()));
    await authorPage.evaluate(() => {
      window.sessionScenario.revoked = true;
      window.dispatchEvent(new Event('focus'));
    });
    await authorPage.waitForFunction(() => window.sessionEvents.some(event => event.type === 'navigate' && event.href.startsWith('/dang-nhap')), null, { timeout: 2000 });
    assert.equal(await authorPage.locator('.animate-spin').count(), 0);
    assert.equal(await authorPage.getByRole('heading', { name: 'Tổng quan tác giả', exact: true }).count(), 0);
    assert.equal(await authorPage.evaluate(() => window.storedSession()), null);

    await authorPage.reload();
    await authorPage.waitForFunction(() => window.sessionReady);
    await authorPage.evaluate(() => window.showSession({ role: 'AUTHOR', authorLayout: true, revoked: true }));
    await authorPage.waitForFunction(() => window.sessionEvents.some(event => event.type === 'navigate' && event.href.startsWith('/dang-nhap')));
    assert.equal(await authorPage.locator('.animate-spin').count(), 0);
  } finally { await independent.close(); }
});
test('focus and visibility checks are deduplicated and a temporary outage keeps the author signed in', async () => {
  await page.evaluate(() => window.showSession({ role: 'AUTHOR', authorLayout: true }));
  await page.getByRole('heading', { name: 'Tổng quan tác giả', exact: true }).waitFor();
  const before = (await events()).filter(event => event.type === 'profile-request').length;
  await page.evaluate(() => {
    window.sessionScenario.offline = true;
    window.dispatchEvent(new Event('focus'));
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForFunction(count => window.sessionEvents.filter(event => event.type === 'profile-request').length > count, before);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal((await events()).filter(event => event.type === 'profile-request').length, before + 1);
  assert.equal((await events()).some(event => event.type === 'navigate'), false);
  assert.ok(await page.evaluate(() => window.storedSession()));
  assert.equal(await page.locator('.animate-spin').count(), 0);
  assert.equal(await page.getByRole('heading', { name: 'Tổng quan tác giả', exact: true }).count(), 1);
});
test('another tab in the same browser profile immediately exits the author dashboard after logout', async () => {
  await show({ role: 'AUTHOR' });
  const authorPage = await page.context().newPage();
  try {
    await authorPage.goto(origin + '/tac-gia/tong-quan');
    await authorPage.waitForFunction(() => window.sessionReady);
    await authorPage.evaluate(() => window.showSession({ role: 'AUTHOR', authorLayout: true }));
    await authorPage.getByRole('heading', { name: 'Tổng quan tác giả', exact: true }).waitFor();
    await confirmLogout();
    await authorPage.waitForFunction(() => window.sessionEvents.some(event => event.type === 'navigate' && event.href.startsWith('/dang-nhap')));
    assert.equal(await authorPage.locator('.animate-spin').count(), 0);
    assert.equal(await authorPage.evaluate(() => window.storedSession()), null);
  } finally { await authorPage.close(); }
});
