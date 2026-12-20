import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { JwtService } from '@nestjs/jwt';
import { Types } from 'mongoose';
import request from 'supertest';
import { isolatedApp } from './helpers/isolated-app.js';

describe('comment creation respects content and thread access', () => {
  let fixture: Awaited<ReturnType<typeof isolatedApp>>;
  const identities = {
    reader: new Types.ObjectId(),
    author: new Types.ObjectId(),
    admin: new Types.ObjectId(),
    manager: new Types.ObjectId(),
  };
  const tokens: Record<string, string> = {};
  const story = new Types.ObjectId(),
    root = new Types.ObjectId(),
    child = new Types.ObjectId();
  beforeAll(async () => {
    fixture = await isolatedApp();
    for (const [name, id] of Object.entries(identities)) {
      const role = name === 'reader' ? 'USER' : name.toUpperCase();
      await fixture.db
        .model('User')
        .create({
          _id: id,
          role,
          status: 'ACTIVE',
          email: `comment-${name}@example.invalid`,
          displayName: name,
        });
      tokens[name] = await fixture.app
        .get(JwtService)
        .signAsync(
          { sub: String(id), versionToken: 0, tokenType: 'access' },
          { secret: 'QA_TEST_quality_access_secret' },
        );
    }
  }, 120_000);
  afterAll(async () => {
    await fixture?.close();
  });
  beforeEach(async () => {
    await fixture.db.collection('comments').deleteMany({});
    await fixture.db.collection('stories').deleteMany({});
    await fixture.db
      .collection('stories')
      .insertOne({
        _id: story,
        authorId: identities.author,
        title: 'Comment access',
        slug: 'comment-access',
        status: 'PUBLISHED',
        visibility: 'PUBLIC',
        stats: { commentCount: 0 },
      });
    await fixture.db
      .model('Comment')
      .create({
        _id: root,
        userId: identities.author,
        storyId: story,
        content: 'Hidden thread',
        status: 'HIDDEN',
        replyCount: 0,
      });
  });
  const create = (name = 'reader', extra = {}) =>
    request(fixture.app.getHttpServer())
      .post('/api/comments')
      .set('Authorization', `Bearer ${tokens[name]}`)
      .send({
        storyId: String(story),
        content: 'Access test comment',
        ...extra,
      });
  async function expectNoWrites() {
    expect(
      await fixture.db
        .collection('comments')
        .countDocuments({ userId: identities.reader }),
    ).toBe(0);
    expect(
      (await fixture.db.collection('stories').findOne({ _id: story }))?.stats
        .commentCount,
    ).toBe(0);
    expect(
      (await fixture.db.collection('comments').findOne({ _id: root }))
        ?.replyCount,
    ).toBe(0);
  }

  it.each([
    { visibility: 'PRIVATE' },
    { hiddenByModerator: true },
    { visibility: 'PRIVATE', hiddenByModerator: true },
  ])(
    'rejects reader comments on inaccessible stories: %j',
    async (overrides) => {
      await fixture.db
        .collection('stories')
        .updateOne({ _id: story }, { $set: overrides });
      await create().expect(404);
      await expectNoWrites();
    },
  );
  it('rejects replying to a hidden parent without changing counters', async () => {
    await create('reader', { parentId: String(root) }).expect(404);
    await expectNoWrites();
  });
  it('rejects replying through a visible child of a hidden root', async () => {
    await fixture.db
      .model('Comment')
      .create({
        _id: child,
        userId: identities.author,
        storyId: story,
        parentId: root,
        content: 'Visible child',
        status: 'VISIBLE',
      });
    await create('reader', { parentId: String(child) }).expect(404);
    await expectNoWrites();
  });
  it.each(['author', 'admin', 'manager'])(
    'preserves existing moderation access for %s',
    async (name) => {
      await fixture.db
        .collection('stories')
        .updateOne(
          { _id: story },
          { $set: { visibility: 'PRIVATE', hiddenByModerator: true } },
        );
      await create(name, { parentId: String(root) }).expect(201);
      expect(
        (await fixture.db.collection('comments').findOne({ _id: root }))
          ?.replyCount,
      ).toBe(1);
    },
  );
  it('still creates comments and replies on public visible content', async () => {
    await fixture.db
      .collection('comments')
      .updateOne({ _id: root }, { $set: { status: 'VISIBLE' } });
    await create().expect(201);
    await create('reader', { parentId: String(root) }).expect(201);
    expect(
      (await fixture.db.collection('stories').findOne({ _id: story }))?.stats
        .commentCount,
    ).toBe(2);
  });
  it('still refuses creation on an unpublished story even for its author', async () => {
    await fixture.db
      .collection('stories')
      .updateOne({ _id: story }, { $set: { status: 'DRAFT' } });
    await create('author').expect(400);
  });
});
