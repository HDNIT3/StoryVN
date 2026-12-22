import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from '../../backend/node_modules/vite/dist/node/index.js';
import { chromium } from '../../.quality/tools/node_modules/playwright/index.mjs';
import postcss from '../node_modules/postcss/lib/postcss.mjs';
import tailwind from '../node_modules/@tailwindcss/postcss/dist/index.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const fixture = path.join(root, 'frontend/test/fixtures/ui');
const evidence = path.join(root, '.quality/unpublished-chapters/evidence');
const origin = 'http://127.0.0.1:4341';
let server, browser, page, context;
const errors = [];
before(async () => {
  await fs.mkdir(evidence, { recursive: true });
  const cssPath = path.join(root, 'frontend/app/globals.css');
  const css = await postcss([tailwind({ base: path.join(root, 'frontend') })]).process(await fs.readFile(cssPath, 'utf8'), { from: cssPath });
  server = await createServer({
    plugins: [{ name: 'isolated-withdrawal-hooks', enforce: 'pre', resolveId(source, importer) {
      if (source === '@/features/withdrawals/queries' || (source === './queries' && importer?.replaceAll('\\', '/').includes('/features/withdrawals/'))) return path.join(fixture, 'withdrawal-hooks.js');
    } }],
    cacheDir: path.join(root, '.quality/ui-policy-vite'), configFile: false, root: fixture,
    server: { host: '127.0.0.1', port: 4341, strictPort: true, fs: { allow: [root] } },
    resolve: { alias: [
      { find: '@/features/withdrawals/queries', replacement: path.join(fixture, 'withdrawal-hooks.js') },
      { find: '@tanstack/react-query', replacement: path.join(fixture, 'query-hooks.js') },
      ...['@/components/ui/ConfirmDialog', '../../queries/useAdminChapterQueries', '@/features/search/hooks/useSearchSuggestions', '@/lib/context/AuthContext', '@/features/admin', '@/features/support/queries/useSupportQueries', 'next/navigation'].map(find => ({ find: new RegExp('^' + find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$'), replacement: path.join(fixture, 'sidebar-hooks.js') })),
      { find: 'next/link', replacement: path.join(fixture, 'next-link.jsx') },
      { find: 'next/image', replacement: path.join(fixture, 'next-image.jsx') },
      { find: '@', replacement: path.join(root, 'frontend') },
      { find: 'react-dom', replacement: path.join(root, 'frontend/node_modules/react-dom') },
      { find: 'react', replacement: path.join(root, 'frontend/node_modules/react') },
    ] }, define: { 'process.env': '{}' }, esbuild: { jsx: 'automatic', jsxImportSource: 'react' },
  });
  await server.listen();
  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || chromium.executablePath(), headless: true });
  context = await browser.newContext({ viewport: { width: 390, height: 900 } });
  await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
  await page.goto(origin); await page.waitForFunction(() => window.uiLoaded);
  await page.addStyleTag({ content: css.css });
}, { timeout: 60000 });
after(async () => { await context?.close(); await browser?.close(); await server?.close(); });
const show = scenario => page.evaluate(x => { window.uiEvents = []; return window.showUi(x); }, scenario);
const earnings = availableCoins => ({ totalCoins: availableCoins, availableCoins, reservedCoins: 0, completedCoins: 0,
  availableAmount: availableCoins * 70, pendingAmount: 0, paidAmount: 0,
  policy: { exchangeRate: 100, payoutPercent: 70, minimumAmount: 200000 },
  bank: { bankName: 'Ngân hàng thử nghiệm', bankAccountNumber: '1234567890123456789', bankAccountName: 'NGUYEN VAN THU NGHIEM' },
  bankReady: true, canWithdraw: availableCoins * 70 >= 200000, reconciliationRequired: false, activeRequest: null });

test('story covers share the management placeholder for null, blank, invalid and broken sources, and recover for a new image', async () => {
  for (const src of [null, '', '   ', 'invalid-source', 'https://[', 'http://example.invalid/cover.jpg']) {
    await show({ mode: 'story-cover', src });
    assert.equal(await page.getByRole('img', { name: 'Bìa tượng trưng: wwww' }).count(), 1);
    assert.equal(await page.locator('[data-story-cover] img').count(), 0);
    assert.match(await page.locator('[data-story-cover]').innerText(), /wwww/);
  }
  await page.route('**/cover-missing.svg', r => r.fulfill({ status: 404, body: '' }));
  await show({ mode: 'story-cover', src: '/cover-missing.svg' });
  await page.waitForSelector('[data-cover-state="placeholder"]');
  await page.route('**/cover-valid.svg', r => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="150"><rect width="100" height="150" fill="green"/></svg>' }));
  await page.evaluate(() => window.showUi({ mode: 'story-cover', src: '/cover-valid.svg' }, true));
  await page.waitForFunction(() => { const img = document.querySelector('[data-story-cover] img'); return img?.complete && img.naturalWidth > 0; });
  assert.equal(await page.locator('[data-cover-state="image"]').count(), 1);
});

test('revision history and support picker retain valid, missing and broken story covers', async () => {
  await page.route('**/consumer-cover.svg', route => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="150"><rect width="100" height="150" fill="green"/></svg>' }));
  await page.route('**/consumer-error.svg', route => route.fulfill({ status: 404, body: '' }));
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const coverUrl of [null, '/consumer-cover.svg', '/consumer-error.svg']) {
      const story = { _id: 'qa-cover', slug: 'qa-cover', title: 'QA Consumer Cover', coverUrl, status: 'PUBLISHED', visibility: 'PUBLIC', genreIds: [], tagIds: [], stats: {} };
      const revision = { ...story, _id: 'qa-revision', status: 'APPROVED', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' };
      const state = coverUrl === '/consumer-cover.svg' ? 'image' : 'placeholder';
      const check = async () => {
        const cover = page.locator(`[data-story-cover][data-cover-state="${state}"]`).first();
        await cover.waitFor({ state: 'visible' });
        if (state === 'image') await page.waitForFunction(() => document.querySelector('[data-story-cover] img')?.naturalWidth > 0);
        else assert.equal(await cover.getByRole('img', { name: 'Bìa tượng trưng: QA Consumer Cover' }).count(), 1);
        const box = await cover.boundingBox(); assert.ok(box.width > 0 && box.height > 0);
      };
      await show({ mode: 'story-history', role: 'AUTHOR', myStories: { items: [story] }, revisions: [revision], searchParams: 'story=qa-cover' });
      await check();
      await show({ mode: 'support-center', role: 'USER', searchParams: 'tab=report', reportStories: [story], tickets: { items: [] } });
      await check();
      await page.getByRole('button', { name: /QA Consumer Cover/ }).click();
      await page.getByText('Đã chọn tác phẩm', { exact: true }).waitFor();
      await check();
    }
  }
  assert.deepEqual(errors, []);
});

test('moderation previews a removed revision cover without reusing the published cover', async () => {
  await show({ mode: 'admin-story-detail', entity: {
    _id: 'qa-cover-revision', title: 'Bản đang xuất bản', slug: 'qa-cover-revision', coverUrl: '/cover-valid.svg',
    authorId: { _id: 'qa-author', displayName: 'QA Author' }, genreIds: [], tagIds: [], stats: {}, status: 'PUBLISHED', visibility: 'PUBLIC',
    isPendingReview: true, pendingRevision: { _id: 'qa-pending', title: 'Bản sửa xóa bìa', coverUrl: null, status: 'PENDING_REVIEW', description: 'QA' },
  } });
  const dialog = page.getByRole('dialog');
  assert.equal(await dialog.getByRole('img', { name: 'Bìa tượng trưng: Bản sửa xóa bìa' }).count(), 1);
  assert.equal(await dialog.locator('[data-story-cover] img').count(), 0);
  assert.equal(await dialog.getByRole('button', { name: 'Phê duyệt bản sửa', exact: true }).count(), 1);
});

test('UI-01: revenue stays within 390/768/1440px while wide tables and tabs scroll internally', async () => {
  const measurements = [];
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await show({ mode: 'author-revenue', role: 'AUTHOR', earnings: earnings(2857), revenue: {
      items: [{ _id: 'purchase', coinPrice: 2857, unlockedAt: '2026-12-01', reader: { displayName: 'Độc giả kiểm thử' }, story: { _id: 'story', slug: 'story', title: 'Tác phẩm kiểm thử' }, chapter: { chapterNumber: 1, title: 'Chương kiểm thử' } }],
      summary: { totalCoinsEarned: 2857, storiesBreakdown: [{ storyId: 'story', title: 'Tác phẩm kiểm thử', chapterCount: 1, unlockCount: 1, totalCoins: 2857 }] }, meta: { page: 1, totalPages: 1 },
    } });
    for (const tab of ['Tổng quan', 'Doanh thu chương', 'Yêu cầu rút tiền', 'Biến động']) {
      await page.getByRole('tab', { name: tab, exact: true }).click();
      const measure = await page.evaluate(() => { window.scrollTo(9999, 0); return { viewport: innerWidth, document: document.documentElement.scrollWidth, scrollX }; });
      measurements.push({ width, tab, ...measure });
      if (measure.document > width + 1) {
        const overflow = await page.evaluate(() => [...document.querySelectorAll('body *')].map(el => ({ tag: el.tagName, text: el.textContent.slice(0, 90), class: el.className, right: el.getBoundingClientRect().right, width: el.getBoundingClientRect().width, display: getComputedStyle(el).display, minWidth: getComputedStyle(el).minWidth, columns: getComputedStyle(el).gridTemplateColumns })).filter(el => el.right > innerWidth + 1 && el.width > 0));
        await fs.writeFile(path.join(evidence, 'UI-01-overflow-debug.json'), JSON.stringify(overflow, null, 2));
        const containers = await page.evaluate(() => [...document.querySelectorAll('html,body,#root,main,[role=tablist],.overflow-x-auto')].map(el => ({ tag: el.tagName, cls: el.className, width: el.clientWidth, scrollWidth: el.scrollWidth, overflowX: getComputedStyle(el).overflowX, overflowY: getComputedStyle(el).overflowY, rect: el.getBoundingClientRect().toJSON() })));
        await fs.writeFile(path.join(evidence, 'UI-01-containers-debug.json'), JSON.stringify(containers, null, 2));
        const ablations = await page.evaluate(() => {
          const rows = [];
          for (const selector of ['[role=tablist]', '#revenue-panel-overview', '.grid', 'header', '#root']) {
            const elements = [...document.querySelectorAll(selector)];
            const saved = elements.map(el => el.style.display);
            elements.forEach(el => { el.style.display = 'none'; });
            window.scrollTo(0, 0);
            rows.push({ selector, width: document.documentElement.scrollWidth, scrollX });
            elements.forEach((el, index) => { el.style.display = saved[index]; });
          }
          return rows;
        });
        await fs.writeFile(path.join(evidence, 'UI-01-ablations-debug.json'), JSON.stringify(ablations, null, 2));
        await page.screenshot({ path: path.join(evidence, 'UI-01-overflow-debug.png'), fullPage: true });
      }
      assert.ok(measure.document <= width + 1 && measure.scrollX === 0, JSON.stringify(measurements.at(-1)));
      if (width === 390 && tab === 'Tổng quan') {
        const internalScroll = await page.evaluate(() => [...document.querySelectorAll('[role=tablist], #revenue-panel-overview .overflow-x-auto')].map(el => {
          el.scrollLeft = el.scrollWidth;
          const moved = el.scrollLeft > 0;
          el.scrollLeft = 0;
          return moved;
        }));
        assert.deepEqual(internalScroll, [true, true]);
        assert.equal(await page.evaluate(() => scrollX), 0);
      }
      if (tab === 'Tổng quan') await page.screenshot({ path: path.join(evidence, `UI-01-revenue-${width}-after.png`), fullPage: true });
    }
  }
  await fs.writeFile(path.join(evidence, 'UI-01-measurements-after.json'), JSON.stringify(measurements, null, 2));
});

test('UI-02: 2857 coins stays below 100 percent and 2858 coins reaches the withdrawal threshold', async () => {
  await page.setViewportSize({ width: 390, height: 900 });
  const measurements = [];
  for (const amount of [2857, 2858]) {
    await show({ mode: 'author-revenue', role: 'AUTHOR', earnings: earnings(amount) });
    await page.getByRole('tab', { name: 'Tổng quan', exact: true }).click();
    const value = Number(await page.getByRole('progressbar', { name: 'Tiến độ đạt ngưỡng rút' }).getAttribute('aria-valuenow'));
    measurements.push({ coins: amount, amount: amount * 70, minimum: 200000, progress: value, canWithdraw: await page.getByRole('button', { name: 'Rút toàn bộ' }).isEnabled() });
    assert.equal(await page.getByRole('button', { name: 'Rút toàn bộ' }).isEnabled(), amount === 2858);
    if (amount === 2857) { assert.ok(value < 100); assert.match(await page.locator('body').innerText(), /Cần thêm 10/); }
    else assert.equal(value, 100);
    await page.getByRole('button', { name: 'Cập nhật số dư' }).click();
    assert.ok((await page.evaluate(() => window.uiEvents)).some(e => e.type === 'withdrawal-refetch'));
    await page.screenshot({ path: path.join(evidence, `UI-02-${amount}-coins-after.png`), fullPage: true });
  }
  await fs.writeFile(path.join(evidence, 'UI-02-measurements-after.json'), JSON.stringify(measurements, null, 2));
});

test('UI-03: the age select exposes its visible label in the real Chrome accessibility tree', async () => {
  await show({ mode: 'story-form', role: 'AUTHOR' });
  const select = page.getByRole('combobox', { name: 'Độ tuổi độc giả', exact: true });
  assert.equal(await select.count(), 1); await select.selectOption('16+'); assert.equal(await select.inputValue(), '16+');
  const cdp = await context.newCDPSession(page);
  const ax = await cdp.send('Accessibility.getFullAXTree');
  const ageNode = ax.nodes.find(node => node.role?.value === 'combobox' && node.name?.value === 'Độ tuổi độc giả');
  assert.ok(ageNode); await fs.writeFile(path.join(evidence, 'UI-03-accessibility-after.json'), JSON.stringify(ageNode, null, 2));
  await select.locator('..').screenshot({ path: path.join(evidence, 'UI-03-age-after.png') });
  await cdp.detach();
});

test('unlock UI: one unchanged top-up link when short, unchanged cancel/close and sufficient-wallet confirmation', async () => {
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await show({ mode: 'reader-unlock', props: { coinPrice: 1000, walletBalance: 999, isPending: false, isLoadingWallet: false } });
    assert.equal(await page.getByRole('link', { name: 'Nạp thêm Xu' }).getAttribute('href'), '/nap-xu');
    assert.equal(await page.locator('a[href="/nap-xu"]').count(), 1);
    assert.match(await page.locator('body').innerText(), /Còn thiếu:\s*1 Xu/);
    assert.match(await page.locator('body').innerText(), /Bạn cần thêm 1 Xu để mở khóa chương này\./);
    assert.doesNotMatch(await page.locator('body').innerText(), /-1 Xu|Số dư sau khi mua/);
    assert.equal(await page.getByRole('button', { name: /Xác nhận mua/ }).count(), 0);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({ path: path.join(evidence, `unlock-insufficient-${width}-after.png`) });
    await page.getByRole('button', { name: 'Hủy bỏ' }).click();
    assert.deepEqual(await page.evaluate(() => window.uiEvents), [{ type: 'close' }]);
    await show({ mode: 'reader-unlock', props: { coinPrice: 1000, walletBalance: 999 } });
    await page.getByRole('button').first().click();
    assert.deepEqual(await page.evaluate(() => window.uiEvents), [{ type: 'close' }]);
  }
  for (const walletBalance of [1000, 1001]) {
    await show({ mode: 'reader-unlock', props: { coinPrice: 1000, walletBalance, isPending: false, isLoadingWallet: false } });
    assert.match(await page.locator('body').innerText(), new RegExp(`Số dư sau khi mua:\\s*${walletBalance - 1000} Xu`));
    await page.getByRole('button', { name: 'Xác nhận mua (1.000 Xu)', exact: true }).click();
    assert.deepEqual(await page.evaluate(() => window.uiEvents), [{ type: 'unlock' }]);
  }
  assert.deepEqual(errors, []);
});

test('revision header shows only the chapter number and wraps actions in a narrow panel', async () => {
  const revision = {
    _id: 'revision', status: 'PENDING_REVIEW', isActive: true,
    storyId: { title: 'Hẹn gặp lại ngày hôm qua' },
    chapterId: { _id: 'chapter', chapterNumber: 1 },
    title: 'Ngày tôi thức giấc', content: '<p>Nội dung</p>', isFree: true,
  };
  await show({ mode: 'revision-detail', revision });
  const heading = page.getByRole('heading', { name: 'Chương 1', exact: true });
  const header = heading.locator('../..');
  assert.doesNotMatch(await header.innerText(), /Hẹn gặp lại ngày hôm qua|Ngày tôi thức giấc/);
  for (const width of [320, 640, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    assert.ok(await heading.evaluate(el => el.offsetHeight <= Math.ceil(parseFloat(getComputedStyle(el).lineHeight))));
    assert.ok(await header.evaluate(el => el.scrollWidth <= el.clientWidth));
  }
  await header.getByRole('button', { name: 'Rút bản chờ duyệt để sửa' }).click();
  assert.deepEqual(await page.evaluate(() => window.uiEvents), [{ type: 'withdraw', id: revision._id }]);
});

test('earnings movements show the purchased chapter and gray zero deltas', async () => {
  const note = 'Hẹn gặp lại ngày hôm qua · Chương 1: Ngày tôi thức giấc';
  await show({ mode: 'author-revenue', role: 'AUTHOR', earnings: earnings(100),
    revenue: { items: [], summary: { totalCoinsEarned: 100, storiesBreakdown: [] }, meta: { page: 1, totalPages: 1 } },
    movements: [
      { _id: 'purchase', type: 'REVENUE', coinDelta: 100, reservedDelta: 0, note },
      { _id: 'transfer', type: 'PROCESSING', coinDelta: 0, reservedDelta: 0 },
    ],
  });
  await page.getByRole('tab', { name: 'Biến động', exact: true }).click();
  const panel = page.locator('#revenue-panel-movements');
  assert.equal(await panel.getByText(note, { exact: true }).count(), 1);
  assert.equal(await panel.getByText('Độc giả mua chương', { exact: true }).count(), 1);
  assert.equal(await panel.getByText('+100 Xu', { exact: true }).count(), 1);
  assert.equal(await panel.locator('td.text-zinc-400').filter({ hasText: /^0 Xu$/ }).count(), 3);
});
