import { combinations } from './fixtures/combinations.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source = ts.transpileModule(fs.readFileSync(new URL('../features/notifications/hooks/useNotificationNavigation.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
function setup(role, response, failure) {
  const events = [];
  let dependencies;
  const isolated = { exports: {} };
  const router = { push: path => events.push({ type: 'push', path }) };
  const user = role === undefined ? null : { role };
  vm.runInNewContext(source, {
    module: isolated, exports: isolated.exports, URLSearchParams,
    require: name => {
      if (name === 'react') return { useCallback: (callback, deps) => { dependencies = deps; return callback; } };
      if (name === 'next/navigation') return { useRouter: () => router };
      if (name === '@/lib/context/AuthContext') return { useAuth: () => ({ user }) };
      if (name === '@/features/comments') return { commentService: { getCommentById: async id => { events.push({ type: 'get-comment', id }); if (failure) throw failure; return response; } } };
      throw new Error(`Unexpected dependency: ${name}`);
    },
  });
  const navigate = isolated.exports.useNotificationNavigation();
  assert.equal(dependencies[0], router);
  assert.equal(dependencies[1], user);
  return { navigate, hasTarget: isolated.exports.hasNotificationTarget, events };
}
const plain = value => JSON.parse(JSON.stringify(value));
const fixture = new URL('./fixtures/notification-navigation.json', import.meta.url);

test('notification navigation preserves every type/role/target/reference route and target availability', async () => {
  const actual = {};
  const stories = [undefined, null, 'qa-story', { _id: 'qa-id', slug: 'đường dẫn ? QA' }, { _id: 'qa-id' }];
  const chapters = [undefined, 'chapter-id', { chapterNumber: 0 }, { chapterNumber: 12 }];
  const references = [undefined, 'qa-comment', 'withdrawal:qa', 'support-admin:qa', 'support-user:QA /?', 'post:comment:extra'];
  for (const [type, role] of combinations(
    ['SYSTEM', 'MODERATION', 'NEW_CHAPTER', 'FORUM', 'COMMENT', 'REPLY', 'FOLLOW', 'UNKNOWN'],
    [undefined, 'ADMIN', 'MANAGER', 'AUTHOR', 'USER'],
  )) {
    const f = setup(role, { data: undefined });
    for (const [[storyIndex, storyId], [chapterIndex, chapterId], [referenceIndex, referenceId]] of combinations(
      stories.entries(),
      chapters.entries(),
      references.entries(),
    )) {
      f.events.length = 0;
      const notification = { type, storyId, chapterId, referenceId };
      await f.navigate(notification);
      actual[`${type}/${role}/${storyIndex}/${chapterIndex}/${referenceIndex}`] = { target: f.hasTarget(notification), events: plain(f.events) };
    }
  }
  if (process.env.QUALITY_CAPTURE_NOTIFICATION_NAVIGATION === '1') { assert.equal(fs.existsSync(fixture), false, 'Original notification routes cannot be overwritten'); fs.writeFileSync(fixture, JSON.stringify(actual, null, 2)); }
  assert.deepEqual(actual, JSON.parse(fs.readFileSync(fixture, 'utf8')));
});

test('comment details retain populated-field overrides, parent encoding and fetch-error fallback', async () => {
  const actual = {};
  const details = [undefined, null, {}, { parentId: 'qa-parent' }, { parentId: { _id: 'parent /?' } }, { storyId: { slug: 'resolved-story' }, chapterId: { chapterNumber: 4 } }, { storyId: 'raw-story-id', chapterId: 'raw-chapter-id' }, { storyId: {}, chapterId: {} }, { storyId: null, chapterId: null }, { chapterId: { chapterNumber: 0 } }];
  for (const type of ['COMMENT', 'REPLY']) for (const [index, data] of details.entries()) for (const failure of [false, true]) {
    const f = setup('USER', { data }, failure ? new Error('comment unavailable') : undefined);
    await f.navigate({ type, referenceId: 'comment /?', storyId: 'original-story', chapterId: { chapterNumber: 3 } });
    actual[`${type}/${index}/${failure}`] = f.events;
  }
  const path = new URL('./fixtures/notification-comment-targets.json', import.meta.url);
  if (process.env.QUALITY_CAPTURE_NOTIFICATION_NAVIGATION === '1') { assert.equal(fs.existsSync(path), false, 'Original comment navigation cannot be overwritten'); fs.writeFileSync(path, JSON.stringify(actual, null, 2)); }
  assert.deepEqual(plain(actual), JSON.parse(fs.readFileSync(path, 'utf8')));
  const fallback = setup('USER', undefined, new Error('offline'));
  await fallback.navigate({ type: 'COMMENT', referenceId: 'c1', storyId: 'qa' });
  assert.deepEqual(fallback.events, [{ type: 'get-comment', id: 'c1' }, { type: 'push', path: '/truyen/qa?commentId=c1&tab=comments#comment-c1' }]);
});

test('routes with no comment request still navigate immediately before the returned promise resolves', async () => {
  const f = setup('AUTHOR');
  const work = f.navigate({ type: 'NEW_CHAPTER', storyId: 'qa', chapterId: { chapterNumber: 3 } });
  assert.deepEqual(f.events, [{ type: 'push', path: '/truyen/qa/chuong/3' }]);
  await work;
  f.events.length = 0;
  const comment = f.navigate({ type: 'COMMENT', storyId: 'qa' });
  assert.deepEqual(f.events, [{ type: 'push', path: '/truyen/qa?tab=comments' }]);
  await comment;
});

test('comment navigation waits for fetched details before pushing the resolved target', async () => {
  let resolve;
  const pending = new Promise(done => { resolve = done; });
  const f = setup('USER', pending);
  const work = f.navigate({ type: 'REPLY', referenceId: 'c1', storyId: 'initial-story' });
  assert.deepEqual(f.events, [{ type: 'get-comment', id: 'c1' }]);
  resolve({ data: { storyId: { slug: 'resolved-story' }, parentId: 'root', chapterId: { chapterNumber: 4 } } });
  await work;
  assert.deepEqual(f.events, [{ type: 'get-comment', id: 'c1' }, { type: 'push', path: '/truyen/resolved-story/chuong/4?commentId=c1&parentId=root#comment-c1' }]);
});
