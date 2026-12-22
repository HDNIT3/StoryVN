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
const fixture = path.join(root, '.quality/catalog-forum-filters/fixture');
const evidence = path.join(root, '.quality/catalog-forum-filters/evidence');
const origin = 'http://127.0.0.1:4347';
let server, browser, page;
const errors = [], requests = [];
const rows = Array.from({ length: 13 }, (_, index) => ({
  _id: `post-${index}`, slug: `bai-${index}`, title: `Bài viết ${index}`,
  content: 'Một câu chuyện để cùng chia sẻ và thảo luận về những trang sách yêu thích.',
  contentFormat: 'plain', status: 'VISIBLE', userId: { _id: 'author', displayName: 'Người kể chuyện', role: index === 0 ? 'ADMIN' : index === 12 ? 'MANAGER' : 'USER' },
  createdAt: new Date(Date.UTC(2026, 11, index + 1)).toISOString(),
  viewCount: 100 - index, likeCount: index === 3 ? 5 : 0, commentCount: index === 2 ? 50 : 0,
}));

before(async () => {
  await fs.mkdir(fixture, { recursive: true });
  await fs.mkdir(evidence, { recursive: true });
  await fs.writeFile(path.join(fixture, 'hydrate.html'), '<div id="root"></div><script type="module" src="/hydrate.jsx"></script>');
  await fs.writeFile(path.join(fixture, 'hydrate.jsx'), `
    import { renderToString } from 'react-dom/server.browser';
    import { hydrateRoot } from 'react-dom/client';
    import { StoryFilterDialog } from '../../../frontend/features/stories/components/public/StoryFilterDialog';
    const root = document.getElementById('root');
    const selected = location.search === '?selected';
    const filters = { genre: selected ? 'genre-id' : '', tag: selected ? 'magic' : '', progressState: '', sortBy: 'views',
      sortOptions: [], progressOptions: [], onApply() {} };
    root.innerHTML = renderToString(<StoryFilterDialog {...filters} genres={[]} tags={[]} loadingTags />);
    window.hydrationErrors = [];
    hydrateRoot(root, <StoryFilterDialog {...filters}
      genres={[{ _id: 'genre-id', slug: 'fantasy', name: 'Huyền huyễn' }]}
      tags={[{ slug: 'magic', name: 'Phép thuật' }]} loadingTags={false} />,
      { onRecoverableError: error => window.hydrationErrors.push(error.message) });
  `);
  await fs.writeFile(path.join(fixture, 'index.html'), '<html lang="vi" style="--font-story-serif: Georgia; --font-plus-jakarta: Arial; --font-be-vietnam-pro: Arial"><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div><script type="module" src="/entry.jsx"></script></body></html>');
  await fs.writeFile(path.join(fixture, 'entry.jsx'), `
    import React from 'react'; import { createRoot } from 'react-dom/client';
    import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
    import { ForumView } from '../../../frontend/features/forum/components/ForumView';
    import { PublicStoriesListView } from '../../../frontend/features/stories/components/public/PublicStoriesListView';
    window.authenticated = true;
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 0 } } });
    createRoot(document.getElementById('root')).render(<QueryClientProvider client={client}>{location.pathname.startsWith('/truyen') ? <PublicStoriesListView /> : <ForumView />}</QueryClientProvider>);
  `);
  await fs.writeFile(path.join(fixture, 'hooks.jsx'), `
    import { useSyncExternalStore } from 'react';
    const subscribe = listener => { addEventListener('popstate', listener); return () => removeEventListener('popstate', listener); };
    export const useSearchParams = () => new URLSearchParams(useSyncExternalStore(subscribe, () => location.search));
    export const useRouter = () => ({ push: href => { history.pushState({}, '', href); dispatchEvent(new Event('popstate')); } });
    export const useAuth = () => ({ isAuthenticated: window.authenticated, user: window.authenticated ? { _id: 'reader' } : null, isLoading: false });
    export const useLoginHref = () => '/dang-nhap';
    export const useAllCategories = () => ({ data: [{ _id: 'fantasy-id', slug: 'fantasy', name: 'Huyền huyễn' }] });
    export const useTags = () => ({ data: { items: [{ slug: 'phieu-luu', name: 'Phiêu lưu' }] }, isLoading: false });
    export const useFollowStatusBatch = () => ({ data: {} });
    export const useToggleFollow = () => ({ mutate: () => {}, isPending: false });
    export const ReportContentModal = () => null;
  `);
  await fs.writeFile(path.join(fixture, 'stories.js'), `export { storyService } from '../../../frontend/features/stories/services/story.service'; export { storyKeys } from '../../../frontend/features/stories/queries/story.keys';`);
  await fs.writeFile(path.join(fixture, 'next-image.jsx'), `
    import React from 'react';
    export default function Image({ src, alt, fill, className, style, sizes }) {
      return <img src={typeof src === 'string' ? src : src.src} alt={alt} className={className} sizes={sizes}
        style={{ ...(fill ? { position: 'absolute', inset: 0, width: '100%', height: '100%' } : {}), ...style }} />;
    }
  `);
  await fs.writeFile(path.join(fixture, 'api.js'), `
    export const API_BASE_URL = location.origin + '/api';
    export const getApiErrorMessage = (error, fallback) => error.message || fallback;
    const send = async (method, url) => { const response = await fetch('/api' + url, { method }); if (!response.ok) throw new Error('API offline'); return response.json(); };
    export default { get: url => send('GET', url), post: url => send('POST', url), delete: url => send('DELETE', url) };
  `);
  const hooks = ['@/features/categories', '@/features/tags', '@/features/follows', '@/features/reports', '@/lib/context/AuthContext', '@/lib/hooks/useLoginHref', 'next/navigation'];
  server = await createServer({
    configFile: false, root: fixture, cacheDir: path.join(fixture, '.vite'),
    server: { host: '127.0.0.1', port: 4347, strictPort: true, fs: { allow: [root] } },
    resolve: { alias: [
      ...hooks.map(find => ({ find, replacement: path.join(fixture, 'hooks.jsx') })),
      { find: /^@\/features\/stories$/, replacement: path.join(fixture, 'stories.js') },
      { find: '@/lib/api', replacement: path.join(fixture, 'api.js') },
      { find: 'next/link', replacement: path.join(root, 'frontend/test/fixtures/ui/next-link.jsx') },
      { find: 'next/image', replacement: path.join(fixture, 'next-image.jsx') },
      { find: '@', replacement: path.join(root, 'frontend') },
      ...['react-dom', 'react', '@tanstack/react-query'].map(find => ({ find, replacement: path.join(root, 'frontend/node_modules', find) })),
    ] }, define: { 'process.env': '{}' }, esbuild: { jsx: 'automatic', jsxImportSource: 'react' },
  });
  await server.listen();
  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || chromium.executablePath(), headless: true });
  page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.clock.setFixedTime(new Date('2026-12-20T05:00:00Z'));
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    requests.push({ path: url.pathname, params: Object.fromEntries(url.searchParams), method: route.request().method() });
    if (url.pathname === '/api/forum/posts') {
      let items = rows.filter(row => !url.searchParams.get('search') || `${row.title} ${row.userId.displayName}`.toLowerCase().includes(url.searchParams.get('search').toLowerCase()));
      if (url.searchParams.has('startDate')) items = items.filter(row => row.createdAt.slice(0, 10) >= url.searchParams.get('startDate') && row.createdAt.slice(0, 10) <= url.searchParams.get('endDate'));
      const role = url.searchParams.get('authorRole');
      if (role) items = items.filter(row => row.userId.role === role);
      const field = { views: 'viewCount', likes: 'likeCount', comments: 'commentCount' }[url.searchParams.get('sortBy')];
      items.sort((a, b) => field ? b[field] - a[field] : b.createdAt.localeCompare(a.createdAt));
      const total = items.length, current = Number(url.searchParams.get('page') || 1);
      return route.fulfill({ json: { success: true, data: { items: items.slice((current - 1) * 10, current * 10), pagination: { page: current, total, totalPages: Math.ceil(total / 10) } } } });
    }
    if (url.pathname === '/api/stories' || url.pathname === '/api/stories/for-you') return route.fulfill({ json: { success: true, data: { personalized: true, items: [], pagination: { totalItems: 0, totalPages: 1 } } } });
    return route.fulfill({ json: { success: true, data: [] } });
  });
  const cssPath = path.join(root, 'frontend/app/globals.css');
  const css = await postcss([tailwind({ base: path.join(root, 'frontend') })]).process(await fs.readFile(cssPath, 'utf8'), { from: cssPath });
  await fs.writeFile(path.join(fixture, 'style.css'), css.css);
}, { timeout: 120000 });
after(async () => { await browser?.close(); await server?.close(); });
const open = async url => { await page.goto(origin + url); await page.addStyleTag({ url: origin + '/style.css' }); };
const latest = path => requests.filter(request => request.path === path).at(-1);

test('story filters hydrate with categories already cached by the header', async () => {
  await page.goto(origin + '/hydrate.html');
  await page.getByRole('button', { name: 'Thể loại', exact: true }).click({ timeout: 6000 });
  await page.getByRole('checkbox', { name: 'Huyền huyễn' }).waitFor({ timeout: 6000 });
  assert.deepEqual(await page.evaluate(() => window.hydrationErrors), []);
  await page.goto(origin + '/hydrate.html?selected');
  await page.getByRole('button', { name: 'Thể loại: Huyền huyễn' }).click({ timeout: 6000 });
  assert.deepEqual(await page.evaluate(() => window.hydrationErrors), []);
  assert.ok(await page.getByRole('checkbox', { name: 'Huyền huyễn' }).isChecked());
  await page.getByRole('button', { name: 'Đóng', exact: true }).click();
  await page.getByRole('button', { name: 'Thẻ: Phép thuật' }).click();
  assert.ok(await page.getByRole('checkbox', { name: 'Phép thuật' }).isChecked());
});

test('forum sidebar distinguishes staff posts and resets pagination', async () => {
  await open('/dien-dan');
  await page.getByRole('button', { name: 'Sau', exact: true }).click();
  await page.getByText('Trang 2 / 2').waitFor();
  const filters = page.getByRole('group', { name: 'Lọc theo người đăng' });
  for (const [label, role] of [['Ban quản trị', 'ADMIN'], ['Quản lý', 'MANAGER']]) {
    await filters.getByRole('button', { name: label }).click();
    await page.waitForFunction(() => document.querySelectorAll('article').length === 1);
    await page.locator('article').getByText(label, { exact: true }).waitFor();
    assert.equal(latest('/api/forum/posts').params.authorRole, role);
    assert.equal(latest('/api/forum/posts').params.page, '1');
  }
  await filters.getByRole('button', { name: 'Tất cả' }).click();
  await page.waitForFunction(() => document.querySelectorAll('article').length === 10);
});

test('forum filters search all pages, sort, reset pagination, combine posting dates and clear', async () => {
  await open('/dien-dan');
  await page.getByRole('heading', { name: 'Bài viết 12', exact: true }).waitFor();
  assert.equal(await page.getByLabel('Sắp xếp bài viết').isVisible(), true);
  await page.waitForFunction(() => {
    const image = document.querySelector('header .story-banner-art img');
    return image?.complete && image.naturalWidth > 0;
  });
  const banner = await page.locator('header').boundingBox();
  assert.ok(await page.locator('#forum-heading').evaluate(element => parseFloat(getComputedStyle(element).fontSize)) >= 28);
  const filter = await page.getByRole('region', { name: 'Lọc bài viết', exact: true }).boundingBox();
  assert.ok(Math.abs(banner.width - filter.width) <= 2);
  const search = await page.getByRole('searchbox').boundingBox();
  const sort = await page.getByLabel('Sắp xếp bài viết').boundingBox();
  const date = await page.getByLabel('Thời gian đăng', { exact: true }).boundingBox();
  assert.ok(Math.abs(search.y - sort.y) < 10 && Math.abs(sort.y - date.y) < 10, 'search, sort and date should share a desktop row');
  assert.equal(await page.getByText('Cùng giữ diễn đàn văn minh', { exact: true }).count(), 0);
  assert.ok((await page.locator('aside').innerText()).length < 120);
  await page.screenshot({ path: path.join(evidence, 'forum-desktop-horizontal.png'), fullPage: false });
  await page.getByRole('button', { name: 'Sau', exact: true }).click();
  await page.getByText('Trang 2 / 2').waitFor();
  await page.getByRole('searchbox').fill('Bài viết 0');
  await page.getByRole('button', { name: 'Tìm kiếm', exact: true }).click();
  await page.getByRole('heading', { name: 'Bài viết 0', exact: true }).waitFor();
  assert.equal(latest('/api/forum/posts').params.page, '1');
  assert.equal(latest('/api/forum/posts').params.search, 'Bài viết 0');
  await page.getByRole('button', { name: 'Xóa bộ lọc', exact: true }).click();
  await page.getByRole('heading', { name: 'Bài viết 12', exact: true }).waitFor();
  for (const [sort, title] of [['views', 'Bài viết 0'], ['likes', 'Bài viết 3'], ['comments', 'Bài viết 2']]) {
    await page.getByLabel('Sắp xếp bài viết').selectOption(sort);
    await page.waitForFunction(title => document.querySelector('article h2')?.textContent === title, title);
    assert.equal(latest('/api/forum/posts').params.sortBy, sort);
  }
  await page.getByLabel('Thời gian đăng', { exact: true }).selectOption('custom');
  await page.getByLabel('Từ ngày', { exact: true }).fill('2026-12-02');
  await page.locator('input[type=date]').nth(1).fill('2026-12-03');
  await page.getByRole('button', { name: 'Áp dụng', exact: true }).click();
  await page.waitForFunction(() => document.querySelectorAll('article').length === 2);
  assert.deepEqual(latest('/api/forum/posts').params, { startDate: '2026-12-02', endDate: '2026-12-03', page: '1', limit: '10', sortBy: 'comments' });
  await page.screenshot({ path: path.join(evidence, 'forum-desktop.png'), fullPage: true });
  await page.getByRole('button', { name: 'Xóa bộ lọc', exact: true }).click();
  await page.getByRole('heading', { name: 'Bài viết 12', exact: true }).waitFor();
  assert.equal(latest('/api/forum/posts').params.startDate, undefined);
  assert.equal(latest('/api/forum/posts').params.sortBy, 'newest');
});

test('forum mobile filters are reachable, date shortcuts work, layout fits narrow screens and 200% equivalent zoom', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open('/dien-dan');
  await page.getByRole('heading', { name: 'Bài viết 12', exact: true }).waitFor();
  assert.equal(await page.getByLabel('Sắp xếp bài viết').isVisible(), true);
  await page.getByLabel('Sắp xếp bài viết').selectOption('likes');
  await page.getByLabel('Thời gian đăng', { exact: true }).selectOption('last-7');
  await page.waitForFunction(() => document.body.textContent.includes('Không tìm thấy bài viết phù hợp.'));
  assert.ok(latest('/api/forum/posts').params.startDate);
  await page.getByRole('button', { name: 'Xóa bộ lọc', exact: true }).click();
  await page.getByRole('heading', { name: 'Bài viết 12', exact: true }).waitFor();
  await page.screenshot({ path: path.join(evidence, 'forum-mobile.png'), fullPage: true });
  for (const width of [320, 640]) {
    await page.setViewportSize({ width, height: 900 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  }
});

test('personalized catalog keeps its scope while sorting by every metric, retaining filters and removing redundant relevance and breadcrumb', async () => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await open('/truyen');
  await Promise.all([
    page.waitForResponse(response => response.url().includes('/api/stories/for-you')),
    page.getByRole('button', { name: 'Dành cho bạn', exact: true }).click(),
  ]);
  await page.getByRole('button', { name: 'Sắp xếp: Mới xuất bản', exact: true }).waitFor();
  assert.equal(new URL(page.url()).searchParams.get('view'), 'for-you');
  assert.equal(await page.locator('[aria-current="page"]').count(), 0);
  assert.equal(latest('/api/stories/for-you').params.sortBy, 'published');
  assert.equal(await page.getByText('Phù hợp nhất', { exact: true }).count(), 0);
  for (const [label, sort] of [['Mới xuất bản', 'published'], ['Mới cập nhật', 'updated'], ['Lượt đọc nhiều nhất', 'views'], ['Nhiều chương nhất', 'chapters'], ['Đánh giá cao nhất', 'rating']]) {
    await page.getByRole('button', { name: /^Sắp xếp:/ }).click();
    await page.getByRole('radio', { name: label, exact: true }).check();
    const sortChanged = new URL(page.url()).searchParams.get('sortBy') !== sort;
    await Promise.all([
      sortChanged ? page.waitForResponse(response => response.url().includes('/api/stories/for-you?') && new URL(response.url()).searchParams.get('sortBy') === sort) : Promise.resolve(),
      page.getByRole('button', { name: 'Áp dụng', exact: true }).click(),
    ]);
    await page.waitForFunction(sort => new URL(location.href).searchParams.get('sortBy') === sort, sort);
    assert.equal(latest('/api/stories/for-you').params.sortBy, sort);
    assert.equal(new URL(page.url()).searchParams.get('view'), 'for-you');
    assert.equal(await page.getByRole('button', { name: 'Dành cho bạn', exact: true }).getAttribute('aria-pressed'), 'true');
  }
  await page.getByRole('button', { name: /^Thể loại/ }).click();
  await page.getByRole('checkbox', { name: 'Huyền huyễn', exact: true }).check();
  await page.getByRole('dialog').getByRole('button', { name: 'Trạng thái', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Đang ra', exact: true }).check();
  await page.getByRole('button', { name: /^Áp dụng/ }).click();
  await page.waitForFunction(() => location.search.includes('ONGOING'));
  await page.getByRole('button', { name: 'Sắp xếp: Đánh giá cao nhất' }).click();
  assert.equal(await page.getByRole('radio', { name: 'Phù hợp nhất', exact: true }).count(), 0);
  await page.getByRole('radio', { name: 'Lượt đọc nhiều nhất', exact: true }).check();
  await page.getByRole('button', { name: /^Áp dụng/ }).click();
  await page.getByRole('button', { name: 'Sắp xếp: Lượt đọc nhiều nhất' }).waitFor();
  const params = new URL(page.url()).searchParams;
  assert.equal(params.get('genre'), 'fantasy');
  assert.equal(params.get('progressState'), 'ONGOING');
  assert.equal(params.get('sortBy'), 'views');
  assert.equal(params.get('view'), 'for-you');
  await page.getByRole('button', { name: 'Tất cả truyện', exact: true }).click();
  await page.waitForFunction(() => !location.search.includes('view=for-you'));
  assert.equal(new URL(page.url()).searchParams.get('sortBy'), 'views');
  await page.getByRole('button', { name: 'Dành cho bạn', exact: true }).click();
  await page.waitForFunction(() => location.search.includes('view=for-you'));
  assert.equal(new URL(page.url()).searchParams.get('sortBy'), 'views');
  await page.screenshot({ path: path.join(evidence, 'catalog-personalized.png'), fullPage: true });
  assert.deepEqual(errors, []);
});
