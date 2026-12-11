import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const compiled = ts.transpileModule(fs.readFileSync(new URL('../lib/utils/htmlToPlainText.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const isolated = { exports: {} };
vm.runInNewContext(compiled, { module: isolated, exports: isolated.exports }, { filename: 'htmlToPlainText.ts' });
const api = isolated.exports;
const plain = value => JSON.parse(JSON.stringify(value));

test('chapter content keeps the frozen HTML/text/TTS contract across whitespace, entities and mixed blocks', () => {
  const corpus = [undefined, null, '', ' ', '\r\n', 'Tiếng Việt', 'Tiếng Việt', 'A\u200bB\u200cC\u200dD\ufeffE\u00adF', 'A\t B\n\n\n C', '&amp;nbsp; &nbsp; &lt;p&gt; &quot; &#39;', '&#272; &#x110; &#x1F600; &unknown;', '<p></p>', '<p> </p>', 'A<br><br>B', 'A<br> &nbsp; <br>B', '<p>Đoạn <strong>mạnh</strong> <em>nghiêng</em></p>', '<script>alert(1)</script><p>Nội dung</p>', '<iframe>fallback</iframe><p>text</p>', '<span onclick="qa()">Text</span>', '<p>A<!--__SPLIT__-->B</p>', '<pre>A\nB</pre>', 'x < y > z'];
  for (const tag of ['p', 'div', 'h2', 'blockquote', 'li', 'section']) for (const fragment of ['Nội dung QA', '<b>QA</b>', '&nbsp;', '<script>text</script>', 'Một\n\nHai', 'A &amp; B']) for (const gap of ['', '<br><br>', '\r\n']) corpus.push(`<${tag} data-qa="1">${fragment}</${tag}>${gap}<${tag}>Cuối</${tag}>`);
  const actual = corpus.map(content => ({
    content, decoded: api.decodeEntities(content ?? ''), escaped: api.escapeHtml(content ?? ''), normalized: api.normalizeWhitespace(content ?? ''),
    looksHtml: api.looksLikeHtml(content ?? ''), text: api.htmlToPlainText(content), blocks: api.parseChapterBlocks(content), extracted: api.extractContentBlocks(content),
  }));
  const fixture = new URL('./fixtures/chapter-content.json', import.meta.url);
  if (process.env.QUALITY_CAPTURE_CHAPTER_CONTENT === '1') {
    assert.equal(fs.existsSync(fixture), false, 'The original chapter content contract cannot be overwritten');
    fs.writeFileSync(fixture, JSON.stringify(actual, null, 2));
  }
  assert.deepEqual(plain(actual), JSON.parse(fs.readFileSync(fixture, 'utf8')));
});

test('chapter blocks retain stable indexes and identical spoken text for the displayed blocks', () => {
  const content = '<p>Xin chào <strong>bạn</strong>.</p><p>Chương mới &amp; truyện hay.</p>';
  assert.deepEqual(plain(api.parseChapterBlocks(content)), [
    { index: 0, html: 'Xin chào <strong>bạn</strong>.', text: 'Xin chào bạn .' },
    { index: 1, html: 'Chương mới &amp; truyện hay.', text: 'Chương mới & truyện hay.' },
  ]);
  assert.deepEqual(plain(api.extractContentBlocks(content)), ['Xin chào bạn .', 'Chương mới & truyện hay.']);
});

test('plain chapter text is escaped and double-newline paragraphs retain single internal newlines', () => {
  assert.deepEqual(plain(api.parseChapterBlocks('A & B\nC\n\nD')), [
    { index: 0, html: 'A &amp; B\nC', text: 'A & B\nC' },
    { index: 1, html: 'D', text: 'D' },
  ]);
  assert.deepEqual(plain(api.parseChapterBlocks('A\nB')), [{ index: 0, html: 'A', text: 'A' }, { index: 1, html: 'B', text: 'B' }]);
});
