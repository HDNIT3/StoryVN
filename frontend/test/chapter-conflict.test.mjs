import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function loadChapterMutations(path = '../features/chapters/queries/useChapterQueries.ts') {
  const source = ts.transpileModule(fs.readFileSync(new URL(path, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const messages = [], isolated = { exports: {} };
  vm.runInNewContext(source, { module: isolated, exports: isolated.exports, require: name => {
    if (name === '@tanstack/react-query') return { useQueryClient: () => ({}), useMutation: options => options };
    if (name === '@/lib/toast') return { toast: { warning: (...args) => messages.push(['warning', ...args]), error: message => messages.push(['error', message]) } };
    if (name === '@/lib/api') return { getApiErrorMessage: (error, fallback) => error?.message || fallback };
    return {};
  } });
  return { hooks: isolated.exports, messages };
}

test('chapter moderation displays API details and keeps a fallback for missing messages', () => {
  const { hooks, messages } = loadChapterMutations('../features/admin/queries/useAdminChapterQueries.ts');
  const message = 'Không thể phê duyệt Chương 6 vì Chương 5 chưa được xuất bản.';
  hooks.useApproveChapter().onError({ statusCode: 400, message });
  hooks.useApproveChapter().onError(null);
  assert.deepEqual(messages, [['error', message], ['error', 'Phê duyệt chương thất bại']]);
  for (const name of ['useRejectChapter', 'useUnpublishChapter', 'useHideChapter', 'useUnhideChapter', 'useResetPendingChapter']) {
    hooks[name]().onError({ statusCode: 409, message: 'Nội dung vừa thay đổi. Vui lòng tải lại.' });
    assert.deepEqual(messages.at(-1), ['error', 'Nội dung vừa thay đổi. Vui lòng tải lại.']);
  }
});

test('bulk submission displays the chapter and reason from a plain API error', () => {
  const { hooks, messages } = loadChapterMutations();
  const mutation = hooks.useBulkSubmitChapters();
  const message = 'Lịch chương 6 đã qua. Hãy chọn giờ mới hoặc bỏ hẹn giờ.';
  mutation.onError({ statusCode: 400, message });
  mutation.onError(null);
  assert.deepEqual(messages, [
    ['error', message],
    ['error', 'Không thể gửi duyệt các chương đã chọn. Vui lòng tải lại danh sách và thử lại.'],
  ]);
});

test('chapter update conflicts display the server reload warning; other errors remain errors', () => {
  const { hooks, messages } = loadChapterMutations();
  const mutation = hooks.useUpdateChapter();
  mutation.onError({ statusCode: 409, message: 'Vui lòng tải lại trang' });
  mutation.onError({ statusCode: 500, message: 'Server error' });
  mutation.onError(null);
  assert.deepEqual(JSON.parse(JSON.stringify(messages)), [
    ['warning', 'Vui lòng tải lại trang', { duration: 8000 }],
    ['error', 'Server error'], ['error', 'Cập nhật chương thất bại!'],
  ]);
});
