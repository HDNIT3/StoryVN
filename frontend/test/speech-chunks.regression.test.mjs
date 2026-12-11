import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const original = fs.readFileSync(new URL('../features/chapters/hooks/useSpeechReader.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(original, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const isolated = { exports: {} };
const revoked = [];
vm.runInNewContext(compiled + '\nexports.__watchdog = advanceStalledSpeech; exports.__releaseAudio = revokeCachedSpeechAudio;', { module: isolated, exports: isolated.exports, require: () => ({}), URL: { revokeObjectURL: url => revoked.push(url) } });
const api = isolated.exports;

test('speech chunking preserves punctuation, Vietnamese text, whitespace and long-sentence boundaries', () => {
  const corpus = ['', ' ', '\n\n', 'Xin chào. Chương mới!', 'Một câu… “Câu hai!”', '*** --- ===', 'Không có dấu câu', 'Đường đến ánh sáng; tiếp theo: rồi nữa.'];
  for (const length of [29, 30, 34, 35, 119, 120, 121, 239, 240, 241, 1000]) for (const separator of ['', ' ', ', ', '; ', ': ', ' - ']) corpus.push('A'.repeat(length) + separator + 'B'.repeat(160));
  corpus.push(' '.repeat(200), 'Tiếng Việt '.repeat(100), 'Một hai ba, bốn năm sáu; bảy tám chín: mười. '.repeat(30));
  const actual = corpus.map(text => ({ text, chunks: Array.from(api.splitIntoChunks(text)), spoken: api.cleanTextForSpeech(text) }));
  const fixture = new URL('./fixtures/speech-chunks.json', import.meta.url);
  if (process.env.QUALITY_CAPTURE_SPEECH_CHUNKS === '1') {
    assert.equal(fs.existsSync(fixture), false, 'The original speech output cannot be overwritten');
    fs.writeFileSync(fixture, JSON.stringify(actual, null, 2));
  }
  assert.deepEqual(actual, JSON.parse(fs.readFileSync(fixture, 'utf8')));
  assert.deepEqual(Array.from(api.splitIntoChunks('')), []);
});

for (const status of ['playing', 'paused', 'idle', 'done']) for (const changedGeneration of [false, true]) {
  test(`speech watchdog keeps cancellation and current callback semantics: ${status}, changed=${changedGeneration}`, () => {
    const calls = [];
    const audio = { pause: () => calls.push('pause') };
    const playRef = { current: () => calls.push('stale callback') };
    playRef.current = index => calls.push(index);
    api.__watchdog(audio, 3, { current: changedGeneration ? 4 : 3 }, { current: status }, playRef, 7);
    assert.deepEqual(calls, status === 'playing' && !changedGeneration ? ['pause', 8] : []);
  });
}

test('audio cleanup revokes resolved blobs and ignores failed downloads', async () => {
  api.__releaseAudio(Promise.resolve('blob:qa-audio'));
  api.__releaseAudio(Promise.reject(new Error('isolated network failure')));
  await Promise.resolve(); await Promise.resolve();
  assert.deepEqual(revoked, ['blob:qa-audio']);
});
