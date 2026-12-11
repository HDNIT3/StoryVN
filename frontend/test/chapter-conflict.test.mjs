import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source = ts.transpileModule(fs.readFileSync(new URL('../features/chapters/queries/useChapterQueries.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
test('chapter update conflicts display the server reload warning; other errors remain errors', () => {
  const messages = [], isolated = { exports: {} };
  vm.runInNewContext(source, { module: isolated, exports: isolated.exports, require: name => {
    if (name === '@tanstack/react-query') return { useQueryClient: () => ({}), useMutation: options => options };
    if (name === '@/lib/toast') return { toast: { warning: (...args) => messages.push(['warning', ...args]), error: message => messages.push(['error', message]) } };
    if (name === '@/lib/api') return { getApiErrorMessage: (error, fallback) => error?.message || fallback };
    return {};
  } });
  const mutation = isolated.exports.useUpdateChapter();
  mutation.onError({ statusCode: 409, message: 'Vui lòng tải lại trang' });
  mutation.onError({ statusCode: 500, message: 'Server error' });
  mutation.onError(null);
  assert.deepEqual(JSON.parse(JSON.stringify(messages)), [
    ['warning', 'Vui lòng tải lại trang', { duration: 8000 }],
    ['error', 'Server error'], ['error', 'Cập nhật chương thất bại!'],
  ]);
});
