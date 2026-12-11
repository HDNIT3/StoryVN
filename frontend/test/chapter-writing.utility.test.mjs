import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
function read(relative) {
 const code=ts.transpileModule(fs.readFileSync(new URL(relative,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const compiled={exports:{}};vm.runInNewContext(code,{module:compiled,exports:compiled.exports});return compiled.exports;
}
const front=read('../lib/utils/chapterWriting.ts'), back=read('../../backend/src/modules/chapters/chapter-writing.ts'), renderer=read('../lib/utils/htmlToPlainText.ts');
const cases=[['',0],['   ',0],['<p></p><p><br></p>',0],['<p>&nbsp;&#32;&#x20;\u200b</p>',0],['<script>invisible text</script>',0],['<p>Tiếng Việt</p>',2],['<p>Vi<strong>ệt</strong> Nam</p>',2],['<p>A</p><p>B</p>',2],['<p>A<br>B</p>',2],['<p>A &amp; B</p>',3],['<p>A&#160;B</p>',2],['<p>A&#xA0;B</p>',2],['<p>A\u200bB</p>',1],['<p>***</p>',1]];
for(const [html,count] of cases)test(`consistent count ${JSON.stringify(html)}`,()=>{assert.equal(front.countChapterWords(html),count);assert.equal(back.countChapterWords(html),count);assert.equal(front.chapterContentError(html),back.chapterContentError(html))});
test('word limits include exactly 3000 and exclude 3001 on both tiers',()=>{for(const n of [2999,3000,3001]){const html='<p>'+Array(n).fill('chữ').join(' ')+'</p>';for(const api of [front,back]){assert.equal(api.countChapterWords(html),n);assert.equal(Boolean(api.chapterContentError(html)),n>3000)}}});
test('scene breaks survive old HR documents, preview/reader blocks and retain spoken ordering',()=>{const blocks=renderer.parseChapterBlocks('<p>Trước</p><hr><p>Sau</p>');assert.deepEqual(JSON.parse(JSON.stringify(blocks)),[{index:0,html:'Trước',text:'Trước'},{index:1,html:'***',text:'***'},{index:2,html:'Sau',text:'Sau'}]);assert.deepEqual(Array.from(renderer.extractContentBlocks('<p>Trước</p><p>***</p><p>Sau</p>')),['Trước','***','Sau'])});
