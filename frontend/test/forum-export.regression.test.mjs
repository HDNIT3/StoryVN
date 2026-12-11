import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source = ts.transpileModule(fs.readFileSync(new URL('../features/forum/services/forum-export.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
function setup(listPages, reportPages = {}, failure) {
  const calls = [], exports = [];
  const service = {
    list: async (scope, page, status, range, limit) => { calls.push({ kind: 'posts', scope, page, status, range, limit }); return { data: listPages[page - 1] }; },
    reports: async (id, page, range, limit) => { calls.push({ kind: 'reports', id, page, range, limit }); return { data: reportPages[id]?.[page - 1] }; },
  };
  const isolated = { exports: {} };
  vm.runInNewContext(source, { module: isolated, exports: isolated.exports, require: name => name === './forum.service' ? { forumService: service } : { exportStatisticsExcel: async options => { exports.push(options); if (failure) throw failure; } } });
  return { run: isolated.exports.exportForum, calls, exports };
}
const plain = value => JSON.parse(JSON.stringify(value));
const range = { startDate: '2026-12-01', endDate: '2026-12-10' };
const post = (id, status, extra = {}) => ({ _id: id, title: `Title ${id}`, status, createdAt: '2026-12-09', ...extra });

test('forum export retains frozen sheets, order, privacy and all paginated source calls', async () => {
  const actual = {};
  for (const scope of ['me', 'admin']) for (const status of [undefined, 'VISIBLE', 'HIDDEN', 'DELETED']) {
    const f = setup([
      { items: [post('p1', 'VISIBLE', { userId: { displayName: 'QA author' }, reportCount: 4 }), post('p2', 'HIDDEN')], pagination: { totalPages: 2 } },
      { items: [post('p3', 'DELETED', { reportCount: 1 })], pagination: { totalPages: 2 } },
    ], {
      p1: [{ items: [{ _id: 'r1', userId: { displayName: 'QA reader' }, reason: 'QA reason', createdAt: '2026-12-02' }], pagination: { totalPages: 2 } }, { items: [{ _id: 'r2', createdAt: '2026-12-03' }], pagination: { totalPages: 2 } }],
      p2: [{ items: [], pagination: { totalPages: 0 } }], p3: [{ items: [], pagination: { totalPages: 1 } }],
    });
    await f.run(scope, range, status);
    assert.equal(f.exports.length, 1);
    assert.deepEqual(plain(f.exports[0].sheets[0].rows[0]), ['Matching posts', 3]);
    assert.equal(f.calls.filter(call => call.kind === 'reports').length, scope === 'admin' ? 4 : 0);
    actual[`${scope}/${status}`] = plain({ calls: f.calls, exports: f.exports });
  }
  const fixture = new URL('./fixtures/forum-export.json', import.meta.url);
  if (process.env.QUALITY_CAPTURE_FORUM_EXPORT === '1') { assert.equal(fs.existsSync(fixture), false, 'Original export contract cannot be overwritten'); fs.writeFileSync(fixture, JSON.stringify(actual, null, 2)); }
  assert.deepEqual(actual, JSON.parse(fs.readFileSync(fixture, 'utf8')));
});

test('empty forum exports keep a single page request and valid empty sheets', async () => {
  for (const scope of ['me', 'admin']) {
    const f = setup([{ items: [], pagination: { totalPages: 0 } }]);
    await f.run(scope, range);
    assert.equal(f.calls.length, 1);
    assert.equal(f.exports[0].sheets.length, scope === 'admin' ? 3 : 2);
    assert.deepEqual(plain(f.exports[0].sheets[1].rows), []);
  }
});

test('missing post pages reject without exporting a partial workbook', async () => {
  for (const pages of [[], [{ items: [post('p1', 'VISIBLE')], pagination: { totalPages: 2 } }]]) {
    const f = setup(pages);
    await assert.rejects(f.run('admin', range), { message: 'Không thể tải dữ liệu xuất.' });
    assert.equal(f.exports.length, 0);
    assert.equal(f.calls.filter(call => call.kind === 'reports').length, 0);
  }
});

test('missing report pages reject without exporting partial results', async () => {
  const f = setup([{ items: [post('p1', 'VISIBLE')], pagination: { totalPages: 1 } }], { p1: [{ items: [{ _id: 'r1' }], pagination: { totalPages: 2 } }] });
  await assert.rejects(f.run('admin', range), { message: 'Không thể tải báo cáo xuất.' });
  assert.equal(f.exports.length, 0);
  assert.equal(f.calls.length, 3);
});

test('export writer failures propagate unchanged', async () => {
  const failure = new Error('QA writer failed');
  const f = setup([{ items: [], pagination: { totalPages: 0 } }], {}, failure);
  await assert.rejects(f.run('me', range), error => error === failure);
});
