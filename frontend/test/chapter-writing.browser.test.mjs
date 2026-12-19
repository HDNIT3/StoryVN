import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from '../../backend/node_modules/vite/dist/node/index.js';
import { chromium } from '../../.quality/tools/node_modules/playwright/index.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const dir=path.join(root,'frontend/test/fixtures/chapter-writing');
let server,browser,page; const errors=[];
before(async()=>{
  server=await createServer({configFile:false,root:dir,cacheDir:path.join(root,'.quality/chapter-work/frontend/vite'),server:{host:'127.0.0.1',port:4337,strictPort:true,fs:{allow:[root]}},resolve:{alias:[
    ...['@/features/chapters','@/features/stories','@/lib/toast','next/navigation'].map(find=>({find:new RegExp('^'+find+'$'),replacement:path.join(dir,'hooks.jsx')})),
    {find:'next/link',replacement:path.join(root,'frontend/test/fixtures/ui/next-link.jsx')},
    {find:'next/image',replacement:path.join(root,'frontend/test/fixtures/ui/next-image.jsx')},
    {find:'@',replacement:path.join(root,'frontend')},
    {find:'react-dom',replacement:path.join(root,'frontend/node_modules/react-dom')},
    {find:'react',replacement:path.join(root,'frontend/node_modules/react')},
  ]},define:{'process.env':'{}'},esbuild:{jsx:'automatic',jsxImportSource:'react'}});
  await server.listen();
  browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || chromium.executablePath(),headless:true});
  page=await browser.newPage();page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>new URL(route.request().url()).origin==='http://127.0.0.1:4337'?route.continue():route.abort());
  await page.goto('http://127.0.0.1:4337');await page.waitForFunction(()=>window.ready);
});
after(async()=>{await browser?.close();await server?.close()});
const show=async scenario=>{await page.evaluate(x=>window.show(x),scenario);await page.locator('.tiptap').waitFor()};
const events=()=>page.evaluate(()=>window.events);
const title=()=>page.locator('input[type=text]').first();
const editor=()=>page.locator('.tiptap');
const chapter={_id:'chapter-qa',storyId:'story-qa',chapterNumber:1,title:'Chương cũ',content:'<p>Nội dung cũ</p>',status:'DRAFT',isFree:true,coinPrice:0,createdAt:'2026-12-10',updatedAt:'2026-12-10'};

test('minimal real Tiptap supports formatting, scene breaks, undo and redo without document tools',async()=>{
 await show({mode:'editor',content:'<p>Xin chào</p>'});assert.equal(await page.locator('[role=toolbar] button').count(),5);
 await editor().click();await page.keyboard.press('Control+End');await page.getByRole('button',{name:'In đậm',exact:true}).click();await page.keyboard.type(' nhấn mạnh');
 assert.match(await editor().innerHTML(),/<strong>\s*nhấn mạnh<\/strong>/);
 await page.getByRole('button',{name:'Phân cảnh',exact:true}).click();assert.match(await editor().innerText(),/\*\*\*/);
 await page.getByRole('button',{name:'Hoàn tác',exact:true}).click();assert.doesNotMatch(await editor().innerText(),/\*\*\*/);
 await page.getByRole('button',{name:'Làm lại',exact:true}).click();assert.match(await editor().innerText(),/\*\*\*/);
});
test('legacy HTML and pasted Word-like blocks keep text but discard unsupported formatting',async()=>{
 await show({mode:'editor',content:'<h2>Tiêu đề cũ</h2><blockquote>Hồi tưởng</blockquote><p><strong>Đậm</strong> <em>Nghiêng</em></p><hr><p>Cuối</p>'});
 assert.match(await editor().innerText(),/Tiêu đề cũ/);assert.match(await editor().innerText(),/\*\*\*/);assert.equal(await editor().locator('h2,blockquote,ul,code,a').count(),0);
 await editor().click();await page.keyboard.press('Control+End');
 await editor().evaluate(el=>{const data=new DataTransfer();data.setData('text/html','<h3>Dán từ Word</h3><p><u>Gạch chân</u> <a href="https://example.invalid">Link</a></p>');el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}))});
 assert.match(await editor().innerText(),/Dán từ Word/);assert.equal(await editor().locator('u,a,h3').count(),0);
});
test('3000-word counter and both save/submit paths reject 3001 without losing text',async()=>{
 await show({mode:'new'});await title().fill('Chương QA');await editor().fill(Array(3001).fill('chữ').join(' '));
 await page.getByRole('button',{name:'Lưu nháp và đóng',exact:true}).click();assert.equal((await events()).filter(e=>e.type==='create').length,0);assert.match(await page.locator('body').innerText(),/3.000 chữ/);
 await page.getByRole('button',{name:'Gửi duyệt',exact:true}).click();assert.equal((await events()).filter(e=>e.type==='create').length,0);assert.equal((await editor().innerText()).split(/\s+/).length,3001);
 await editor().fill(Array(3000).fill('chữ').join(' '));await page.getByRole('button',{name:'Lưu nháp và đóng',exact:true}).click();await page.waitForFunction(()=>window.events.some(e=>e.type==='navigate'));
 assert.equal((await events()).find(e=>e.type==='create').payload.action,'DRAFT');
});
test('save and next clears the saved chapter, advances number, and defaults to immediate publishing',async()=>{
 await show({mode:'new'});assert.equal(await page.locator('input[type=datetime-local]').count(),0);
 await title().fill('Chương một');await editor().fill('Nội dung một');await page.getByRole('button',{name:'Lưu nháp và tạo chương tiếp',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.tiptap')?.textContent==='');
 assert.equal((await events()).find(e=>e.type==='create').payload.chapterNumber,1);assert.equal((await events()).some(e=>e.type==='navigate'),false);
 await title().fill('Chương hai');await editor().fill('Nội dung hai');await page.getByRole('button',{name:'Gửi duyệt',exact:true}).click();await page.waitForFunction(()=>window.events.some(e=>e.type==='navigate'));
 const creates=(await events()).filter(e=>e.type==='create');assert.equal(creates[1].payload.chapterNumber,2);assert.equal(creates[1].payload.action,'SUBMIT');assert.equal('scheduledAt' in creates[1].payload,false);
});
test('failed saves retain text and unsaved-navigation protection',async()=>{
 await show({mode:'new',fail:true});await title().fill('Chương lỗi');await editor().fill('Không được mất');await page.getByRole('button',{name:'Lưu nháp và đóng',exact:true}).click();await page.waitForTimeout(80);
 assert.match(await editor().innerText(),/Không được mất/);assert.equal((await events()).some(e=>e.type==='navigate'),false);
 let shown=false;page.once('dialog',async dialog=>{shown=true;await dialog.dismiss()});await page.getByRole('link',{name:'Quay lại danh sách chương'}).click();assert.equal(shown,true);
});
test('editing a saved draft offers independent draft-save and submit actions',async()=>{
 await show({mode:'edit',chapter});await editor().fill('Viết tiếp chương cũ');await page.getByRole('button',{name:'Lưu nháp và đóng',exact:true}).click();await page.waitForFunction(()=>window.events.some(e=>e.type==='navigate'));
 assert.equal((await events()).find(e=>e.type==='update').payload.payload.action,'DRAFT');
 await show({mode:'edit',chapter});await editor().fill('Đã hoàn thành');await page.getByRole('button',{name:'Gửi duyệt nội dung',exact:true}).click();await page.waitForFunction(()=>window.events.some(e=>e.type==='navigate'));assert.equal((await events()).find(e=>e.type==='update').payload.payload.action,'SUBMIT');
});
test('pending initial chapter offers withdrawal and hide dialog warns about successors',async()=>{
 await show({mode:'edit',chapter:{...chapter,status:'PENDING_REVIEW'}});assert.equal(await page.getByRole('button',{name:'Rút yêu cầu duyệt',exact:true}).count(),1);
 await page.evaluate(()=>window.show({mode:'hide'}));assert.match(await page.locator('body').innerText(),/Các chương phía sau cũng sẽ bị chặn/);
});
test('bulk selection separates submit and withdraw, explains blocked successors',async()=>{
 const chapters=[{...chapter,_id:'c1',chapterNumber:1,status:'DRAFT'},{...chapter,_id:'c2',chapterNumber:2,status:'PENDING_REVIEW',waitingForChapter:1}];
 await page.evaluate(x=>window.show(x),{mode:'list',chapters});await page.getByRole('checkbox').nth(1).check();
 assert.equal(await page.getByRole('button',{name:'Gửi duyệt (1)',exact:true}).isEnabled(),true);
 assert.equal(await page.getByRole('button',{name:'Rút yêu cầu duyệt',exact:true}).isDisabled(),true);
 await page.getByRole('checkbox').nth(2).check();assert.match(await page.locator('body').innerText(),/Hãy chọn riêng nhóm chương nháp/);
 await page.getByRole('checkbox').nth(1).uncheck();assert.equal(await page.getByRole('button',{name:'Rút yêu cầu duyệt',exact:true}).isEnabled(),true);
 assert.match(await page.locator('body').innerText(),/Đang chờ chương 1/);
 page.once('dialog',dialog=>dialog.accept());await page.getByRole('button',{name:'Rút yêu cầu duyệt',exact:true}).click();
 await page.waitForFunction(()=>window.events.some(e=>e.type==='bulk-withdraw'));assert.deepEqual((await events()).find(e=>e.type==='bulk-withdraw').payload,['c2']);
});
test('failed published revision withdrawal and discard preserve entered text without unhandled errors', async () => {
 for (const action of ['WITHDRAW', 'DISCARD_UPDATE']) {
  await show({ mode: 'edit', fail: true, chapter: { ...chapter, status: 'PUBLISHED', pendingRevision: { title: 'Bản sửa', content: '<p>Bản sửa đang chờ</p>', status: 'PENDING_REVIEW' } } });
  await editor().fill('Nội dung cần giữ');
  if (action === 'WITHDRAW') page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: action === 'WITHDRAW' ? 'Rút bản sửa' : 'Hủy bản sửa', exact: true }).click();
  await page.waitForFunction(value => window.events.some(e => e.type === 'update' && e.payload.payload.action === value), action);
  await page.waitForTimeout(60);
  assert.match(await editor().innerText(), /Nội dung cần giữ/);
  assert.equal((await events()).some(e => e.type === 'toast'), false);
 }
});
test('AU-01: stale or empty story links never select another story', async () => {
  for (const query of ['story=missing', 'story=']) {
    await show({mode:'new', query});
    assert.match(await page.getByRole('alert').innerText(), /Không tìm thấy tác phẩm/);
    await title().fill('Không được lưu nhầm');
    await editor().fill('Bản nháp');
    for (const name of ['Lưu nháp và đóng','Lưu nháp và tạo chương tiếp','Gửi duyệt']) {
      assert(await page.getByRole('button',{name,exact:true}).isDisabled());
    }
    assert.equal((await events()).length, 0);
  }
  await show({mode:'new',query:''});
  assert.equal(await page.getByRole('alert').count(),0);
  assert(await page.getByRole('button',{name:'Gửi duyệt',exact:true}).isEnabled());
});
test('AU-02: slow creation locks title, story and price until success', async () => {
  await show({mode:'new',delay:1500});
  await title().fill('Chapter A');
  await editor().fill('Version A');
  await page.getByRole('button',{name:'Lưu nháp và tạo chương tiếp',exact:true}).click();
  await page.waitForFunction(()=>window.events.some(e=>e.type==='create'));
  assert(await title().isDisabled());
  assert(await page.getByRole('button',{name:/Truyện QA/}).isDisabled());
  assert(await page.getByRole('button',{name:/Trả phí/}).isDisabled());
  await page.waitForFunction(()=>document.querySelector('.tiptap')?.textContent==='');
  assert(await title().isEnabled());
  assert.equal((await events())[0].payload.title,'Chapter A');
});
for (const fail of [false, true]) {
  test(`AU-07: lock edits during slow ${fail ? 'failed submission' : 'draft save'}`, async () => {
    await show({mode:'edit', chapter, delay:1500, fail});
    await title().fill('First title');
    await editor().fill('New content');
    const name = fail ? 'Gửi duyệt nội dung' : 'Lưu nháp và đóng';
    await page.getByRole('button',{name,exact:true}).click();
    await page.waitForFunction(()=>window.events.some(e=>e.type==='update'));
    assert(await title().isDisabled());
    assert(await page.getByRole('button',{name:'Trả phí bằng xu'}).isDisabled());
    await page.locator('.tiptap[contenteditable=false]').waitFor();
    await page.waitForFunction(()=>document.querySelector('input[type=text]').matches(':enabled'));
    const recorded = await events();
    const updates = recorded.filter(e=>e.type==='update');
    assert.equal(updates.length,1);
    assert.equal(updates[0].payload.payload.title,'First title');
    assert.equal(updates[0].payload.payload.action,fail ? 'SUBMIT' : 'DRAFT');
    assert.equal(recorded.some(e=>e.type==='navigate'),!fail);
    if (fail) {
      assert.equal(await title().inputValue(),'First title');
      assert.match(await editor().innerText(),/New content/);
      await title().fill('Retry title');
      assert.equal(await title().inputValue(),'Retry title');
    }
  });
}
for (const mode of ['new','edit']) {
  test(`AU-08: validate paid chapter price before saving (${mode})`, async () => {
    await show({mode,chapter});
    await title().fill('Price QA');
    await editor().fill('Chapter text');
    await page.getByRole('button',{name:'Trả phí bằng xu'}).click();
    const price = page.getByLabel('Giá mở khóa',{exact:true});
    const save = page.getByRole('button',{name:'Lưu nháp và đóng',exact:true});
    for (const invalid of ['10001','1.5']) {
      await price.fill(invalid);
      await save.click();
      assert.equal(await price.getAttribute('aria-invalid'),'true');
      assert.deepEqual(await events(),[]);
    }
    await price.fill('10000');
    assert.equal(await price.getAttribute('aria-invalid'),'false');
    await save.click();
    await page.waitForFunction(()=>window.events.some(e=>e.type==='navigate'));
    const sent = (await events())[0].payload;
    assert.equal((mode==='new' ? sent : sent.payload).coinPrice,10000);
  });
}
test('new chapter offers the latest earlier chapter time including drafts and resets after save', async () => {
  await show({ mode: 'new', chapters: [
    { ...chapter, chapterNumber: 1, status: 'SCHEDULED', publishAt: '2099-01-02T13:00:00Z' },
    { ...chapter, chapterNumber: 2, publishAt: '2099-01-03T13:00:00Z' },
  ] });
  await title().fill('Chương ba');
  await editor().fill('Nội dung ba');
  await page.getByLabel('Hẹn giờ đăng').check();
  const time = page.locator('input[type=datetime-local]');
  await time.fill('2099-01-01T20:00');
  assert.match(await page.getByRole('alert').innerText(), /Chương 2 .*bản nháp/);
  await page.getByRole('button', { name: 'Dùng giờ của chương 2' }).click();
  assert.equal(await time.inputValue(), '2099-01-03T20:00');
  assert.equal(await page.getByRole('alert').count(), 0);
  await page.getByRole('button', { name: 'Lưu nháp và tạo chương tiếp' }).click();
  await time.waitFor({ state: 'detached' });
  assert.equal((await events()).find(e => e.type === 'create').payload.publishAt, '2099-01-03T13:00:00.000Z');
});
test('editing can keep an earlier time despite a scheduled predecessor and ignores later chapters', async () => {
  await show({ mode: 'edit', chapter: { ...chapter, chapterNumber: 2 }, chapters: [
    { ...chapter, status: 'SCHEDULED', publishAt: '2099-01-02T13:00:00Z' },
    { ...chapter, chapterNumber: 3, publishAt: '2099-01-05T13:00:00Z' },
  ] });
  await page.getByLabel('Hẹn giờ đăng').check();
  await page.locator('input[type=datetime-local]').fill('2099-01-01T20:00');
  assert.match(await page.getByRole('alert').innerText(), /Chương 1/);
  await page.getByRole('button', { name: 'Cập nhật', exact: true }).click();
  await page.waitForFunction(() => window.events.some(e => e.type === 'navigate'));
  assert.equal((await events()).find(e => e.type === 'update').payload.payload.publishAt, '2099-01-01T13:00:00.000Z');
});
test('approved edits lock content while allowing rescheduling', async () => {
  await show({ mode: 'edit', chapter: { ...chapter, status: 'PUBLISHED', publishAt: '2099-01-02T13:00:00Z',
    pendingRevision: { ...chapter, status: 'SCHEDULED' } } });
  assert.equal(await title().isDisabled(), true);
  assert.equal(await editor().getAttribute('contenteditable'), 'false');
  await page.locator('input[type=datetime-local]').fill('2099-01-03T20:00');
  await page.getByRole('button', { name: 'Cập nhật', exact: true }).click();
  await page.waitForFunction(() => window.events.some(e => e.type === 'navigate'));
  assert.equal((await events()).find(e => e.type === 'update').payload.payload.scheduleAction, 'RESCHEDULE');
});
test('unapproved stories allow drafts but disable new, edited, and bulk chapter submissions', async () => {
  for (const storyStatus of ['DRAFT', 'PENDING_REVIEW', 'REJECTED']) {
    await show({ mode: 'new', storyStatus });
    await title().fill('Chương nháp'); await editor().fill('Nội dung nháp');
    assert.equal(await page.getByRole('button', { name: 'Gửi duyệt', exact: true }).isDisabled(), true);
    assert.match(await page.locator('body').innerText(), /Tác phẩm chưa được duyệt/);
    await page.getByRole('button', { name: 'Lưu nháp và đóng', exact: true }).click();
    await page.waitForFunction(() => window.events.some(e => e.type === 'navigate'));
    assert.equal((await events()).find(e => e.type === 'create').payload.action, 'DRAFT');
    await show({ mode: 'edit', chapter, storyStatus });
    await editor().fill('Sửa nháp');
    assert.equal(await page.getByRole('button', { name: 'Gửi duyệt nội dung', exact: true }).isDisabled(), true);
    await page.getByRole('button', { name: 'Lưu nháp và đóng', exact: true }).click();
    await page.waitForFunction(() => window.events.some(e => e.type === 'navigate'));
    assert.equal((await events()).find(e => e.type === 'update').payload.payload.action, 'DRAFT');
    await page.evaluate(x => window.show(x), { mode: 'list', storyStatus, chapters: [chapter] });
    assert.equal(await page.getByTitle('Gửi duyệt ngay', { exact: true }).isDisabled(), true);
    await page.getByRole('checkbox').nth(1).check();
    assert.equal(await page.getByRole('button', { name: 'Gửi duyệt (1)', exact: true }).isDisabled(), true);
  }
});

test('browser has no uncaught errors',()=>assert.deepEqual(errors,[]));
