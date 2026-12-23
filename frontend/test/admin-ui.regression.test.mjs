import { combinations } from './fixtures/combinations.mjs';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { createServer } from '../../backend/node_modules/vite/dist/node/index.js';
import { chromium } from '../../.quality/tools/node_modules/playwright/index.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const uiOrigin = 'http://127.0.0.1:' + (process.env.UI_TEST_PORT || '4315');
let server, browser, context, page;
const failures = [];
function assertCoverSnapshot(actual, expected, fixture) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    const folder = path.join(root, '.quality/story-cover-audit/snapshots');
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, path.basename(fixture)), JSON.stringify(actual, null, 2));
  }
  assert.deepEqual(actual, expected);
}
before(async () => {
  server = await createServer({
    plugins: [{ name: 'isolated-withdrawal-hooks', enforce: 'pre', resolveId(source, importer) {
      if (source === '@/features/withdrawals/queries' || (source === './queries' && importer?.replaceAll('\\', '/').includes('/features/withdrawals/'))) return path.join(root, 'frontend/test/fixtures/ui/withdrawal-hooks.js');
    } }],
    cacheDir: path.join(root, '.quality/ui-fixture/.vite'), configFile: false, root: path.join(root, 'frontend/test/fixtures/ui'),
    server: { host: '127.0.0.1', port: Number(new URL(uiOrigin).port), strictPort: true, fs: { allow: [root] } },
    resolve: { alias: [
      { find: '@tanstack/react-query', replacement: path.join(root, 'frontend/test/fixtures/ui/query-hooks.js') },
      ...['@/components/ui/ConfirmDialog', '../../queries/useAdminChapterQueries', '@/features/search/hooks/useSearchSuggestions'].map(find => ({ find: new RegExp('^' + find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$'), replacement: path.join(root, 'frontend/test/fixtures/ui/sidebar-hooks.js') })),
      ...['@/lib/context/AuthContext', '@/features/admin', '@/features/support/queries/useSupportQueries', 'next/navigation'].map(find => ({ find: new RegExp('^' + find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$'), replacement: path.join(root, 'frontend/test/fixtures/ui/sidebar-hooks.js') })),
      { find: 'next/link', replacement: path.join(root, 'frontend/test/fixtures/ui/next-link.jsx') },
      { find: 'next/image', replacement: path.join(root, 'frontend/test/fixtures/ui/next-image.jsx') },
      { find: '@', replacement: path.join(root, 'frontend') },
      { find: 'react-dom', replacement: path.join(root, 'frontend/node_modules/react-dom') },
      { find: 'react', replacement: path.join(root, 'frontend/node_modules/react') },
    ] },
    define: { 'process.env': '{}' },
    esbuild: { jsx: 'automatic', jsxImportSource: 'react' },
  });
  await server.listen();
  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || chromium.executablePath(), headless: true });
  context = await browser.newContext();
  await context.route('**/*', route => new URL(route.request().url()).origin === uiOrigin ? route.continue() : route.abort());
  page = await context.newPage();
  page.on('pageerror', error => failures.push(error.message));
  await page.goto(uiOrigin, { waitUntil: 'load' });
  await page.waitForFunction(() => window.uiLoaded, { timeout: 20000 });
});
after(async () => { await context?.close(); await browser?.close(); await server?.close(); });
async function show(scenario, preserve = false) {
  await page.evaluate(() => { window.uiEvents = []; });
  const dom = await page.evaluate(([value, keep]) => window.showUi(value, keep), [scenario, preserve]);
  if (!['new-chapter', 'edit-chapter'].includes(scenario.mode)) return dom;
  await page.waitForFunction(() => !document.getElementById('root').textContent.includes('Đang khởi động trình soạn thảo...'));
  return page.evaluate(async () => {
    await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
    return document.getElementById('root').innerHTML;
  });
}
const events = () => page.evaluate(() => window.uiEvents);
const fixturePath = path.join(root, 'frontend/test/fixtures/admin-stats.dom.json');
const taxonomyFixturePath = path.join(root, 'frontend/test/fixtures/admin-taxonomy.dom.json');
const sidebarFixturePath = path.join(root, 'frontend/test/fixtures/admin-sidebar.dom.json');
const filterFixturePath = path.join(root, 'frontend/test/fixtures/admin-filter-pagination.dom.json');
const followsFixturePath = path.join(root, 'frontend/test/fixtures/follows-empty.dom.json');
const profileFixturePath = path.join(root, 'frontend/test/fixtures/profile-role.dom.json');
const tableFixturePath = path.join(root, 'frontend/test/fixtures/taxonomy-tables.dom.json');

test('story submissions preserve title boundaries, payloads and failed-save behavior', async () => {
  for (const title of ['', 'A']) {
    await show({ mode: 'story-form', role: 'AUTHOR' });
    await page.locator('input[type=text]').first().fill(title);
    await page.getByRole('button', { name: 'Lưu bản nháp', exact: true }).click();
    assert.equal((await events()).filter(event => event.type === 'mutation').length, 0);
  }
  for (const mutationFailure of [false, true]) {
    await show({ mode: 'story-form', role: 'AUTHOR', mutationFailure });
    await page.locator('input[type=text]').first().fill('  QA  ');
    await page.getByRole('button', { name: 'Lưu bản nháp', exact: true }).click();
    const recorded = await events();
    const request = recorded.find(event => event.type === 'mutation');
    assert.equal(request.variables.action, 'DRAFT');
    assert.equal(request.variables.payload.title, 'QA');
    assert.equal(request.variables.payload.slug, 'qa');
    assert.equal(recorded.some(event => event.type === 'navigate' && event.href === '/tac-gia/tac-pham'), !mutationFailure);
    assert.equal(await page.getByRole('button', { name: 'Lưu bản nháp', exact: true }).isEnabled(), true);
  }
});

test('author notification actions and revenue keyboard tabs preserve selected state', async () => {
  const notification = { _id: 'qa-notification', title: 'QA notification', message: 'QA message', createdAt: '2026-01-01T00:00:00Z', isRead: false };
  await show({ mode: 'author-notifications', role: 'AUTHOR', notifications: { items: [notification], pagination: { totalPages: 1 } }, unreadCount: 1 });
  await page.getByRole('button', { name: /QA notification/ }).click();
  assert.deepEqual((await events()).filter(event => event.type === 'mutation'), [{ type: 'mutation', variables: 'qa-notification' }]);
  assert.equal(await page.getByRole('region', { name: 'Nội dung thông báo' }).isVisible(), true);
  await page.getByRole('button', { name: 'Chưa đọc', exact: true }).click();
  assert.equal(await page.getByRole('region', { name: 'Nội dung thông báo' }).count(), 0);
  await show({ mode: 'author-revenue', role: 'AUTHOR' });
  const tab = page.getByRole('tab', { name: 'Tổng quan', exact: true });
  await tab.focus();
  await tab.press('End');
  assert.equal(await page.getByRole('tab', { name: 'Biến động', exact: true }).getAttribute('aria-selected'), 'true');
  await page.getByRole('tab', { name: 'Biến động', exact: true }).press('Home');
  assert.equal(await tab.getAttribute('aria-selected'), 'true');
});

test('author management preserves notification, revenue, registration and list states', async () => {
  const actual = {};
  const story = { _id: 'qa-story', slug: 'qa-story', title: 'QA Story', status: 'DRAFT', visibility: 'PUBLIC', stats: { chapterCount: 0, viewCount: 0 }, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' };
  const scenarios = [];
  for (const mode of ['author-notifications', 'author-revenue', 'author-register', 'author-stories', 'author-chapters']) {
    for (const state of [{}, { authorLoading: true }, { authorError: true }, { placeholder: true }]) scenarios.push({ mode, ...state });
  }
  const notification = { _id: 'qa-notification', title: 'QA notification', message: 'QA message', createdAt: '2026-01-01T00:00:00Z', isRead: false };
  scenarios.push({ mode: 'author-notifications', notifications: { items: [notification], pagination: { totalPages: 2, hasNextPage: true } }, unreadCount: 1 });
  for (const status of ['PENDING', 'REJECTED', 'APPROVED']) scenarios.push({ mode: 'author-register', authorStatus: { isAuthor: false, canEdit: status !== 'PENDING', request: { status, penName: 'QA', createdAt: '2026-01-01T00:00:00Z' } } });
  scenarios.push({ mode: 'author-register', authorStatus: { isAuthor: true, authorProfile: { penName: 'QA' } } });
  for (const mode of ['author-stories', 'author-chapters']) scenarios.push({ mode, myStories: { items: [story], pagination: { totalPages: 1 } }, chapters: { items: [] } });
  for (const [index, scenario] of scenarios.entries()) {
    const ids = new Map();
    let dom = await show({ role: 'AUTHOR', ...scenario });
    if (scenario.mode === 'author-stories') {
      dom = await page.evaluate(() => {
        const copy = document.getElementById('root').cloneNode(true);
        copy.querySelectorAll('[data-story-lifecycle]').forEach(node => node.remove());
        return copy.innerHTML;
      });
    }
    if (scenario.mode === 'author-chapters' && scenario.myStories) {
      assert.equal(await page.getByRole('link', { name: 'Xem truyện' }).getAttribute('href'), '/truyen/qa-story');
      assert.equal(await page.getByRole('link', { name: '+ Thêm chương mới', exact: true }).getAttribute('href'), '/tac-gia/chuong-truyen/them-moi?story=qa-story');
      for (const name of ['Tất cả', 'Chờ đăng', 'Xuất bản', 'Chờ duyệt', 'Bản nháp', 'Bị từ chối']) {
        assert.equal(await page.getByRole('button', { name, exact: true }).count(), 1);
      }
      await page.getByRole('button', { name: 'Chờ đăng', exact: true }).click();
      assert.match(await page.getByRole('button', { name: 'Chờ đăng', exact: true }).getAttribute('class'), /bg-zinc-900/);
      assert.match(await page.locator('#root').innerText(), /Chưa có chương truyện nào/);
      continue;
    }
    actual[index] = createHash('sha256').update(dom.replace(/_r_[a-z0-9]+_/g, id => { if (!ids.has(id)) ids.set(id, '_stable_id_' + ids.size); return ids.get(id); })).digest('hex');
  }
  const fixture = path.join(root, 'frontend/test/fixtures/author-management.dom.json');
  if (process.env.QUALITY_CAPTURE_AUTHOR_MANAGEMENT === '1') {
    assert.equal(fs.existsSync(fixture), false, 'Original author management DOM cannot be overwritten');
    fs.writeFileSync(fixture, JSON.stringify(actual, null, 2));
  }
  const expected = JSON.parse(fs.readFileSync(fixture, 'utf8'));
  for (const [index, scenario] of scenarios.entries()) {
    if (scenario.mode === 'author-chapters' && scenario.myStories) delete expected[index];
  }
  assertCoverSnapshot(actual, expected, fixture);
});

function pickerScenario() {
  const first = { _id: 'a', name: 'Đỗ An - Hạ Vũ', stories: 2, chapters: 4, views: 1234 };
  const second = { _id: 'b', name: 'Trần Anh - Lam', stories: 1, chapters: 0, views: 20 };
  const contentStatistics = {
    stories: [], counts: { stories: 3, chapters: 4, authors: 2, views: 1254 }, timeline: [],
    storyStatuses: {}, chapterStatuses: {}, categories: [], authors: [first, second],
    urgentQueue: { stories: [], chapters: [], authorRequests: [] },
    pending: { stories: 0, chapters: 0, authorRequests: 0 },
  };
  return {
    mode: 'admin-content-statistics', contentStatistics,
    authorPages: [first, second].map((item, index) => ({ items: [item], page: index + 1, totalPages: 2, total: 2 })),
    selectedStatistics: { b: { ...contentStatistics, counts: { stories: 1, chapters: 0, authors: 1, views: 20 } } },
  };
}

test('author picker searches by unaccented name and pen name, applies only on selection and clears', async () => {
  await show(pickerScenario());
  const picker = page.getByRole('combobox', { name: 'Tác giả', exact: true });
  await picker.fill('do an');
  assert.equal(await page.getByRole('option', { name: 'Đỗ An - Hạ Vũ' }).count(), 1);
  await picker.fill('HA VU');
  assert.equal(await page.getByRole('option', { name: 'Đỗ An - Hạ Vũ' }).count(), 1);
  await picker.press('Escape');
  await picker.fill('khong co');
  assert.ok(await page.getByText('Không tìm thấy tác giả.').isVisible());
  await picker.fill('lam');
  assert.equal(await page.evaluate(() => window.uiEvents.some(e => e.filters?.authorId)), false);
  await picker.press('Enter');
  assert.equal(await picker.inputValue(), 'Trần Anh - Lam');
  assert.equal(await page.evaluate(() => window.uiEvents.at(-1).filters.authorId), 'b');
  await page.getByText('Xóa lọc tác giả').click();
  assert.equal(await picker.inputValue(), '');
  assert.equal(await page.evaluate(() => window.uiEvents.at(-1).filters.authorId), undefined);
});

test('author picker validates ranges, sorts, pages, resets and applies the chosen author', async () => {
  await show(pickerScenario());
  await page.getByText('Lọc nâng cao').click();
  const modal = page.getByRole('dialog');
  await modal.getByLabel('Tác phẩm từ').fill('3');
  await modal.getByLabel('Tác phẩm đến').fill('2');
  const search = modal.getByRole('button', { name: 'Tìm tác giả' });
  await search.click();
  assert.match(await modal.getByRole('alert').innerText(), /không được lớn hơn/);
  await modal.getByLabel('Tác phẩm từ').fill('1');
  await modal.getByLabel('Lượt đọc từ').fill('0');
  await modal.getByLabel('Sắp xếp theo').selectOption('chapters');
  await modal.getByLabel('Thứ tự').selectOption('asc');
  await search.click();
  assert.deepEqual(await page.evaluate(() => window.uiEvents.at(-1).filters), {
    q: '', minStories: 1, maxStories: 2, minViews: 0, sort: 'chapters', direction: 'asc', page: 1,
  });
  await modal.getByText('Đặt lại').click();
  assert.equal(await modal.getByLabel('Tác phẩm từ').inputValue(), '');
  await modal.getByText('Sau', { exact: true }).click();
  assert.equal(await page.evaluate(() => window.uiEvents.at(-1).filters.page), 2);
  assert.equal(await page.evaluate(() => window.uiEvents.some(e => e.filters?.authorId)), false);
  await modal.getByRole('button', { name: 'Chọn Trần Anh - Lam' }).click();
  assert.equal(await modal.count(), 0);
  assert.equal(await page.evaluate(() => window.uiEvents.at(-1).filters.authorId), 'b');
});

test('author picker supports retry, empty results and dismissing without selection', async () => {
  await show({ ...pickerScenario(), authorError: true });
  await page.getByText('Lọc nâng cao').click();
  await page.getByRole('dialog').getByText('Thử lại').click();
  assert.equal(await page.evaluate(() => window.uiEvents.at(-1).type), 'retry-authors');
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  await show({ ...pickerScenario(), authorPages: [{ items: [], total: 0, totalPages: 0, page: 1 }] });
  await page.getByText('Lọc nâng cao').click();
  assert.ok(await page.getByText('Không tìm thấy tác giả phù hợp.').isVisible());
  await page.getByRole('button', { name: 'Đóng', exact: true }).click();
  assert.equal(await page.getByText('Xóa lọc tác giả').count(), 0);
});

test('content statistics preserve empty/error/loading and populated aggregation DOM', async () => {
  const actual = {};
  const contentStatistics = { stories: [], counts: { stories: 0, chapters: 0, authors: 0, views: 0 }, timeline: [], storyStatuses: {}, chapterStatuses: {}, categories: [], authors: [], urgentQueue: { stories: [], chapters: [], authorRequests: [] }, pending: { stories: 0, chapters: 0, authorRequests: 0 } };
  for (const [index, state] of [{}, { screenLoading: true }, { screenError: true }, { contentStatistics }].entries()) actual[index] = createHash('sha256').update(await show({ mode: 'admin-content-statistics', ...state })).digest('hex');
  const fixture = path.join(root, 'frontend/test/fixtures/content-statistics.dom.json');
  if (process.env.QUALITY_CAPTURE_CONTENT_STATS === '1') {
    assert.equal(fs.existsSync(fixture), false, 'The original content statistics DOM cannot be overwritten');
    fs.writeFileSync(fixture, JSON.stringify(actual, null, 2));
  }
  assertCoverSnapshot(actual, JSON.parse(fs.readFileSync(fixture, 'utf8')), fixture);
});

test('reader and story detail containers preserve loading/error, locked access and persisted display settings', async () => {
  const story = { _id: 'qa-story', title: 'QA Story', slug: 'qa-story', author: { _id: 'qa-author', displayName: 'QA Author', slug: 'qa-author' }, genres: [], tags: [], stats: { chapterCount: 2, viewCount: 100, followCount: 1, ratingAverage: 4, ratingCount: 1 }, description: 'QA description', progressState: 'ONGOING', status: 'PUBLISHED', ageRating: 'ALL', sameGenreStories: [] };
  const actual = {};
  const scenarios = [];
  for (const [mode, screenState] of combinations(
    ['chapter-reader', 'story-detail-view'],
    [{}, { screenLoading: true }, { screenError: true }],
  )) scenarios.push({ mode, ...screenState });
  for (const [locked, role, theme] of combinations(
    [false, true],
    [undefined, 'USER'],
    ['vintage', 'light', 'dark'],
  )) scenarios.push({ mode: 'chapter-reader', role, theme, reading: { _id: 'qa-chapter', chapterNumber: 2, title: 'QA Chapter', content: locked ? '' : '<p>Alpha beta</p>', isFree: false, coinPrice: 25, isUnlocked: !locked, story: { _id: 'qa-story', title: 'QA Story' }, chaptersList: [], prevChapter: { chapterNumber: 1 }, nextChapter: { chapterNumber: 3 } } });
  for (const tab of ['about', 'chapters', 'ratings', 'comments']) scenarios.push({ mode: 'story-detail-view', storyDetail: story, searchParams: 'tab=' + tab });
  for (const [index, scenario] of scenarios.entries()) {
    await page.evaluate(theme => { localStorage.setItem('reader_theme', theme || 'vintage'); localStorage.setItem('reader_fontSize', '20'); localStorage.setItem('reader_lineHeight', '2.2'); }, scenario.theme);
    let dom = await show(scenario);
    if (scenario.mode === 'story-detail-view' && scenario.storyDetail) {
      await page.waitForFunction(() => !/Đang tải (đánh giá|bình luận)\.\.\./.test(document.getElementById('root').textContent));
      dom = await page.evaluate(async () => {
        await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
        return document.getElementById('root').innerHTML;
      });
    }
    const ids = new Map();
    actual[index] = createHash('sha256').update(dom.replace(/_r_[a-z0-9]+_/g, id => { if (!ids.has(id)) ids.set(id, '_stable_id_' + ids.size); return ids.get(id); })).digest('hex');
  }
  const fixture = path.join(root, 'frontend/test/fixtures/reader-story-containers.dom.json');
  if (process.env.QUALITY_CAPTURE_READER_CONTAINERS === '1') {
    assert.equal(fs.existsSync(fixture), false, 'The original reader/story container contract cannot be overwritten');
    fs.writeFileSync(fixture, JSON.stringify(actual, null, 2));
  }
  assertCoverSnapshot(actual, JSON.parse(fs.readFileSync(fixture, 'utf8')), fixture);
});

test('forum editor preparation preserves sanitized text, validation errors and unlock behavior', async () => {
  for (const html of ['', '<p>QA <strong>bold</strong> text</p>', '<p>' + 'X'.repeat(20001) + '</p>']) {
    await show({ mode: 'forum-editor', html });
    await page.getByRole('textbox', { name: 'Nội dung bài viết' }).waitFor();
    const result = await page.evaluate(async () => {
      try { return { html: await window.forumEditorRef.current.prepare() }; }
      catch (error) { return { error: error.message }; }
    });
    if (!html) assert.deepEqual(result, { error: 'Vui lòng nhập nội dung hoặc thêm hình ảnh.' });
    else if (html.length > 20000) assert.deepEqual(result, { error: 'Nội dung định dạng vượt quá 20.000 ký tự. Vui lòng rút gọn bài viết.' });
    else assert.deepEqual(result, { html });
    await page.evaluate(() => window.forumEditorRef.current.unlock());
    assert.equal(await page.getByRole('textbox', { name: 'Nội dung bài viết' }).getAttribute('contenteditable'), 'true');
  }
});

test('wallet resumes only open VNPay orders and waits for verification', async () => {
  const pattern = '**/payments/transactions/QA001/resume';
  const item = { _id: 'one', orderCode: 'QA001', amount: 20000, totalCoin: 100,
    packageName: 'QA Package', createdAt: new Date().toISOString(), status: 'PENDING' };
  const render = (fields) => show({
    mode: 'wallet-view', role: 'USER', user: { _id: 'qa-reader', role: 'USER' },
    searchParams: 'tab=nap', wallet: { balance: 0, totalSpent: 0 },
    payments: { items: [{ ...item, ...fields }], pagination: { page: 1, limit: 10, totalItems: 1, totalPages: 1 } },
  });
  const button = page.getByRole('button', { name: 'Tiếp tục thanh toán' });
  const expiresAt = new Date(Date.now() + 60000).toISOString();
  await render({});
  assert.equal(await button.count(), 0);
  await render({ expiresAt, status: 'SUCCESS' });
  assert.equal(await button.count(), 0);
  await render({ expiresAt: new Date(0).toISOString() });
  await page.getByText('Link đã hết hạn').waitFor({ timeout: 4000 });
  assert.equal(await button.count(), 0);
  let calls = 0;
  await page.route(pattern, async route => {
    const headers = { 'Access-Control-Allow-Origin': uiOrigin, 'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Headers': 'content-type,authorization', 'Access-Control-Allow-Methods': 'POST' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ headers });
    calls++;
    const data = calls === 1 ? { state: 'VERIFYING' } : { state: 'RESUME', paymentUrl: uiOrigin + '/#qa-payment' };
    return route.fulfill({ headers, json: { success: true, data } });
  });
  try {
    await render({ expiresAt });
    await button.click({ timeout: 4000 });
    await page.getByText(/VNPay chưa trả kết quả/).waitFor({ timeout: 4000 });
    await page.getByRole('button', { name: 'Kiểm tra trạng thái' }).click({ timeout: 4000 });
    await page.waitForURL('**/#qa-payment', { timeout: 4000 });
    assert.equal(calls, 2);
  } finally {
    await page.unroute(pattern);
    await page.evaluate(() => history.replaceState(null, '', '/'));
  }
});

test('support, wallet, bookshelf, rating and comment screens preserve roles and empty/loading/error states', async () => {
  const scenarios = [];
  for (const [mode, role, screenState] of combinations(
    ['support-center', 'wallet-view', 'follows-view', 'purchase-history', 'rating-box'],
    [undefined, 'USER', 'AUTHOR', 'ADMIN'],
    [{}, { screenLoading: true }, { screenError: true }],
  )) scenarios.push({ mode, role, user: role ? { _id: 'qa-reader', role, email: 'qa@example.invalid', displayName: 'QA Reader' } : undefined, ...screenState });
  for (const [tab, role] of combinations(
    ['help', 'inbox', 'report'],
    [undefined, 'USER'],
  )) scenarios.push({ mode: 'support-center', role, searchParams: 'tab=' + tab });
  for (const tab of ['nap', 'tieu']) scenarios.push({ mode: 'wallet-view', role: 'USER', searchParams: 'tab=' + tab, wallet: { balance: 100, totalSpent: 25 } });
  for (const tab of ['tac-gia', 'chuong-moi']) scenarios.push({ mode: 'follows-view', role: 'USER', searchParams: 'tab=' + tab });
  for (const [status, role] of combinations(
    ['VISIBLE', 'HIDDEN', 'DELETED'],
    [undefined, 'USER', 'AUTHOR', 'MANAGER'],
  )) scenarios.push({ mode: 'comment-item', role, user: role ? { _id: 'qa-reader', role } : undefined, authorId: role === 'AUTHOR' ? 'qa-reader' : 'qa-author', entity: { _id: 'qa-comment', userId: { _id: 'qa-user', displayName: 'QA Commenter' }, status, content: 'QA comment', replyCount: 0, createdAt: '2020-01-01T00:00:00Z', updatedAt: '2020-01-01T00:00:00Z' } });
  scenarios.push({ mode: 'rating-box', role: 'USER', user: { _id: 'qa-reader', role: 'USER' }, authorId: 'qa-reader' }, { mode: 'rating-box', role: 'USER', myRating: { _id: 'qa-rating', rating: 4, review: 'QA review' } });
  const actual = {};
  for (const [index, scenario] of scenarios.entries()) {
    const dom = await show(scenario);

    const ids = new Map();
    const normalized = dom.replace(/_r_[a-z0-9]+_/g, id => { if (!ids.has(id)) ids.set(id, '_stable_id_' + ids.size); return ids.get(id); });
    actual[index] = createHash('sha256').update(normalized).digest('hex');
  }
  const fixture = path.join(root, 'frontend/test/fixtures/community-wallet-support.dom.json');
  if (process.env.QUALITY_CAPTURE_COMMUNITY_SCREENS === '1') {
    assert.equal(fs.existsSync(fixture), false, 'The original community/support/wallet screens cannot be overwritten');
    fs.writeFileSync(fixture, JSON.stringify(actual, null, 2));
  }
  assertCoverSnapshot(actual, JSON.parse(fs.readFileSync(fixture, 'utf8')), fixture);
});

async function assertChapterFormContract(scenario) {
  const text = await page.locator('#root').innerText();
  if (scenario.mode === 'edit-chapter' && scenario.authorLoading) {
    assert.match(text, /Đang tải thông tin chương truyện/);
    assert.equal(await page.locator('input').count(), 0);
    return;
  }
  if (scenario.mode === 'edit-chapter' && !scenario.chapter) {
    assert.match(text, /Không tìm thấy chương truyện/);
    assert.equal(await page.getByRole('link', { name: /Quay lại danh sách/ }).count(), 1);
    return;
  }
  const isNew = scenario.mode === 'new-chapter';
  const title = page.getByPlaceholder(isNew ? 'Ví dụ: Đại chiến Hắc Mộc Nhai...' : 'Nhập tiêu đề chương...');
  assert.equal(await title.inputValue(), isNew ? '' : scenario.chapter.pendingRevision?.title || scenario.chapter.title);
  assert.equal(await page.locator('input[type="number"]').first().isDisabled(), true);
  if (!isNew && scenario.chapter.status === 'HIDDEN') assert.doesNotMatch(text, /Hẹn giờ (đăng|cập nhật nội dung)/);
  else assert.match(text, isNew ? /Hẹn giờ đăng/ : /Hẹn giờ (đăng|cập nhật nội dung)/);
  assert.equal(await page.getByRole('button', { name: 'In đậm', exact: true }).count(), 1);
  assert.equal(await page.getByRole('button', { name: 'In nghiêng', exact: true }).count(), 1);
  if (isNew && scenario.authorError) assert.match(text, /Không thể tải danh sách tác phẩm/);
  if (isNew && scenario.authorLoading) assert.doesNotMatch(text, /Không thể tải danh sách tác phẩm/);
}

async function assertStoryEditContract(scenario) {
  assert.equal(await page.getByRole('heading', { name: 'Chỉnh sửa tác phẩm', exact: true }).count(), 1);
  const title = page.getByPlaceholder('VD: Vạn Cổ Đệ Nhất Thần');
  assert.equal(await title.inputValue(), scenario.entity.pendingRevision?.title || scenario.entity.title);
  assert.equal(await page.getByPlaceholder('van-co-de-nhat-than').inputValue(), scenario.entity.slug);
  assert.equal(await page.getByPlaceholder('Giới thiệu nội dung, bối cảnh và điểm hấp dẫn của tác phẩm...').inputValue(), scenario.entity.description);
  assert.equal(await page.getByRole('link', { name: 'Lịch sử chỉnh sửa', exact: true }).count(), 1);
  assert.equal(await page.getByRole('button', { name: 'Rút bản sửa', exact: true }).count(), scenario.entity.pendingRevision ? 1 : 0);
  assert.equal(await page.getByRole('button', { name: 'Hủy bản sửa', exact: true }).count(), scenario.entity.pendingRevision ? 1 : 0);
  await title.fill('Tên tác phẩm đã chỉnh');
  const submit = page.getByRole('button', { name: 'Gửi duyệt nội dung', exact: true });
  assert.equal(await submit.count(), 1);
  assert.equal(await submit.isEnabled(), true);
}

test('author forms/history preserve field values, scheduling, revisions and unchanged DOM', async () => {
  const story = { _id: 'qa-story', title: 'QA Story', slug: 'qa-story', status: 'PUBLISHED', visibility: 'PUBLIC', genreIds: [], tagIds: [], stats: {}, progressState: 'ONGOING', ageRating: 'ALL', description: 'QA description', authorNote: 'QA note' };
  const chapter = { _id: 'qa-chapter', storyId: 'qa-story', title: 'QA Chapter', content: '<p>Alpha beta</p>', chapterNumber: 2, isFree: true, coinPrice: 0, status: 'PUBLISHED', revisions: [] };
  const scenarios = [];
  for (const [mode, state] of combinations(
    ['new-chapter', 'edit-chapter', 'chapter-history', 'story-history', 'story-form'],
    [{}, { authorLoading: true }, { authorError: true }],
  )) scenarios.push({ mode, role: 'AUTHOR', ...state });
  for (const [status, pending] of combinations(
    ['DRAFT', 'PENDING_REVIEW', 'PUBLISHED', 'HIDDEN', 'REJECTED'],
    [false, true],
  )) {
    const revision = { _id: 'qa-revision', title: 'Pending QA', content: '<p>Pending content</p>', status: 'PENDING_REVIEW', isActive: true, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' };
    const values = authorFormData(story, chapter, status, pending, revision);
    for (const mode of ['new-chapter', 'edit-chapter', 'chapter-history', 'story-history', 'story-form']) {
      scenarios.push({ mode, ...values });
    }
  }
  const actual = {};
  for (const [index, scenario] of scenarios.entries()) {
    const dom = await show(scenario);
    if (scenario.mode === 'chapter-history' && scenario.chapterHistory?.items.length) {
      const heading = page.getByRole('heading', { level: 2, name: 'Chương 2', exact: true });
      assert.equal(await heading.count(), 1);
      assert.ok(await heading.evaluate(el => el.parentElement.classList.contains('whitespace-nowrap')));
    }
    if (scenario.mode === 'story-form' && scenario.edit) {
      await assertStoryEditContract(scenario);
      continue;
    }
    if (['new-chapter', 'edit-chapter'].includes(scenario.mode)) {
      await assertChapterFormContract(scenario);
      continue;
    }
    const ids = new Map();
    const normalized = dom.replace(/_r_[a-z0-9]+_/g, id => { if (!ids.has(id)) ids.set(id, '_stable_id_' + ids.size); return ids.get(id); });
    actual[index] = createHash('sha256').update(normalized).digest('hex');
  }
  const fixture = path.join(root, 'frontend/test/fixtures/author-forms-history.dom.json');
  if (process.env.QUALITY_CAPTURE_AUTHOR_FORMS === '1') {
    assert.equal(fs.existsSync(fixture), false, 'The original author forms/history contract cannot be overwritten');
    fs.writeFileSync(fixture, JSON.stringify(actual, null, 2));
  }
  const expected = JSON.parse(fs.readFileSync(fixture, 'utf8'));
  for (const [index, scenario] of scenarios.entries()) {
    if ((scenario.mode === 'story-form' && scenario.edit) || ['new-chapter', 'edit-chapter'].includes(scenario.mode)) delete expected[index];
  }
    assertCoverSnapshot(actual, expected, fixture);
});

test('header search preserves loading/error/hint/result states and ARIA links', async () => {
  await page.evaluate(() => window.localStorage.clear());
  for (const [searchLoading, searchError, searchedQuery, populated] of combinations(
    [false, true], [false, true], ['', 'Truyện QA'], [false, true],
  )) {
    await show({ mode: 'header-search', props: { open: true, defaultValue: 'Truyện QA hay' }, searchLoading, searchError, searchedQuery, suggestions: populated ? [{ _id: 'qa-story', slug: 'qa-story', title: 'QA Story', authorName: 'QA Author' }] : [] });
    const dialog = page.getByRole('dialog');
    assert.equal(await dialog.count(), 1);
    const input = page.getByRole('combobox');
    assert.equal(await input.inputValue(), 'Truyện QA hay');
    const status = page.getByRole('status');
    const expected = searchLoading ? 'Đang phân tích nội dung tìm kiếm…'
      : searchError ? 'Tìm kiếm chưa thành công. Vui lòng thử lại.'
      : !searchedQuery ? 'Nhấn Enter hoặc bấm biểu tượng tìm kiếm.'
      : populated ? '1 kết quả phù hợp' : 'Không tìm thấy truyện phù hợp.';
    assert.equal((await status.innerText()).trim(), expected);
    const describedBy = await input.getAttribute('aria-describedby');
    assert.equal(await status.getAttribute('id'), describedBy);
    const showResults = Boolean(searchedQuery) && !searchLoading && !searchError && populated;
    assert.equal(await page.getByRole('option').count(), showResults ? 1 : 0);
    assert.equal(await input.getAttribute('aria-expanded'), String(showResults));
    if (showResults) {
      assert.equal(await page.getByRole('listbox').getAttribute('id'), await input.getAttribute('aria-controls'));
      assert.equal(await page.getByRole('option').getByRole('link').getAttribute('href'), '/truyen/qa-story');
    }
  }
});

test('header search rejects a query below the character threshold', async () => {
  await show({ mode: 'header-search', props: { open: true, defaultValue: 'Truyện QA' } });
  assert.equal((await page.getByRole('status').innerText()).trim(), 'Nhập ít nhất 2/2 từ và 9/10 ký tự để tìm kiếm.');
  assert.equal(await page.getByRole('option').count(), 0);
});

test('header search preserves normalized submission and keyboard story navigation', async () => {
  await page.evaluate(() => window.localStorage.clear());
  await show({ mode: 'header-search', props: { defaultValue: 'Truyện QA' } });
  await page.locator('button[aria-haspopup="dialog"]').click();
  await page.getByRole('combobox').press('Enter');
  assert.deepEqual((await events()).filter(event => event.type === 'search'), []);
  await show({ mode: 'header-search', props: { defaultValue: '  Những   truyện   QA  ' } });
  await page.locator('button[aria-haspopup="dialog"]').click();
  assert.equal(await page.getByRole('status').innerText(), 'Nhấn Enter hoặc bấm biểu tượng tìm kiếm.');
  await page.getByRole('combobox').press('Enter');
  assert.deepEqual((await events()).filter(event => event.type === 'search'), [{ type: 'search', query: 'Những truyện QA' }]);
  await show({ mode: 'header-search', props: { defaultValue: 'Những truyện QA' }, searchedQuery: 'Những truyện QA', suggestions: [{ _id: 'qa-story', slug: 'qa-story', title: 'QA Story' }] });
  await page.locator('button[aria-haspopup="dialog"]').click();
  await page.getByRole('combobox').press('ArrowDown');
  await page.getByRole('combobox').press('Enter');
  assert.deepEqual((await events()).filter(event => event.type === 'navigate'), [{ type: 'navigate', href: '/truyen/qa-story' }]);
});

test('withdrawal buttons preserve action endpoints and prevent handling another manager request', async () => {
  const request = { _id: 'qa-withdrawal', authorId: 'qa-author', status: 'PENDING', coinAmount: 2000, exchangeRate: 100, payoutPercent: 70, amount: 140000, bankName: 'QA Bank', bankAccountNumber: '1234567890', bankAccountName: 'QA Author', note: '', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-02T00:00:00Z', history: [] };
  await show({ mode: 'withdrawal-detail', request, role: 'AUTHOR', user: { _id: 'qa-author', role: 'AUTHOR' }, admin: false });
  await page.getByRole('button', { name: 'Hủy yêu cầu', exact: true }).click();
  await page.getByRole('button', { name: 'Xác nhận hủy', exact: true }).click();
  assert.deepEqual(JSON.parse(JSON.stringify(await events())), [{ type: 'withdrawal-action', variables: { path: '/authors/me/withdrawals/qa-withdrawal/cancel' } }]);
  await show({ mode: 'withdrawal-detail', request, role: 'MANAGER', user: { _id: 'qa-viewer', role: 'MANAGER' }, admin: true, section: 'processing' });
  await page.getByRole('button', { name: 'Duyệt và nhận xử lý', exact: true }).click();
  assert.deepEqual(JSON.parse(JSON.stringify(await events())), [{ type: 'withdrawal-action', variables: { path: '/admin/withdrawals/qa-withdrawal/process' } }]);
  await show({ mode: 'withdrawal-detail', request: { ...request, status: 'PROCESSING', history: [{ status: 'PROCESSING', actorId: 'qa-other', at: request.createdAt, note: '' }] }, role: 'MANAGER', user: { _id: 'qa-viewer', role: 'MANAGER' }, admin: true, section: 'processing' });
  assert.equal(await page.getByRole('button', { name: 'Xác nhận đã chuyển tiền', exact: true }).count(), 0);
});

test('withdrawal views preserve amounts, statuses, assignment rules and loading/error/empty DOM', async () => {
  const scenarios = [];
  for (const [status, role, handlerId, section] of combinations(
    ['PENDING', 'PROCESSING', 'COMPLETED', 'REJECTED', 'CANCELLED'],
    ['AUTHOR', 'MANAGER', 'ADMIN'],
    ['qa-viewer', 'qa-other'],
    ['information', 'history', 'processing'],
  )) {
    const request = { _id: 'qa-withdrawal', authorId: { _id: 'qa-author', displayName: 'QA Author', email: 'qa@example.invalid' }, status, coinAmount: 2000, exchangeRate: 100, payoutPercent: 70, amount: 140000, bankName: 'QA Bank', bankAccountNumber: '1234567890', bankAccountName: 'QA Author', note: 'QA note', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-02T00:00:00Z', history: [{ status: 'PROCESSING', actorId: handlerId, at: '2026-12-02T00:00:00Z', note: 'QA processing' }] };
    const user = { _id: role === 'AUTHOR' ? 'qa-author' : 'qa-viewer', role };
    scenarios.push({ mode: 'withdrawal-detail', request, user, role, admin: role !== 'AUTHOR', section });
    if (section === 'information' && handlerId === 'qa-viewer') scenarios.push({ mode: 'withdrawal-list', withdrawals: [request], user, role, admin: role !== 'AUTHOR' }, { mode: 'admin-withdrawals', withdrawals: [request], user, role });
  }
  for (const [mode, state] of combinations(
    ['withdrawal-list', 'admin-withdrawals', 'withdrawal-detail'],
    [{}, { withdrawalLoading: true }, { withdrawalError: true }],
  )) scenarios.push({ mode, user: { _id: 'qa-viewer', role: 'ADMIN' }, role: 'ADMIN', admin: true, ...state });
  const actual = {};
  for (const [index, scenario] of scenarios.entries()) {
    const dom = await show(scenario);
    const ids = new Map();
    const normalized = dom.replace(/_r_[a-z0-9]+_/g, id => { if (!ids.has(id)) ids.set(id, '_stable_id_' + ids.size); return ids.get(id); });
    actual[index] = createHash('sha256').update(normalized).digest('hex');
  }
  const fixture = path.join(root, 'frontend/test/fixtures/withdrawal-views.dom.json');
  if (process.env.QUALITY_CAPTURE_WITHDRAWALS === '1') {
    assert.equal(fs.existsSync(fixture), false, 'The original withdrawal views cannot be overwritten');
    fs.writeFileSync(fixture, JSON.stringify(actual, null, 2));
  }
  assertCoverSnapshot(actual, JSON.parse(fs.readFileSync(fixture, 'utf8')), fixture);
});

test('home offers and payment return preserve loading/error/success/empty DOM', async () => {
  const scenarios = [];
  const packages = [{ _id: 'qa-package', name: 'QA Package', totalCoin: 200, price: 20000, isFeatured: true }];
  for (const role of [undefined, 'USER', 'AUTHOR']) for (const state of [{}, { packagesPending: true }, { packagesError: true }, { packages, policy: { exchangeRate: 100, payoutPercent: 70, minimumAmount: 100000 }, rankings: { items: [] } }]) scenarios.push({ mode: 'home-offers', role, ...state });
  for (const status of ['SUCCESS', 'PENDING', 'FAILED']) for (const refreshing of [false, true]) scenarios.push({ mode: 'payment-return', role: 'USER', searchParams: 'orderCode=QA001', refreshing, transaction: { orderCode: 'QA001', status, amount: 20000, totalCoin: 200, packageName: 'QA Package', createdAt: '2026-12-01T00:00:00Z' } });
  scenarios.push({ mode: 'payment-return' }, { mode: 'payment-return', searchParams: 'orderCode=QA001' }, { mode: 'payment-return', role: 'USER', searchParams: 'orderCode=QA001', pending: true }, { mode: 'payment-return', authLoading: true }, { mode: 'payment-return', role: 'USER', searchParams: 'vnp_TxnRef=QA001', queryError: { message: 'QA server error' } });
  const actual = {};
  for (const [index, scenario] of scenarios.entries()) actual[index] = createHash('sha256').update(await show(scenario)).digest('hex');
  const fixture = path.join(root, 'frontend/test/fixtures/home-payment.dom.json');
  if (process.env.QUALITY_CAPTURE_HOME_PAYMENT === '1') {
    assert.equal(fs.existsSync(fixture), false, 'The original home/payment DOM contract cannot be overwritten');
    fs.writeFileSync(fixture, JSON.stringify(actual, null, 2));
  }
  assertCoverSnapshot(actual, JSON.parse(fs.readFileSync(fixture, 'utf8')), fixture);
});

test('chapter moderation table preserves revision/status badges, pricing and conditional actions', async () => {
  const scenarios = [{ loading: true }, { items: [] }];
  for (const [status, revisionStatus, populated] of combinations(
    ['DRAFT', 'PENDING_REVIEW', 'PUBLISHED', 'REJECTED', 'HIDDEN'],
    [null, 'DRAFT', 'PENDING_REVIEW'],
    [false, true],
  )) scenarios.push({ items: [{ _id: 'qa-chapter', chapterNumber: 2, title: 'QA Chapter', status, isFree: !populated, coinPrice: populated ? 25 : 0, wordCount: 100, viewCount: 10, createdAt: '2020-01-01T00:00:00Z', storyId: populated ? { title: 'QA Story', authorId: { displayName: 'QA Author', email: 'qa@example.invalid' } } : 'qa-story', pendingRevision: revisionStatus ? { status: revisionStatus } : null }] });
  const actual = {};
  for (const [index, scenario] of scenarios.entries()) actual[index] = createHash('sha256').update(await show({ mode: 'chapter-table', ...scenario })).digest('hex');
  const fixture = path.join(root, 'frontend/test/fixtures/chapter-moderation-table.dom.json');
  if (process.env.QUALITY_CAPTURE_CHAPTER_TABLE === '1') {
    assert.equal(fs.existsSync(fixture), false, 'The original chapter table DOM cannot be overwritten');
    fs.writeFileSync(fixture, JSON.stringify(actual, null, 2));
  }
  assertCoverSnapshot(actual, JSON.parse(fs.readFileSync(fixture, 'utf8')), fixture);
});

test('forum HTML sanitizer preserves allowed markup, URL handling and local blob whitelist', async () => {
  const actual = await page.evaluate(() => {
    const api = window.forumContentApi;
    const urls = ['', 'https://example.invalid/qa', 'http://example.invalid', 'javascript:alert(1)', 'data:text/html,qa', 'blob:qa-local', '/uploads/qa.png', '/uploads/../secret', '/uploads/%2fqa.png', '/uploads/%zz', 'https://example.invalid/a b', '//example.invalid/qa'];
    const html = ['', '<p>QA <strong>bold</strong> <em>italic</em></p>', '<script>alert(1)</script><p onclick="qa()">Safe</p>', '<iframe src="https://example.invalid"></iframe>', '<p style="text-align:center;color:red" data-qa="1">QA</p>'];
    for (const url of urls) html.push(`<a href="${url}" target="_blank" rel="unsafe" title="QA">Link</a><img src="${url}" alt="QA" onerror="qa()" width="10">`);
    return { urls: urls.map(url => [url, api.safeForumUrl(url)]), html: html.map(value => [api.sanitizeForumHtml(value), api.sanitizeForumHtml(value, new Set(['blob:qa-local']))]), plain: api.plainToHtml('<QA> & "quotes"\nline') };
  });
  const fixture = path.join(root, 'frontend/test/fixtures/forum-sanitizer.json');
  if (process.env.QUALITY_CAPTURE_FORUM_SANITIZER === '1') {
    assert.equal(fs.existsSync(fixture), false, 'The original forum sanitizer contract cannot be overwritten');
    fs.writeFileSync(fixture, JSON.stringify(actual, null, 2));
  }
  assertCoverSnapshot(actual, JSON.parse(fs.readFileSync(fixture, 'utf8')), fixture);
  assert.equal(actual.urls.find(([url]) => url.startsWith('javascript:'))[1], false);
  assert.ok(actual.html.every(outputs => outputs.every(html => !html.includes('<script') && !html.includes('onerror='))));
});

test('reader widgets preserve locked/unlocked content, wallet boundaries, themes and toolbar states', async () => {
  const scenarios = [];
  for (const [walletBalance, isPending, isLoadingWallet] of combinations(
    [0, 24, 25, 26, 100],
    [false, true],
    [false, true],
  )) scenarios.push({ mode: 'reader-unlock', props: { walletBalance, isPending, isLoadingWallet, errorMessage: walletBalance === 0 ? 'QA error' : null } });
  scenarios.push({ mode: 'reader-unlock', props: { isOpen: false } }, { mode: 'reader-unlock', props: { unlockResult: { unlock: { coinPrice: 25, unlockedAt: '2026-12-01T00:00:00Z' }, wallet: { balance: 75 } } } });
  for (const [theme, shown, commentCount] of combinations(
    ['vintage', 'light', 'dark'],
    [false, true],
    [0, 99, 100],
  )) scenarios.push({ mode: 'reader-toolbar', props: { theme, showTts: shown, ttsActive: shown, showSettings: shown, showComments: shown, commentCount } });
  for (const [theme, isLocked, isAuthenticated, content] of combinations(
    ['vintage', 'light', 'dark'],
    [false, true],
    [false, true],
    ['', '<p>Alpha beta</p><p>Gamma delta</p>'],
  )) scenarios.push({ mode: 'reader-content', props: { theme, isLocked, isAuthenticated, content, coinPrice: 25 } });
  const actual = {};
  const changed = [];
  for (const [index, scenario] of scenarios.entries()) {
    const dom = await show(scenario);
    if (scenario.mode === 'reader-unlock' && scenario.props.walletBalance < 25 && !scenario.props.isLoadingWallet) {
      assert.equal(await page.locator('a[href="/nap-xu"]').count(), 1);
      assert.match(await page.locator('#root').innerText(), /Còn thiếu:/);
      assert.equal(await page.getByRole('button', { name: /Xác nhận mua/ }).count(), 0);
      changed.push(index); continue;
    }
    actual[index] = createHash('sha256').update(dom).digest('hex');
  }
  const fixture = path.join(root, 'frontend/test/fixtures/reader-widgets.dom.json');
  if (process.env.QUALITY_CAPTURE_READER_WIDGETS === '1') {
    assert.equal(fs.existsSync(fixture), false, 'The original reader widget DOM contract cannot be overwritten');
    fs.writeFileSync(fixture, JSON.stringify(actual, null, 2));
  }
  const expected = JSON.parse(fs.readFileSync(fixture, 'utf8'));
  for (const index of changed) delete expected[index];
  assert.deepEqual(actual, expected);
});

test('reader selection preserves paragraph indexes, selected-text suppression and highlight cleanup', async () => {
  await show({ mode: 'reader-content', props: { content: '<p>Alpha beta</p><p>Gamma delta</p>' } });
  await page.locator('[data-block-index="1"]').click();
  assert.deepEqual(await events(), [{ type: 'block', index: 1 }]);
  await page.evaluate(() => {
    window.uiEvents = [];
    const range = document.createRange(); range.selectNodeContents(document.querySelector('[data-block-index="0"]'));
    window.getSelection().removeAllRanges(); window.getSelection().addRange(range);
  });
  await page.locator('[data-block-index="0"]').dispatchEvent('click');
  assert.deepEqual(await events(), []);
  await page.evaluate(() => window.getSelection().removeAllRanges());
  await show({ mode: 'reader-content', props: { content: '<p>Alpha beta</p>', highlighting: true, activeBlockIndex: 0, activeText: 'Alpha' } });
  assert.equal(await page.evaluate(() => CSS.highlights.has('tts-sentence')), true);
  await show({ mode: 'reader-content', props: { content: '<p>Alpha beta</p>', highlighting: false } });
  assert.equal(await page.evaluate(() => CSS.highlights.has('tts-sentence')), false);
});

test('upload, coin-package form and story-card refactors preserve initial DOM and policy/error states', async () => {
  const scenarios = [];
  for (const [aspectRatio, value, disabled] of combinations(
    ['square', 'cover', 'any'],
    ['', 'https://qa.invalid/image.png'],
    [false, true],
  )) scenarios.push({ mode: 'image-uploader', props: { aspectRatio, value, disabled, label: 'QA image' } });
  for (const [entity, loading, policyState] of combinations(
    [null, { _id: 'qa-package', name: 'QA Package', price: 20000, coinAmount: 200, bonusCoin: 20, isActive: true, isFeatured: true, sortOrder: 3 }],
    [false, true],
    [{}, { policy: { exchangeRate: 100, payoutPercent: 70 } }, { policyPending: true }, { policyError: true }],
  )) scenarios.push({ mode: 'coin-package-form', entity, loading, ...policyState });
  for (const [status, revisionStatus, loading] of combinations(
    ['DRAFT', 'REJECTED', 'PENDING_REVIEW', 'PUBLISHED', 'HIDDEN'],
    [null, 'DRAFT', 'REJECTED', 'PENDING_REVIEW'],
    [false, true],
  )) scenarios.push({ mode: 'story-card', loading, entity: { _id: 'qa-story', title: 'QA Story', status, genreIds: [], tagIds: [], stats: { viewCount: 1234, chapterCount: 2 }, pendingRevision: revisionStatus ? { status: revisionStatus } : null } });
  const actual = {};
  for (const [index, scenario] of scenarios.entries()) {
    let dom = await show(scenario);
    if (scenario.mode === 'story-card') {
      // The new lifecycle action is verified below; retain the existing card contract.
      dom = await page.evaluate(() => {
        const copy = document.getElementById('root').cloneNode(true);
        copy.querySelectorAll('[data-story-lifecycle]').forEach(node => node.remove());
        return copy.innerHTML;
      });
    }
    actual[index] = createHash('sha256').update(dom).digest('hex');
  }
  const fixture = path.join(root, 'frontend/test/fixtures/upload-package-story-card.dom.json');
  if (process.env.QUALITY_CAPTURE_UPLOAD_PACKAGE === '1') {
    assert.equal(fs.existsSync(fixture), false, 'The original upload/package/card DOM contract cannot be overwritten');
    fs.writeFileSync(fixture, JSON.stringify(actual, null, 2));
  }
  assertCoverSnapshot(actual, JSON.parse(fs.readFileSync(fixture, 'utf8')), fixture);
});

test('story lifecycle deletes only never-published stories and toggles PRIVATE with confirmation', async () => {
  const entity = { _id: 'qa-story', title: 'QA Story', status: 'DRAFT', visibility: 'PUBLIC', stats: { chapterCount: 0 }, genreIds: [], tagIds: [] };
  for (const status of ['DRAFT', 'PENDING_REVIEW', 'REJECTED']) {
    await show({ mode: 'story-card', entity: { ...entity, status } });
    await page.getByRole('button', { name: 'Xóa tác phẩm', exact: true }).click();
    assert.deepEqual((await events()).filter(e => e.type === 'mutation').map(e => e.variables), ['qa-story']);
  }
  await show({ mode: 'story-card', confirmed: false, entity });
  await page.getByRole('button', { name: 'Xóa tác phẩm', exact: true }).click();
  assert.deepEqual(await events(), []);
  await show({ mode: 'story-card', entity: { ...entity, stats: { chapterCount: 2 } } });
  await page.getByRole('button', { name: 'Xóa tác phẩm', exact: true }).click();
  assert.deepEqual((await events()).filter(e => e.type === 'mutation').map(e => e.variables), ['qa-story']);
  for (const published of [{ status: 'PUBLISHED' }, { publishedAt: '2026-01-01' }, { hasBeenPublished: true }]) {
    await show({ mode: 'story-card', entity: { ...entity, ...published } });
    assert.equal(await page.getByRole('button', { name: 'Xóa tác phẩm', exact: true }).count(), 0);
    await page.getByRole('button', { name: 'Ẩn tác phẩm', exact: true }).click();
    assert.deepEqual((await events()).filter(e => e.type === 'mutation').map(e => e.variables), [{ id: 'qa-story', payload: { visibility: 'PRIVATE' } }]);
  }
  await show({ mode: 'story-card', entity: { ...entity, status: 'PUBLISHED', visibility: 'PRIVATE' } });
  await page.getByRole('button', { name: 'Hiện lại', exact: true }).click();
  assert.deepEqual((await events()).filter(e => e.type === 'mutation').map(e => e.variables), [{ id: 'qa-story', payload: { visibility: 'PUBLIC' } }]);
  await show({ mode: 'story-card', entity: { ...entity, status: 'PUBLISHED', visibility: 'PRIVATE', hiddenByModerator: true } });
  assert.equal(await page.getByRole('button', { name: 'Hiện lại', exact: true }).count(), 0);
  assert.equal(await page.getByText('Đang bị quản trị viên ẩn').count(), 1);
});

test('image URL mode keeps trimming, empty-input rejection and remove callbacks', async () => {
  await show({ mode: 'image-uploader', props: { value: '' } });
  await page.getByRole('button', { name: '🔗 Dán link' }).click();
  await page.locator('input[type="url"]').fill('  https://qa.invalid/cover.png  ');
  await page.getByRole('button', { name: 'Áp dụng', exact: true }).click();
  assert.deepEqual(await events(), [{ type: 'image', value: 'https://qa.invalid/cover.png' }]);
  await page.evaluate(() => { window.uiEvents = []; });
  await page.locator('input[type="url"]').fill('');
  await page.getByRole('button', { name: 'Áp dụng', exact: true }).click();
  assert.deepEqual(await events(), []);
});

test('moderation detail refactors preserve comment/story/chapter DOM and conditional actions', async () => {
  const scenarios = [];
  const story = { _id: 'qa-story', title: 'QA Story', slug: 'qa-story', authorId: { _id: 'qa-author', displayName: 'QA Author' }, visibility: 'PUBLIC', status: 'PUBLISHED', description: 'QA description', authorNote: 'QA note', stats: {}, genreIds: [], tagIds: [] };
  for (const [status, target, updating] of combinations(
    ['VISIBLE', 'HIDDEN', 'DELETED'],
    ['none', 'story', 'chapter', 'forum'],
    [false, true],
  )) {
    const comment = moderationComment(status, target, story);
    scenarios.push({ mode: 'comment-detail', entity: comment, updating }, { mode: 'comment-table', items: [comment], updating });
  }
  for (const [status, pending, loading] of combinations(
    ['DRAFT', 'PENDING_REVIEW', 'PUBLISHED', 'HIDDEN', 'REJECTED'],
    [false, true],
    [false, true],
  )) {
    const chapter = { _id: 'qa-chapter', title: 'QA Chapter', chapterNumber: 2, content: '<p>QA chapter content</p>', status, storyId: story, isFree: !pending, coinPrice: pending ? 25 : 0, rejectReason: 'QA rejection', pendingRevision: pending ? { status: 'PENDING_REVIEW', title: 'QA Pending', content: '<p>QA pending content</p>' } : null };
    scenarios.push({ mode: 'admin-chapter-detail', entity: chapter, loading });
    scenarios.push({ mode: 'admin-story-detail', entity: { ...story, status, visibility: loading ? 'PRIVATE' : 'PUBLIC', isPendingReview: pending, pendingRevision: chapter.pendingRevision } });
  }
  scenarios.push({ mode: 'comment-detail', entity: null }, { mode: 'comment-table', loading: true }, { mode: 'comment-table', items: [] }, { mode: 'admin-chapter-detail', entity: null }, { mode: 'admin-story-detail', entity: null });
  const actual = {};
  for (const [index, scenario] of scenarios.entries()) actual[index] = createHash('sha256').update(await show(scenario)).digest('hex');
  const fixture = path.join(root, 'frontend/test/fixtures/moderation-details.dom.json');
  if (process.env.QUALITY_CAPTURE_MODERATION_DETAILS === '1') {
    assert.equal(fs.existsSync(fixture), false, 'The original moderation DOM contract cannot be overwritten');
    fs.writeFileSync(fixture, JSON.stringify(actual, null, 2));
  }
  assertCoverSnapshot(actual, JSON.parse(fs.readFileSync(fixture, 'utf8')), fixture);
});

test('comment moderation preserves status/delete callback order and cancel behavior', async () => {
  const entity = { _id: 'qa-comment', userId: { displayName: 'QA User' }, content: 'QA', status: 'VISIBLE', replyCount: 0, createdAt: '2026-12-01T00:00:00Z' };
  await show({ mode: 'comment-detail', entity });
  await page.getByRole('button', { name: 'Ẩn bình luận' }).click();
  assert.deepEqual(await events(), [{ type: 'status', id: entity._id, status: 'HIDDEN' }]);
  await show({ mode: 'comment-detail', entity, confirmed: false });
  await page.getByRole('button', { name: 'Xóa vĩnh viễn' }).click();
  assert.deepEqual(await events(), []);
  await show({ mode: 'comment-detail', entity, confirmed: true });
  await page.getByRole('button', { name: 'Xóa vĩnh viễn' }).click();
  assert.deepEqual(await events(), [{ type: 'DeletePermanent', id: entity._id }, { type: 'close' }]);
});

test('critical modal refactors preserve confirmation, preview and revision DOM across loading/error/empty states', async () => {
  const cases = [];
  for (const [action, newRole, open] of combinations(
    ['ban', 'unban', 'changeRole'],
    ['', 'ADMIN', 'AUTHOR', 'UNKNOWN'],
    [false, true],
  )) cases.push({ mode: 'confirm-action', modal: { open, action, newRole, displayName: 'QA Reader' } });
  const chapter = { _id: 'qa-chapter', chapterNumber: 2, title: 'Official QA', content: '<p>Official content</p>', status: 'PUBLISHED', isFree: true, coinPrice: 0 };
  cases.push({ mode: 'chapter-preview', chapter: null });
  for (const [status, content] of combinations(
    ['DRAFT', 'PENDING_REVIEW', 'REJECTED', 'APPROVED'],
    ['', '<p></p>', '<p>Revision QA</p>'],
  )) {
    const revision = { _id: 'qa-revision', chapterId: 'qa-chapter', title: 'Revision QA', content, status, isFree: false, coinPrice: 25, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-02T00:00:00Z', rejectReason: 'QA reason', reviewerId: { displayName: 'QA Reviewer' } };
    for (const state of [{}, { loading: true }, { error: true }]) cases.push({ mode: 'chapter-preview', chapter, detail: { ...chapter, pendingRevision: revision }, ...state });
    for (const [active, mutating] of combinations(
      [false, true],
      [false, true],
    )) cases.push({ mode: 'revision-detail', revision, active, mutating });
  }
  cases.push({ mode: 'chapter-preview', chapter }, { mode: 'chapter-preview', chapter, detail: { ...chapter, content: '', isFree: false, coinPrice: 5 } }, { mode: 'revision-detail', revision: null });
  const actual = {};
  for (const [index, scenario] of cases.entries()) actual[index] = createHash('sha256').update(await show(scenario)).digest('hex');
  const fixture = path.join(root, 'frontend/test/fixtures/critical-modals.dom.json');
  if (process.env.QUALITY_CAPTURE_CRITICAL_MODALS === '1') {
    assert.equal(fs.existsSync(fixture), false, 'The original modal DOM contract cannot be overwritten');
    fs.writeFileSync(fixture, JSON.stringify(actual, null, 2));
  }
  assertCoverSnapshot(actual, JSON.parse(fs.readFileSync(fixture, 'utf8')), fixture);
});

test('confirmation modal preserves confirm, cancel and inner-click propagation', async () => {
  for (const action of ['ban', 'unban', 'changeRole']) {
    await show({ mode: 'confirm-action', modal: { open: true, action, newRole: 'AUTHOR', displayName: 'QA Reader' } });
    await page.locator('.admin-dialog').click({ position: { x: 5, y: 5 } });
    assert.deepEqual(await events(), []);
    await page.locator('.admin-dialog button').last().click();
    assert.deepEqual(await events(), [{ type: 'confirm' }]);
    await page.evaluate(() => { window.uiEvents = []; });
    await page.locator('.admin-dialog-overlay').dispatchEvent('click');
    assert.deepEqual(await events(), [{ type: 'close' }]);
  }
});

test('taxonomy tables preserve loading/empty/populated DOM, row numbers, dates and entity-specific columns', async () => {
  const actual = {};
  const rows = [
    { _id: 'qa-1', name: 'Tên QA', slug: 'ten-qa', isActive: true, createdAt: '2026-12-10T10:00:00Z', description: 'Mô tả QA' },
    { _id: 'qa-2', name: 'Tên & <QA>', slug: 'ten-2', isActive: false, createdAt: '', description: '' },
    { _id: 'qa-3', name: 'Ngày lỗi', slug: 'ngay-loi', isActive: true, createdAt: 'invalid-date' },
  ];
  for (const mode of ['category-table', 'tag-table']) for (const loading of [false, true]) for (const [pageIndex, pagination] of [{}, { page: 1, limit: 1 }, { page: 3, limit: 25 }].entries()) for (const [rowIndex, items] of [[], rows.slice(0, 1), rows].entries()) {
    const dom = await show({ mode, loading, items, ...pagination });
    actual[`${mode}/${loading}/${pageIndex}/${rowIndex}`] = createHash('sha256').update(dom).digest('hex');
  }
  if (process.env.QUALITY_CAPTURE_TABLES === '1') {
    assert.equal(fs.existsSync(tableFixturePath), false, 'The original taxonomy table baseline cannot be overwritten');
    fs.writeFileSync(tableFixturePath, JSON.stringify(actual, null, 2));
  }
  assert.deepEqual(actual, JSON.parse(fs.readFileSync(tableFixturePath, 'utf8')));
});

test('taxonomy table edit/delete keep the original row object even during a refresh', async () => {
  const items = [{ _id: 'qa-1', name: 'QA1', slug: 'qa-1', isActive: true, marker: 1 }, { _id: 'qa-2', name: 'QA2', slug: 'qa-2', isActive: false, marker: 2 }];
  for (const mode of ['category-table', 'tag-table']) {
    await show({ mode, loading: true, items });
    const label = mode === 'category-table' ? 'thể loại' : 'thẻ tag';
    await page.getByTitle(`Chỉnh sửa ${label}`, { exact: true }).nth(1).click();
    await page.getByTitle(`Xóa ${label}`, { exact: true }).nth(0).click();
    assert.deepEqual(await events(), [{ type: 'edit', item: items[1], sameReference: true }, { type: 'delete', item: items[0], sameReference: true }]);
  }
});

test('profile panels preserve role visibility, author statistics, request notes and button states', async () => {
  const actual = {};
  const coverUrl = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
  const profiles = [undefined, null, { penName: 'Bút danh QA', biography: '', storyCount: 0, followerCount: 0, totalViews: 0 }, { penName: 'QA có hồ sơ', biography: 'Tiểu sử QA', storyCount: 12, followerCount: 34, totalViews: 567, coverUrl }];
  const requests = [undefined, null, ...['PENDING', 'APPROVED', 'REJECTED'].flatMap(status => [undefined, 'Ghi chú QA'].map(adminNote => ({ status, penName: 'Tên đăng ký QA', adminNote })))];
  for (const role of ['AUTHOR', 'USER', 'ADMIN', 'MANAGER', 'UNKNOWN']) for (const [profileIndex, profile] of profiles.entries()) for (const [requestIndex, request] of requests.entries()) {
    const dom = await show({ mode: 'profile-role', role, profile, request });
    actual[`${role}/${profileIndex}/${requestIndex}`] = createHash('sha256').update(dom).digest('hex');
  }
  if (process.env.QUALITY_CAPTURE_PROFILE === '1') {
    assert.equal(fs.existsSync(profileFixturePath), false, 'The original profile panel baseline cannot be overwritten');
    fs.writeFileSync(profileFixturePath, JSON.stringify(actual, null, 2));
  }
  assert.deepEqual(actual, JSON.parse(fs.readFileSync(profileFixturePath, 'utf8')));
});

test('profile panel buttons preserve author, registration and management navigation', async () => {
  const scenarios = [
    { role: 'AUTHOR', profile: { penName: 'QA' }, id: 'btn-quan-ly-tac-pham', href: '/tac-gia/tong-quan' },
    ...[undefined, 'PENDING', 'APPROVED', 'REJECTED'].map(status => ({ role: 'USER', request: status ? { status, penName: 'QA' } : undefined, id: 'btn-go-author-register', href: '/tac-gia/dang-ky' })),
    ...['ADMIN', 'MANAGER'].map(role => ({ role, id: 'btn-go-admin-panel', href: '/quan-ly/duyet-tac-gia' })),
  ];
  for (const scenario of scenarios) {
    await show({ mode: 'profile-role', ...scenario });
    await page.locator(`#${scenario.id}`).click();
    assert.deepEqual(await events(), [{ type: 'navigate', href: scenario.href }]);
  }
  await show({ mode: 'profile-role', role: 'AUTHOR', profile: null });
  assert.equal(await page.getByRole('button').count(), 0);
});

test('empty bookshelf preserves full DOM and destinations for tabs, filtering and unread states', async () => {
  const actual = {};
  for (const tab of ['STORY', 'UPDATES', 'AUTHOR']) for (const filtering of [false, true]) for (const unread of [undefined, false, true]) for (const showAll of [false, true]) {
    const scenario = { mode: 'follows-empty', tab, filtering, unread, showAll };
    const dom = await show(scenario);
    actual[JSON.stringify(scenario)] = { sha256: createHash('sha256').update(dom).digest('hex'), hrefs: await page.locator('a').evaluateAll(links => links.map(link => link.getAttribute('href'))) };
  }
  if (process.env.QUALITY_CAPTURE_FOLLOWS === '1') {
    assert.equal(fs.existsSync(followsFixturePath), false, 'The original bookshelf baseline cannot be overwritten');
    fs.writeFileSync(followsFixturePath, JSON.stringify(actual, null, 2));
  }
  assert.deepEqual(actual, JSON.parse(fs.readFileSync(followsFixturePath, 'utf8')));
});

test('empty bookshelf preserves reset precedence and show-all update callbacks', async () => {
  for (const tab of ['STORY', 'UPDATES', 'AUTHOR']) {
    await show({ mode: 'follows-empty', tab, filtering: true, unread: true, showAll: true });
    await page.getByRole('button', { name: tab === 'UPDATES' ? 'Xóa bộ lọc' : 'Xóa bộ lọc tìm kiếm', exact: true }).click();
    assert.deepEqual(await events(), [{ type: 'reset' }]);
  }
  await show({ mode: 'follows-empty', tab: 'UPDATES', filtering: false, unread: true, showAll: true });
  await page.getByRole('button', { name: 'Xem tất cả cập nhật', exact: true }).click();
  assert.deepEqual(await events(), [{ type: 'show-all' }]);
  await show({ mode: 'follows-empty', tab: 'UPDATES', filtering: false, unread: true, showAll: false });
  assert.equal(await page.getByRole('button').count(), 0);
  assert.equal(await page.getByRole('link').getAttribute('href'), '/truyen');
});

test('management filters and pagination preserve frozen DOM, selections and boundary states', async () => {
  const actual = {};
  const scenarios = [];
  for (const [mode, status, loading, search] of combinations(
    ['category-filter', 'tag-filter'],
    ['ALL', 'ACTIVE', 'INACTIVE'],
    [false, true],
    ['', 'QA'],
  )) scenarios.push({ mode, status, loading, search, total: 123 });
  for (const [mode, tab, populated] of combinations(
    ['comment-filter', 'rating-filter'],
    ['ALL', 'VISIBLE', 'HIDDEN', 'DELETED'],
    [false, true],
  )) scenarios.push({ mode, tab, loading: populated, counts: populated ? { total: 1234, visible: 1000, hidden: 0, deleted: 8 } : undefined, search: populated ? 'QA' : '', sort: populated ? 'OLDEST' : 'NEWEST', star: populated ? 3 : undefined });
  for (const [mode, [page, totalPages]] of combinations(
    ['category-pagination', 'tag-pagination'],
    [[1, 0], [1, 1], [1, 2], [2, 2], [1, 10], [5, 10], [10, 10]],
  )) scenarios.push({ mode, page, totalPages });
  for (const scenario of scenarios) {
    const dom = await show(scenario);
    actual[JSON.stringify(scenario)] = { sha256: createHash('sha256').update(dom).digest('hex'), selects: await page.locator('select').evaluateAll(selects => selects.map(select => select.value)) };
  }
  if (process.env.QUALITY_CAPTURE_FILTERS === '1') {
    assert.equal(fs.existsSync(filterFixturePath), false, 'The original filter/pagination baseline cannot be overwritten');
    fs.writeFileSync(filterFixturePath, JSON.stringify(actual, null, 2));
  }
  assert.deepEqual(actual, JSON.parse(fs.readFileSync(filterFixturePath, 'utf8')));
});

test('taxonomy filters retain search, clear, status and refresh callbacks including loading refresh', async () => {
  for (const mode of ['category-filter', 'tag-filter']) {
    await show({ mode, search: 'QA', loading: true });
    await page.locator('input').fill('Tên mới');
    await page.getByTitle('Xóa tìm kiếm').click();
    await page.locator('select').selectOption('INACTIVE');
    await page.getByRole('button', { name: 'Làm mới', exact: true }).click();
    assert.deepEqual(await events(), [{ type: 'search', value: 'Tên mới' }, { type: 'search', value: '' }, { type: 'status', value: 'INACTIVE' }, { type: 'refresh' }]);
  }
});

test('comment/rating filters retain tabs, sorting, star reset and disabled refreshing', async () => {
  for (const mode of ['comment-filter', 'rating-filter']) {
    await show({ mode });
    await page.getByRole('button', { name: 'Đang bị ẩn', exact: true }).click();
    await page.locator('input').fill('QA mới');
    await page.locator('select').last().selectOption('OLDEST');
    await page.getByTitle('Làm mới dữ liệu').click();
    const expected = [{ type: 'tab', value: 'HIDDEN' }, { type: 'search', value: 'QA mới' }, { type: 'sort', value: 'OLDEST' }, { type: 'refresh' }];
    if (mode === 'rating-filter') {
      await page.locator('select').first().selectOption('5');
      await page.locator('select').first().selectOption('');
      expected.push({ type: 'star', value: 5 }, { type: 'star', value: undefined });
    }
    assert.deepEqual(await events(), expected);
    await show({ mode, loading: true });
    assert.equal(await page.getByTitle('Làm mới dữ liệu').isDisabled(), true);
  }
});

test('taxonomy pagination retains ellipses and previous/next/numeric callbacks', async () => {
  for (const mode of ['category-pagination', 'tag-pagination']) {
    await show({ mode, page: 5, totalPages: 10 });
    assert.equal(await page.getByText('...', { exact: true }).count(), 2);
    await page.getByRole('button', { name: '← Trước', exact: true }).click();
    await page.getByRole('button', { name: 'Sau →', exact: true }).click();
    await page.getByRole('button', { name: '10', exact: true }).click();
    assert.deepEqual(await events(), [{ type: 'page', value: 4 }, { type: 'page', value: 6 }, { type: 'page', value: 10 }]);
    await show({ mode, page: 1, totalPages: 10 });
    assert.equal(await page.getByRole('button', { name: '← Trước', exact: true }).isDisabled(), true);
    await show({ mode, page: 10, totalPages: 10 });
    assert.equal(await page.getByRole('button', { name: 'Sau →', exact: true }).isDisabled(), true);
  }
});

test('sidebar preserves role visibility, selected routes, collapsed/mobile markup and badges', async () => {
  const actual = {};
  for (const role of ['ADMIN', 'MANAGER', 'USER', 'AUTHOR', null]) for (const collapsed of [false, true]) for (const populated of [false, true]) {
    const scenario = { mode: 'sidebar', role, collapsed, mobileOpen: populated, pathname: populated ? '/quan-ly/truyen/qa' : '/quan-ly', ...(populated ? { pendingCounts: { stories: 143, chapters: 4, support: 2, forum: 1, authors: 3, reports: 5, withdrawals: 6, transactions: 7 } } : {}) };
    const dom = await show(scenario);
    const badges = await page.locator('nav a[aria-label*="việc chờ xử lý"] > span[aria-hidden]').allTextContents();
    const expected = !populated || !['ADMIN', 'MANAGER'].includes(role) ? [] :
      ['1', '3', '99+', '4', '5', '2', '6', ...(role === 'ADMIN' ? ['7'] : [])];
    assert.deepEqual(badges.sort(), expected.sort());
    actual[`${role}/${collapsed}/${populated}`] = { sha256: createHash('sha256').update(dom).digest('hex'), hrefs: await page.locator('nav a').evaluateAll(links => links.map(link => link.getAttribute('href'))) };
  }
  if (process.env.QUALITY_CAPTURE_SIDEBAR === '1') {
    assert.equal(fs.existsSync(sidebarFixturePath), false, 'The original role/DOM baseline cannot be overwritten');
    fs.writeFileSync(sidebarFixturePath, JSON.stringify(actual, null, 2));
  }
  assertCoverSnapshot(actual, JSON.parse(fs.readFileSync(sidebarFixturePath, 'utf8')), sidebarFixturePath);
});

test('sidebar retains navigation-close, collapse and logout callback ordering', async () => {
  await show({ mode: 'sidebar', role: 'ADMIN', mobileOpen: true });
  await page.getByLabel('Thu gọn menu', { exact: true }).click();
  await page.getByLabel('Đóng menu', { exact: true }).click();
  await page.locator('nav a[href="/quan-ly/truyen"]').click();
  await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
  await page.waitForFunction(() => window.uiEvents.some(event => event.type === 'navigate'));
  assert.deepEqual(await events(), [{ type: 'toggle' }, { type: 'mobile-close' }, { type: 'mobile-close' }, { type: 'mobile-close' }, { type: 'logout' }, { type: 'navigate', href: '/dang-nhap' }]);
});

test('taxonomy dialogs preserve their complete DOM for closed, create, edit and loading states', async () => {
  const actual = {};
  for (const mode of ['category-form', 'tag-form']) for (const loading of [false, true]) for (const edit of [false, true]) {
    const entity = edit ? { _id: 'qa-existing', name: 'Tên QA', slug: 'duong-qa', description: 'Giới thiệu QA', isActive: false } : undefined;
    actual[`${mode}/${loading}/${edit}`] = await show({ mode, loading, entity });
  }
  for (const mode of ['category-form', 'tag-form']) actual[`${mode}/closed`] = await show({ mode, open: false });
  if (process.env.QUALITY_CAPTURE_TAXONOMY === '1') {
    assert.equal(fs.existsSync(taxonomyFixturePath), false, 'A frozen dialog baseline must never be overwritten');
    fs.writeFileSync(taxonomyFixturePath, JSON.stringify(actual, null, 2));
  }
  fs.writeFileSync(path.join(root, '.quality/admin-ui/dialog-actual.json'), JSON.stringify(actual, null, 2));
  assert.deepEqual(actual, JSON.parse(fs.readFileSync(taxonomyFixturePath, 'utf8')));
});

test('chapter/story statistics preserve complete DOM for every active filter and pending-alert state', async () => {
  const actual = {};
  for (const mode of ['chapter-stats', 'story-stats']) for (const filter of ['ALL', 'PENDING_REVIEW', 'PUBLISHED', 'REJECTED', 'HIDDEN', 'DRAFT']) for (const populated of [false, true]) {
    const counts = populated ? { all: 12345, pending: 4, published: 100, rejected: 2, draft: 6, hidden: 3 } : undefined;
    actual[`${mode}/${filter}/${populated}`] = await show({ mode, filter, counts });
  }
  if (process.env.QUALITY_CAPTURE_UI === '1') {
    assert.equal(fs.existsSync(fixturePath), false, 'A frozen DOM baseline must never be overwritten');
    fs.mkdirSync(path.dirname(fixturePath), { recursive: true });
    fs.writeFileSync(fixturePath, JSON.stringify(actual, null, 2));
  }
  assert.deepEqual(actual, JSON.parse(fs.readFileSync(fixturePath, 'utf8')));
});

test('all moderation statistic cards preserve click, Enter and Space filter callbacks', async () => {
  for (const mode of ['chapter-stats', 'story-stats']) {
    await show({ mode });
    const cards = page.getByRole('button');
    assert.equal(await cards.count(), 6);
    for (let index = 0; index < 6; index++) {
      await cards.nth(index).click();
      await cards.nth(index).press('Enter');
      await cards.nth(index).press('Space');
    }
    assert.deepEqual(await events(), ['ALL', 'PENDING_REVIEW', 'PUBLISHED', 'REJECTED', 'HIDDEN', 'DRAFT'].flatMap(tab => Array.from({ length: 3 }, () => ({ type: 'filter', tab }))));
  }
});

for (const mode of ['category-form', 'tag-form']) {
  test(`${mode}: generates slugs until manually edited and sends the original payload`, async () => {
    await show({ mode });
    const inputs = page.locator('input[type="text"]');
    await inputs.nth(0).fill('  Đường Mới  ');
    assert.equal(await inputs.nth(1).inputValue(), 'duong-moi');
    await inputs.nth(1).fill('Đường Riêng');
    await inputs.nth(0).fill('  Tên Cuối  ');
    assert.equal(await inputs.nth(1).inputValue(), 'duong-rieng');
    if (mode === 'category-form') await page.locator('textarea').fill('  Giới thiệu  ');
    await page.locator('input[type="checkbox"]').uncheck();
    await page.locator('button[type="submit"]').click();
    await page.waitForFunction(() => window.uiEvents.some(e => e.type === 'close'));
    assert.deepEqual(await events(), [{ type: 'submit', data: { name: 'Tên Cuối', slug: 'duong-rieng', ...(mode === 'category-form' ? { description: 'Giới thiệu' } : {}), isActive: false } }, { type: 'close' }]);
  });

  test(`${mode}: validates boundaries, renders API errors and keeps failed submissions open`, async () => {
    await show({ mode, failure: { message: ['QA lỗi tên', 'QA lỗi slug'] } });
    const name = page.locator('input[type="text"]').first();
    await name.fill('a');
    await page.locator('form').evaluate(form => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    await page.getByText(mode === 'category-form' ? 'Tên thể loại phải từ 2 đến 50 ký tự' : 'Tên thẻ tag phải từ 2 đến 50 ký tự', { exact: true }).waitFor();
    assert.deepEqual(await events(), []);
    await name.fill('QA hợp lệ');
    await page.locator('button[type="submit"]').click();
    await page.getByText('QA lỗi tên, QA lỗi slug', { exact: true }).waitFor();
    assert.equal((await events()).filter(e => e.type === 'close').length, 0);
  });

  test(`${mode}: retains edits by entity key, resets for another entity and disables saving while loading`, async () => {
    const entity = { _id: 'first', name: 'Tên cũ', slug: 'duong-cu', description: 'QA', isActive: true };
    await show({ mode, entity });
    const inputs = page.locator('input[type="text"]');
    await inputs.nth(0).fill('Tên đang sửa');
    await show({ mode, entity: { ...entity, name: 'Tên từ máy chủ' } }, true);
    assert.equal(await inputs.nth(0).inputValue(), 'Tên đang sửa');
    assert.equal(await inputs.nth(1).inputValue(), 'duong-cu');
    await show({ mode, entity: { ...entity, _id: 'second', name: 'Tác phẩm khác' }, loading: true }, true);
    assert.equal(await inputs.nth(0).inputValue(), 'Tác phẩm khác');
    assert.equal(await page.locator('button[type="submit"]').isDisabled(), true);
    await show({ mode, open: false }, true);
    assert.equal(await page.locator('#root').innerHTML(), '');
  });
}

test('the real components completed all interactions without browser errors', () => assert.deepEqual(failures, []));

function authorFormData(story, chapter, status, pending, revision) {
  return { role: 'AUTHOR', myStories: { items: [story] }, chapters: { items: [chapter] }, chapter: { ...chapter, status, pendingRevision: pending ? revision : null }, searchParams: 'story=qa-story', edit: true, entity: { ...story, status, pendingRevision: pending ? revision : null }, revisions: pending ? [revision] : [], chapterHistory: { items: pending ? [{ ...revision, chapterId: { _id: 'qa-chapter', chapterNumber: 2 }, storyId: story }] : [], total: pending ? 1 : 0, totalPages: 1 } };
}

function moderationComment(status, target, story) {
  return { _id: 'qa-comment', content: 'QA content', status, replyCount: target === 'none' ? 0 : 2, createdAt: '2026-12-01T00:00:00Z', userId: { _id: 'qa-user', displayName: 'QA User', role: 'USER' }, replyToUserId: target === 'none' ? null : { displayName: 'QA Reply' }, storyId: ['story', 'chapter'].includes(target) ? story : null, chapterId: target === 'chapter' ? { chapterNumber: 2, title: 'QA Chapter' } : null, forumPostId: target === 'forum' ? { _id: 'qa-forum', title: 'QA Forum', slug: 'qa-forum' } : null };
}
