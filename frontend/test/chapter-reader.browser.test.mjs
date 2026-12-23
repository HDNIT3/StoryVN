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
const fixture = path.join(root, '.quality/chapter-reader-review/fixture');
const evidence = path.join(root, '.quality/chapter-reader-review');
const origin = 'http://127.0.0.1:4349';
let server, browser, page, unlocked = false;
let views = {}, requests = [];
let failReplyPage = 0;
const errors = [];
const measurements = [];
const chapter = number => ({
  _id: `chapter-${number}`, chapterNumber: Number(number), title: `Chương thử ${number}`,
  content: number === '2' && !unlocked ? '' : '<p><span style="color:#000;background-color:#fff">Một đoạn truyện dễ đọc trên mọi màu nền.</span></p><p>Đoạn thứ hai để kiểm tra điều hướng.</p>',
  isFree: number !== '2', coinPrice: number === '2' ? 10 : 0, isUnlocked: number !== '2' || unlocked,
  wordCount: 20, viewCount: views[number] ?? 0, createdAt: '2026-12-01',
  story: { _id: 'story-reader', slug: 'reader-test', title: 'Truyện kiểm thử', authorId: 'author' },
  prevChapter: Number(number) > 1 ? { chapterNumber: Number(number) - 1, title: 'Trước' } : null,
  nextChapter: Number(number) < 3 ? { chapterNumber: Number(number) + 1, title: 'Sau' } : null,
  chaptersList: [1, 2, 3].map(chapterNumber => ({ chapterNumber, title: `Chương ${chapterNumber}`, isFree: chapterNumber !== 2 })),
});
const comment = {
  _id: 'comment-parent', storyId: 'story-reader', chapterId: { _id: 'chapter-1', chapterNumber: 1 },
  userId: { _id: 'other-reader', displayName: 'Bạn đọc khác', role: 'USER' },
  content: 'Bình luận cần đủ tương phản trên nền tối.', status: 'VISIBLE', replyCount: 1,
  createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z',
};

before(async () => {
  await fs.mkdir(fixture, { recursive: true });
  await fs.writeFile(path.join(fixture, 'index.html'), '<html lang="vi" style="--font-story-serif: Georgia; --font-plus-jakarta: Arial; --font-be-vietnam-pro: Arial; --story-header-height: 0px"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div><script type="module" src="/entry.jsx"></script></body></html>');
  await fs.writeFile(path.join(fixture, 'entry.jsx'), `
    import React, { useState } from 'react'; import { createRoot } from 'react-dom/client';
    import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
    import { ChapterReaderView } from '../../../frontend/features/chapters/components/reader/ChapterReaderView';
    import { AuthorChaptersListView } from '../../../frontend/features/author/components/chapters/AuthorChaptersListView';
    import { SupportCenterView } from '../../../frontend/features/support/components/SupportCenterView';
    import { StoryDetailView } from '../../../frontend/features/stories/components/detail/StoryDetailView';
    import { CommentRepliesList } from '../../../frontend/features/comments/components/CommentRepliesList';
    const initial = ${JSON.stringify(chapter('1'))};
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    window.readerQueryClient = client;
    function App() { const [number, setNumber] = useState('1'); window.readerNavigate = setNumber;
      if (location.pathname === '/author-list') return <AuthorChaptersListView />;
      if (location.pathname === '/support-list') return <SupportCenterView />;
      if (location.pathname === '/story-list') return <StoryDetailView slug="reader-test" />;
      if (location.pathname === '/reply-list') return <CommentRepliesList parentId="many-replies" targetCommentId={new URLSearchParams(location.search).get('target')} onReplyTo={() => {}} />;
      return <ChapterReaderView slug="reader-test" chapterNumber={number} initialChapter={number === '1' ? initial : undefined} />;
    }
    createRoot(document.getElementById('root')).render(<React.StrictMode><QueryClientProvider client={client}><App /></QueryClientProvider></React.StrictMode>);
  `);
  await fs.writeFile(path.join(fixture, 'hooks.jsx'), `
    import React, { lazy, Suspense } from 'react';
    export const useAuth = () => ({ isAuthenticated: !location.search.includes('guest=1'), user: location.search.includes('guest=1') ? null : { _id: 'reader', displayName: 'Bạn đọc', role: 'USER' }, isLoading: false });
    export const useLoginHref = () => '/dang-nhap';
    export const useSearchParams = () => new URLSearchParams(location.search);
    export const useRouter = () => ({ push: href => { const number = href.split('/chuong/')[1]?.split(/[?#]/)[0]; if(number) window.readerNavigate(number); }, replace: () => {} });
    export const useParams = () => ({ slug: 'reader-test' });
    export const useFollowStatus = () => ({ data: { isFollowing: false } });
    export const useToggleFollow = () => ({ mutate: () => {} });
    export const useSubmitReport = () => ({ mutateAsync: async () => {}, isPending: false });
    export const useMyWallet = () => ({ data: { balance: 100 }, isLoading: false });
    export const walletKeys = { all: ['wallet'] };
    const record = () => {}; export const useRecordReading = () => ({ mutate: record });
    export const useConfirmDialog = () => async () => true;
    export const ReportContentModal = () => null;
    export default function dynamic(loader) { const Component = lazy(() => loader().then(component => ({ default: component.default ?? component }))); return props => <Suspense fallback={null}><Component {...props} /></Suspense>; }
  `);
  await fs.writeFile(path.join(fixture, 'chapters.js'), `export { chapterService } from '../../../frontend/features/chapters/services/chapter.service'; export { chapterKeys } from '../../../frontend/features/chapters/queries/chapter.keys'; export * from '../../../frontend/features/chapters/queries/useChapterQueries';`);
  await fs.writeFile(path.join(fixture, 'stories.js'), `export { storyKeys } from '../../../frontend/features/stories/queries/story.keys'; export { storyService } from '../../../frontend/features/stories/services/story.service'; export { useMyStories } from '../../../frontend/features/stories/queries/useStoryQueries';`);
  await fs.writeFile(path.join(fixture, 'api.js'), `
    export const API_BASE_URL = location.origin + '/api';
    export const getApiErrorMessage = (error, fallback) => error.message || fallback;
    const send = async (method, url, body) => { const response = await fetch('/api' + url, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }); if(!response.ok) throw new Error('API error'); return response.json(); };
    export default { upload: async (url, body) => (await fetch('/api' + url, { method: 'POST', body })).json(), get: url => send('GET', url), post: (url, body) => send('POST', url, body), patch: (url, body) => send('PATCH', url, body), delete: url => send('DELETE', url) };
  `);
  const hooks = ['@/lib/context/AuthContext', '@/lib/hooks/useLoginHref', '@/features/wallet', '@/features/follows', '@/features/reading-history', '@/components/ui/ConfirmDialog', '@/features/reports', 'next/navigation', 'next/dynamic'];
  server = await createServer({ configFile: false, root: fixture, cacheDir: path.join(fixture, '.vite'),
    server: { host: '127.0.0.1', port: 4349, strictPort: true, fs: { allow: [root] } },
    resolve: { alias: [
      ...hooks.map(find => ({ find, replacement: path.join(fixture, 'hooks.jsx') })),
      { find: /^@\/features\/chapters$/, replacement: path.join(fixture, 'chapters.js') },
      { find: /^@\/features\/stories$/, replacement: path.join(fixture, 'stories.js') },
      { find: '@/lib/api', replacement: path.join(fixture, 'api.js') },
      { find: 'next/link', replacement: path.join(root, 'frontend/test/fixtures/ui/next-link.jsx') },
      { find: 'next/image', replacement: path.join(root, 'frontend/test/fixtures/ui/next-image.jsx') },
      { find: '@', replacement: path.join(root, 'frontend') },
      ...['react-dom', 'react', '@tanstack/react-query'].map(find => ({ find, replacement: path.join(root, 'frontend/node_modules', find) })),
    ] }, define: { 'process.env': '{}' }, esbuild: { jsx: 'automatic', jsxImportSource: 'react' },
  });
  await server.listen();
  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || chromium.executablePath(), headless: true });
  page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url()), method = route.request().method();
    requests.push({ path: url.pathname, search: url.search, method });
    const reading = url.pathname.match(/\/chapters\/story\/reader-test\/chapter\/(\d+)/);
    if (reading) return route.fulfill({ json: { success: true, data: chapter(reading[1]) } });
    const longChapters = Array.from({ length: 201 }, (_, index) => ({ _id: `chapter-${index + 1}`, chapterNumber: index + 1, title: index === 200 ? 'Cuộc hẹn cuối' : `Hành trình ${index + 1}`, status: 'DRAFT', isFree: true, createdAt: '2026-12-01' }));
    if (url.pathname === '/api/chapters/story/reader-test' || url.pathname === '/api/chapters') {
      const publicList = url.pathname !== '/api/chapters';
      const limit = Number(url.searchParams.get('limit') || 20), search = url.searchParams.get('search')?.toLocaleLowerCase() || '';
      let items = longChapters.filter(item => !search || item.title.toLocaleLowerCase().includes(search) || String(item.chapterNumber) === search);
      if (url.searchParams.get('order') === 'desc') items.reverse();
      const total = items.length, totalPages = Math.max(1, Math.ceil(total / limit));
      const around = Number(url.searchParams.get('aroundChapter'));
      const pageNumber = Math.min(Number(url.searchParams.get('page')) || (around ? Math.floor(Math.max(0, items.findIndex(item => item.chapterNumber === around)) / limit) + 1 : 1), totalPages);
      if (url.searchParams.has('page') || around) items = items.slice((pageNumber - 1) * limit, pageNumber * limit);
      return route.fulfill({ json: { success: true, data: { items, total, page: pageNumber, limit, totalPages, stats: publicList ? undefined : { totalChapters: 201, published: 0, pending: 0, draft: 201 }, story: { _id: 'story-1', title: 'Truyện thử', slug: 'reader-test' } } } });
    }
    if (url.pathname === '/api/stories/my') {
      const page = Number(url.searchParams.get('page') || 1);
      const items = page === 1
        ? Array.from({ length: 100 }, (_, i) => ({ _id: 'other-' + i, slug: 'other-' + i, title: 'Other ' + i, status: 'PUBLISHED' }))
        : [{ _id: 'story-1', slug: 'reader-test', title: 'Truyện thử', status: 'PUBLISHED', stats: { chapterCount: 201 } }];
      return route.fulfill({ json: { success: true, data: { items, pagination: { page, limit: 100, totalItems: 101, totalPages: 2, hasNextPage: page < 2, hasPrevPage: page > 1 } } } });
    }
    if (url.pathname === '/api/stories/reader-test') return route.fulfill({ json: { success: true, data: { _id: 'story-1', slug: 'reader-test', title: 'Truyện thử', description: 'Giới thiệu truyện', genres: [], tags: [], author: { _id: 'author', displayName: 'Tác giả' }, stats: { chapterCount: 201, viewCount: 0, ratingCount: 0 }, sameGenreStories: [] } } });
    if (url.pathname.includes('recommendations')) return route.fulfill({ json: { success: true, data: { items: [] } } });
    if (url.pathname === '/api/support/tickets/me') {
      const pageNumber = Number(url.searchParams.get('page') || 1);
      const tickets = Array.from({ length: 21 }, (_, index) => ({ _id: `ticket-${index + 1}`, ticketCode: `TEST${index + 1}`, subject: `Yêu cầu ${index + 1}`, status: 'OPEN', topic: 'ACCOUNT', email: 'reader@example.invalid', message: `Nội dung ${index + 1}`, messages: [], createdAt: '2026-12-01', updatedAt: '2026-12-01' }));
      return route.fulfill({ json: { success: true, data: { items: tickets.slice((pageNumber - 1) * 20, pageNumber * 20), pagination: { page: pageNumber, totalPages: 2, total: 21, limit: 20 } } } });
    }
    if (url.pathname === '/api/comments/many-replies/replies') {
      const pageNumber = Number(url.searchParams.get('page') || 1);
      if (pageNumber === failReplyPage) { failReplyPage = 0; return route.fulfill({ status: 500, json: { message: 'Test failure' } }); }
      const replies = Array.from({ length: 51 }, (_, index) => ({ ...comment, _id: `many-${index + 1}`, parentId: 'many-replies', content: `Trả lời thứ ${index + 1}` }));
      return route.fulfill({ json: { success: true, data: { items: replies.slice((pageNumber - 1) * 10, pageNumber * 10), pagination: { page: pageNumber, totalPages: 6, totalItems: 51, limit: 10 } } } });
    }
    if (url.pathname === '/api/comments/many-51') return route.fulfill({ json: { success: true, data: { ...comment, _id: 'many-51', parentId: 'many-replies', content: 'Trả lời thứ 51' } } });
    const viewed = url.pathname.match(/\/chapters\/chapter-(\d+)\/view/);
    if (viewed) { views[viewed[1]] = (views[viewed[1]] ?? 0) + 1; return route.fulfill({ json: { success: true, data: { viewCount: views[viewed[1]] } } }); }
    if (url.pathname.endsWith('/unlock')) { unlocked = true; return route.fulfill({ json: { success: true, data: { chapter: chapter('2'), wallet: { balance: 90 }, unlock: { coinPrice: 10 } } } }); }
    if (url.pathname.endsWith('/comments')) return route.fulfill({ json: { success: true, data: { items: [comment], pagination: { page: 1, totalPages: 2, totalItems: 16, limit: 15 } } } });
    if (url.pathname.endsWith('/replies')) return route.fulfill({ json: { success: true, data: { items: [{ ...comment, _id: 'reply-1', parentId: comment._id, userId: { _id: 'reader', displayName: 'Bạn đọc', role: 'USER' }, content: 'Phản hồi có thể sửa trên nền tối.', replyCount: 0 }], pagination: { page: 1, totalPages: 1, totalItems: 1 } } } });
    return route.fulfill({ json: { success: true, data: {} } });
  });
  const cssPath = path.join(root, 'frontend/app/globals.css');
  const css = await postcss([tailwind({ base: path.join(root, 'frontend') })]).process(await fs.readFile(cssPath, 'utf8'), { from: cssPath });
  await fs.writeFile(path.join(fixture, 'style.css'), css.css);
}, { timeout: 120000 });
after(async () => { await fs.writeFile(path.join(evidence, 'contrast-metrics.json'), JSON.stringify(measurements, null, 2)); await browser?.close(); await server?.close(); });
async function openReader(search = '') {
  requests = []; views = {}; unlocked = false; errors.length = 0;
  await page.goto(origin + '/truyen/reader-test/chuong/1' + search);
  await page.addStyleTag({ url: origin + '/style.css' });
  await page.getByRole('heading', { name: 'Chương 1: Chương thử 1', exact: true }).waitFor();
  await page.getByText('1 lượt đọc', { exact: true }).waitFor();
}
async function contrast(locator) {
  const ratio = await locator.evaluate(element => {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1;
    const context = canvas.getContext('2d');
    const rgba = text => { context.clearRect(0, 0, 1, 1); context.fillStyle = text; context.fillRect(0, 0, 1, 1); const values = [...context.getImageData(0, 0, 1, 1).data]; values[3] /= 255; return values; };
    const fg = rgba(getComputedStyle(element).color);
    let surface = [255, 255, 255];
    const layers = []; let node = element;
    while (node) { layers.push(rgba(getComputedStyle(node).backgroundColor)); node = node.parentElement; }
    for (const layer of layers.reverse()) { const alpha = layer[3] ?? 1; surface = surface.map((value, index) => layer[index] * alpha + value * (1 - alpha)); }
    const lum = color => color.slice(0, 3).map(value => { value /= 255; return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4; }).reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
    const ink = surface.map((value, index) => fg[index] * fg[3] + value * (1 - fg[3]));
    return (Math.max(lum(ink), lum(surface)) + 0.05) / (Math.min(lum(ink), lum(surface)) + 0.05);
  });
  measurements.push({ label: await locator.evaluate(element => element.getAttribute('aria-label') || element.textContent.trim().slice(0, 90) || element.tagName), ratio });
  return ratio;
}
async function drawerReady() {
  await page.waitForFunction(() => {
    const drawer = document.querySelector('aside[aria-label="Khung bình luận chương"]');
    if (!drawer || drawer.getAttribute('aria-hidden') === 'true') return false;
    const bounds = drawer.getBoundingClientRect();
    return Math.abs(bounds.right - innerWidth) < 1;
  });
}

test('one view per displayed visit despite SSR initial data, Strict Mode, repeated fetches and chapter navigation', async () => {
  await openReader('?guest=1');
  assert.equal(views['1'], 1);
  for (let attempt = 0; attempt < 3; attempt++) await page.evaluate(() => window.readerQueryClient.refetchQueries({ queryKey: ['chapters', 'reading'] }));
  assert.equal(views['1'], 1);
  await page.evaluate(() => window.readerNavigate('3'));
  await page.getByRole('heading', { name: 'Chương 3: Chương thử 3', exact: true }).waitFor();
  await page.getByText('1 lượt đọc', { exact: true }).waitFor();
  assert.equal(views['3'], 1);
  await page.evaluate(() => window.readerNavigate('1'));
  await page.getByText('2 lượt đọc', { exact: true }).waitFor();
  assert.equal(views['1'], 2);
  assert.deepEqual(errors, []);
});

test('unlocking paid content counts its displayed view once, including unlock-triggered refetches', async () => {
  await openReader();
  await page.evaluate(() => window.readerNavigate('2'));
  await page.getByRole('button', { name: 'Mở khóa chương (10 Xu)', exact: true }).click();
  assert.equal(views['2'] ?? 0, 0);
  await page.getByRole('button', { name: 'Xác nhận mua (10 Xu)', exact: true }).click();
  await page.getByText('Mở khóa chương thành công!', { exact: true }).waitFor();
  await page.getByText('1 lượt đọc', { exact: true }).waitFor();
  await page.evaluate(() => window.readerQueryClient.refetchQueries({ queryKey: ['chapters', 'reading'] }));
  assert.equal(views['2'], 1);
  assert.equal(requests.filter(request => request.path.endsWith('/chapter-2/view')).length, 1);
  assert.deepEqual(errors, []);
});

test('dark reader keeps settings, toolbars, comments, replies, editors and pagination readable', async () => {
  await openReader();
  await page.getByRole('button', { name: 'Cài đặt giao diện đọc', exact: true }).click();
  await page.getByRole('button', { name: 'Tối dịu mắt', exact: true }).click();
  await page.waitForSelector('[data-reader-theme="dark"]');
  await page.waitForFunction(() => {
    const reader = document.querySelector('[data-reader-theme="dark"]');
    const button = [...document.querySelectorAll('button')].find(element => element.textContent.trim() === 'Mộc mạc');
    return reader && button && getComputedStyle(reader).backgroundColor === 'rgb(32, 34, 40)' && getComputedStyle(button).color === 'rgb(184, 192, 208)';
  });
  for (const label of ['Màu nền', 'Giãn dòng', 'Mộc mạc']) {
    const target = page.getByText(label, { exact: true }).first();
    const ratio = await contrast(target);
    if (ratio < 4.5) {
      console.log(label, ratio, await target.evaluate(element => { const chain = []; while(element) { const style = getComputedStyle(element); chain.push({ tag: element.tagName, color: style.color, background: style.backgroundColor }); element = element.parentElement; } return chain; }));
      await page.screenshot({ path: path.join(evidence, 'reader-before-contrast.png'), fullPage: false });
    }
    assert.ok(ratio >= 4.5, label);
  }
  assert.equal(await page.locator('[data-reader-theme]').evaluate(element => getComputedStyle(element).colorScheme), 'dark');
  assert.ok(await contrast(page.locator('[data-block-index]').first()) >= 4.5, 'chapter body');
  assert.ok(await contrast(page.locator('[data-block-index] span[style]').first()) >= 4.5, 'pasted inline colors follow dark reader');
  await page.getByRole('button', { name: 'Phát thanh - Nghe truyện', exact: true }).click();
  assert.ok(await contrast(page.getByText(/Chạm vào bất kỳ đoạn văn nào trên trang/).first()) >= 4.5, 'speech toolbar help');
  const comments = page.locator('#chapter-comments');
  assert.ok(await contrast(comments.getByText(comment.content, { exact: true })) >= 4.5, 'comment body');
  assert.ok(await contrast(comments.getByRole('button', { name: 'Trả lời', exact: true })) >= 4.5, 'reply action');
  await comments.getByRole('button', { name: 'Xem 1 phản hồi...', exact: true }).click();
  assert.ok(await contrast(comments.getByText('Phản hồi có thể sửa trên nền tối.', { exact: true })) >= 4.5, 'reply body');
  await comments.getByRole('button', { name: 'Sửa', exact: true }).click();
  const editor = comments.getByRole('textbox').last();
  assert.ok(await contrast(editor) >= 4.5, 'reply editor');
  assert.ok(await contrast(comments.getByRole('button', { name: 'Trang sau', exact: true })) >= 4.5, 'comment pagination');
  await page.screenshot({ path: path.join(evidence, 'reader-dark-inline.png'), fullPage: true });
  await page.getByRole('button', { name: 'Xem bình luận chương', exact: true }).click();
  const drawer = page.getByRole('complementary', { name: 'Khung bình luận chương', exact: true });
  await drawerReady();
  assert.equal(await drawer.getByRole('textbox').first().evaluate(element => getComputedStyle(element).backgroundColor), 'rgb(40, 42, 50)', 'drawer editor uses a dark surface');
  assert.ok(await contrast(drawer.getByText(comment.content, { exact: true })) >= 4.5, 'drawer body');
  assert.ok(await contrast(drawer.getByRole('textbox').first()) >= 4.5, 'drawer input');
  await page.screenshot({ path: path.join(evidence, 'reader-dark-drawer.png'), fullPage: false });
  await drawer.getByRole('button', { name: 'Đóng bình luận', exact: true }).click();
  await page.getByRole('button', { name: 'Cài đặt giao diện đọc', exact: true }).click();
  await page.getByRole('button', { name: 'Sáng', exact: true }).click();
  await page.waitForSelector('[data-reader-theme="light"]');
  assert.ok(await contrast(comments.getByText(comment.content, { exact: true })) >= 4.5, 'light comments remain readable');
  assert.notEqual(await comments.getByText(comment.content, { exact: true }).evaluate(element => getComputedStyle(element).color), 'rgb(237, 240, 247)');
  assert.deepEqual(errors, []);
});

test('dark reader controls and comment drawer remain readable on mobile without horizontal overflow', async () => {
  await page.addInitScript(() => localStorage.setItem('reader_theme', 'dark'));
  await page.setViewportSize({ width: 390, height: 844 });
  await openReader();
  await page.waitForSelector('[data-reader-theme="dark"]');
  await page.getByRole('button', { name: 'Mở bộ công cụ đọc truyện', exact: true }).click();
  await page.locator('button[title="Bình luận"]').click();
  const drawer = page.getByRole('complementary', { name: 'Khung bình luận chương', exact: true });
  await drawerReady();
  await drawer.getByText(comment.content, { exact: true }).waitFor();
  assert.ok(await contrast(drawer.getByText(comment.content, { exact: true })) >= 4.5);
  assert.ok(await contrast(drawer.getByRole('textbox').first()) >= 4.5);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.screenshot({ path: path.join(evidence, 'reader-dark-mobile.png'), fullPage: false });
  assert.equal(views['1'], 1);
  assert.deepEqual(errors, []);
});

test('reader chapter menu requests ten rows, opens at the current chapter and searches all 201 chapters', async () => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await openReader();
  await page.evaluate(() => window.readerNavigate('195'));
  await page.getByRole('heading', { name: 'Chương 195: Chương thử 195', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Mục lục chương (Chương 195)', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Mục lục chương' });
  await dialog.getByRole('link', { name: /Chương 195:/ }).waitFor();
  assert.equal(await dialog.getByRole('link').count(), 10);
  assert.equal(await dialog.locator('a[aria-current="page"]').count(), 1);
  assert.ok(requests.some(item => item.path.endsWith('/story/reader-test') && new URLSearchParams(item.search).get('aroundChapter') === '195'));
  await dialog.getByRole('searchbox').fill('Cuộc hẹn');
  await dialog.getByRole('link', { name: /Chương 201:/ }).waitFor();
  assert.equal(await dialog.getByRole('link').count(), 1);
  await dialog.getByRole('searchbox').fill('201');
  await dialog.getByRole('link', { name: /Chương 201:/ }).waitFor();
  await dialog.getByRole('searchbox').fill('');
  await dialog.getByRole('combobox').selectOption('desc');
  await dialog.getByRole('link', { name: /Chương 201:/ }).waitFor();
  await dialog.getByRole('navigation').getByRole('button', { name: 'Sau', exact: true }).click();
  await dialog.getByRole('link', { name: /Chương 191:/ }).waitFor();
  await dialog.getByRole('button', { name: 'Đóng (Esc)' }).click();
  await page.getByRole('button', { name: 'Mục lục chương (Chương 195)', exact: true }).click();
  await dialog.getByRole('link', { name: /Chương 195:/ }).waitFor();
  assert.equal(await dialog.getByRole('searchbox').inputValue(), '');
  assert.ok(await contrast(dialog.getByRole('searchbox')) >= 4.5);
  await page.screenshot({ path: path.join(evidence, 'pagination-reader-desktop.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await dialog.getByRole('searchbox').fill('201');
  await dialog.getByRole('link', { name: /Chương 201:/ }).waitFor();
  await page.screenshot({ path: path.join(evidence, 'pagination-reader-mobile.png') });
  assert.deepEqual(errors, []);
});

test('native story sharing sends the current link without opening the community editor', async () => {
  await page.goto(origin + '/story-list?tab=chapters');
  await page.evaluate(() => {
    window.sharedLinks = [];
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async data => { window.sharedLinks.push(data.url); },
    });
  });
  await page.getByRole('button', { name: 'Chia sẻ', exact: true }).click();
  assert.deepEqual(await page.evaluate(() => window.sharedLinks), [page.url()]);
  assert.equal(await page.getByRole('dialog', { name: 'Chia sẻ lên cộng đồng' }).count(), 0);
});

test('community sharing previews and submits the selected story or chapter only on confirmation', async () => {
  const posts = [];
  let uploads = 0;
  const imageEndpoint = '**/api/upload/image**';
  await page.route(imageEndpoint, route => {
    uploads++;
    return route.fulfill({ json: { success: true, data: { url: '/uploads/test.png' } } });
  });
  const endpoint = '**/api/forum/posts';
  await page.route(endpoint, route => {
    posts.push(route.request().postDataJSON());
    return route.fulfill({ json: { success: true, data: { status: 'PENDING' } } });
  });
  try {
    await page.goto(origin + '/story-list?tab=chapters');
    await page.addStyleTag({ url: origin + '/style.css' });
    const dialog = page.getByRole('dialog', { name: 'Chia sẻ lên cộng đồng' });
    for (const [button, suffix] of [['Chia sẻ lên cộng đồng', ''], ['Chia sẻ chương 2 lên cộng đồng', '/chuong/2']]) {
      await page.getByRole('button', { name: button, exact: true }).click();
      const path = '/truyen/reader-test' + suffix;
      assert.equal(await dialog.getByRole('link').getAttribute('href'), path);
      const editor = dialog.getByRole('textbox', { name: 'Nội dung bài viết' });
      await editor.click();
      await dialog.getByRole('button', { name: 'In đậm' }).click();
      await dialog.locator('[contenteditable="true"]:focus').waitFor({ timeout: 3000 });
      await page.keyboard.insertText('Hay <b> & vui');
      await editor.locator('strong').waitFor({ timeout: 3000 });
      await dialog.locator('input[type=file]').setInputFiles({
        name: 'test.png', mimeType: 'image/png',
        buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64'),
      });
      await editor.locator('img[src^="blob:"]').waitFor({ state: 'attached', timeout: 3000 });
      assert.equal(uploads, posts.length);
      assert.equal(posts.length, suffix ? 1 : 0);
      await dialog.getByRole('button', { name: 'Gửi duyệt' }).click();
      await page.getByRole('button', { name: 'Quay lại truyện' }).click();
      assert.ok(posts.at(-1).content.includes('href="' + origin + path + '"'));
      assert.ok(posts.at(-1).content.includes('<strong>Hay &lt;b&gt; &amp; vui</strong>'), posts.at(-1).content);
      assert.ok(posts.at(-1).content.includes('/uploads/test.png'));
      assert.ok(!posts.at(-1).content.includes('blob:'));
    }
    assert.equal(posts.length, 2);
    assert.equal(uploads, 2);
    await page.getByRole('button', { name: 'Chia sẻ lên cộng đồng', exact: true }).click();
    const editor = dialog.getByRole('textbox', { name: 'Nội dung bài viết' });
    await editor.click();
    for (const type of ['paste', 'drop']) {
      await editor.evaluate((element, type) => {
        const data = new DataTransfer();
        data.items.add(new File(['preview'], type + '.png', { type: 'image/png' }));
        const rect = element.getBoundingClientRect();
        element.dispatchEvent(type === 'paste'
          ? new ClipboardEvent(type, { clipboardData: data, bubbles: true, cancelable: true })
          : new DragEvent(type, { dataTransfer: data, clientX: rect.left + 30, clientY: rect.top + 25, bubbles: true, cancelable: true }));
      }, type);
      await editor.locator('img[alt="' + type + '.png"]').waitFor({ state: 'attached', timeout: 3000 });
    }
    await dialog.getByRole('button', { name: 'Hủy' }).click();
    assert.equal(uploads, 2);
    assert.equal(posts.length, 2);
    await page.getByRole('button', { name: 'Chia sẻ lên cộng đồng', exact: true }).click();
    await editor.waitFor();
    await dialog.getByRole('button', { name: 'Gửi duyệt' }).click();
    await page.getByRole('button', { name: 'Quay lại truyện' }).click();
    assert.equal(posts.length, 3);
    assert.ok(posts.at(-1).content.includes('href="' + origin + '/truyen/reader-test"'));
    assert.ok(!posts.at(-1).content.includes('<img'));
  } finally {
    await page.unroute(imageEndpoint);
    await page.unroute(endpoint);
  }
});

test('story contents paginate ten rows and keep read-from-start stable during global search', async () => {
  errors.length = 0;
  await page.goto(origin + '/story-list?tab=chapters');
  await page.addStyleTag({ url: origin + '/style.css' });
  await page.getByRole('heading', { name: 'Danh sách chương', exact: true }).waitFor();
  await page.locator('a[href="/truyen/reader-test/chuong/10"]').waitFor();
  const pager = page.getByRole('navigation', { name: 'Phân trang mục lục truyện' });
  await pager.getByRole('button', { name: 'Trang 21', exact: true }).click();
  await page.locator('a[href="/truyen/reader-test/chuong/201"]').waitFor();
  assert.equal(await page.getByRole('link', { name: 'Đọc từ đầu', exact: true }).first().getAttribute('href'), '/truyen/reader-test/chuong/1');
  await page.getByRole('searchbox').fill('Cuộc hẹn');
  await page.getByText('Cuộc hẹn cuối', { exact: true }).waitFor();
  assert.equal(await page.locator('a[href="/truyen/reader-test/chuong/201"]').count(), 1);
  await page.getByRole('searchbox').fill('không tìm thấy');
  await page.getByText('Không tìm thấy chương phù hợp', { exact: true }).waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('searchbox').fill('');
  await page.locator('a[href="/truyen/reader-test/chuong/10"]').waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.screenshot({ path: path.join(evidence, 'pagination-story-mobile.png'), fullPage: true });
  assert.deepEqual(errors, []);
});

test('author chapters paginate twenty rows, reset search page and load all chapters only for reorder/delete', async () => {
  errors.length = 0; requests = [];
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(origin + '/author-list?story=reader-test');
  await page.addStyleTag({ url: origin + '/style.css' });
  await page.getByText('Hành trình 20', { exact: true }).waitFor();
  const pager = page.getByRole('navigation', { name: 'Phân trang chương của tác giả' });
  assert.ok(requests.some(req => req.path === '/api/stories/my' && new URLSearchParams(req.search).get('page') === '2'));
  assert.equal(await page.locator('tbody tr').count(), 20);
  await page.getByRole('checkbox').nth(1).check();
  await pager.getByRole('button', { name: 'Sau', exact: true }).click();
  await page.getByText('Hành trình 21', { exact: true }).waitFor();
  assert.equal(await page.getByRole('checkbox', { checked: true }).count(), 0);
  await page.getByPlaceholder('Tìm theo tiêu đề hoặc số chương...').fill('201');
  await page.getByText('Cuộc hẹn cuối', { exact: true }).waitFor();
  assert.equal(await page.locator('tbody tr').count(), 1);
  await page.getByRole('button', { name: 'Sắp xếp thứ tự', exact: true }).click();
  await page.getByRole('button', { name: 'Lưu thứ tự', exact: true }).waitFor();
  assert.ok(requests.some(item => item.path === '/api/chapters' && !new URLSearchParams(item.search).has('page') && !new URLSearchParams(item.search).has('search')));
  await page.getByRole('button', { name: 'Hủy', exact: true }).click();
  await page.getByPlaceholder('Tìm theo tiêu đề hoặc số chương...').fill('');
  await page.getByText('Hành trình 20', { exact: true }).waitFor();
  await page.locator('button[title="Xóa chương"]').first().click();
  await page.getByText('Xác nhận xóa chương?', { exact: true }).waitFor();
  assert.match(await page.locator('body').innerText(), /Đang có\s+200\s+chương phía sau/);
  assert.deepEqual(errors, []);
});

test('support inbox reaches ticket 21 and preserves the selected conversation across pages', async () => {
  errors.length = 0;
  await page.goto(origin + '/support-list?tab=inbox');
  await page.addStyleTag({ url: origin + '/style.css' });
  await page.getByRole('heading', { name: 'Phiếu hỗ trợ của tôi (21)', exact: true }).waitFor();
  const pager = page.getByRole('navigation', { name: 'Phân trang phiếu hỗ trợ' });
  await pager.getByRole('button', { name: 'Sau', exact: true }).click();
  await page.getByRole('button', { name: /TEST21/ }).click();
  await page.getByRole('heading', { name: 'Yêu cầu 21', exact: true }).waitFor();
  await pager.getByRole('button', { name: 'Trước', exact: true }).click();
  await page.getByRole('button', { name: /TEST1\b/ }).waitFor();
  assert.equal(await page.getByRole('heading', { name: 'Yêu cầu 21', exact: true }).count(), 1);
  assert.deepEqual(errors, []);
});

test('nested replies load ten at a time through reply 51, preserving target links without duplicates', async () => {
  errors.length = 0;
  await page.goto(origin + '/reply-list?target=many-51');
  await page.getByText('Trả lời thứ 10', { exact: true }).waitFor();
  await page.getByText('Trả lời thứ 51', { exact: true }).waitFor();
  assert.equal(await page.locator('[id^="comment-many-"]').count(), 11);
  failReplyPage = 2;
  await page.getByRole('button', { name: 'Xem thêm trả lời', exact: true }).click();
  await page.getByRole('alert').waitFor();
  assert.equal(await page.locator('[id^="comment-many-"]').count(), 11);
  await page.getByRole('button', { name: 'Thử lại', exact: true }).click();
  await page.getByText('Trả lời thứ 20', { exact: true }).waitFor();
  for (const end of [30, 40, 50, 51]) {
    await page.getByRole('button', { name: 'Xem thêm trả lời', exact: true }).click();
    await page.getByText(`Trả lời thứ ${end}`, { exact: true }).waitFor();
    if (end === 51) await page.getByRole('button', { name: 'Xem thêm trả lời', exact: true }).waitFor({ state: 'hidden' });
  }
  assert.equal(await page.locator('[id^="comment-many-"]').count(), 51);
  assert.equal(await page.locator('#comment-many-51').count(), 1);
  assert.deepEqual(errors, []);
});

test('returning from a locked chapter starts a new free-chapter reading visit', async () => {
  await openReader('?guest=1');
  await page.evaluate(() => window.readerNavigate('2'));
  await page.getByRole('heading', { name: 'Chương 2: Chương thử 2', exact: true }).waitFor();
  assert.equal(views['2'] ?? 0, 0);
  await page.evaluate(() => window.readerNavigate('1'));
  await page.getByRole('heading', { name: 'Chương 1: Chương thử 1', exact: true }).waitFor();
  await page.getByText('2 lượt đọc', { exact: true }).waitFor({ timeout: 3000 });
  assert.equal(views['1'], 2);
  assert.equal(views['2'] ?? 0, 0);
});

test('reply retry refetches the failed first page instead of fetching the next page', async () => {
  requests = []; errors.length = 0;
  await page.goto(origin + '/reply-list');
  await page.getByText('Trả lời thứ 10', { exact: true }).waitFor();
  failReplyPage = 1;
  await page.evaluate(() => window.readerQueryClient.refetchQueries({ queryKey: ['comments', 'replies', 'many-replies', 'infinite'] }));
  await page.getByRole('alert').waitFor();
  const start = requests.length;
  await page.getByRole('button', { name: 'Thử lại', exact: true }).click();
  await page.getByRole('alert').waitFor({ state: 'hidden' });
  assert.deepEqual(requests.slice(start).filter(item => item.path.endsWith('/many-replies/replies')).map(item => new URLSearchParams(item.search).get('page')), ['1']);
  assert.equal(await page.locator('[id^="comment-many-"]').count(), 10);
  assert.deepEqual(errors, []);
});
