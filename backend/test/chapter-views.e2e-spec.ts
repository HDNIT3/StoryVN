import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { JwtService } from '@nestjs/jwt';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Types } from 'mongoose';
import request from 'supertest';
import { isolatedApp } from './helpers/isolated-app.js';

describe('chapter reading view accounting', () => {
  let fixture: Awaited<ReturnType<typeof isolatedApp>>;
  let token: string;
  const author = new Types.ObjectId(),
    reader = new Types.ObjectId();
  const story = new Types.ObjectId(),
    free = new Types.ObjectId(),
    paid = new Types.ObjectId();
  const url = '/api/chapters/story/view-test/chapter/1';
  beforeAll(async () => {
    fixture = await isolatedApp();
    await fixture.db.model('User').create([
      {
        _id: author,
        email: 'view-author@example.invalid',
        displayName: 'Author',
        role: 'AUTHOR',
        status: 'ACTIVE',
      },
      {
        _id: reader,
        email: 'view-reader@example.invalid',
        displayName: 'Reader',
        role: 'USER',
        status: 'ACTIVE',
      },
    ]);
    token = await fixture.app
      .get(JwtService)
      .signAsync(
        { sub: String(reader), tokenType: 'access', versionToken: 0 },
        { secret: 'QA_TEST_quality_access_secret' },
      );
  }, 120_000);
  afterAll(async () => {
    await fixture?.close();
  });
  beforeEach(async () => {
    for (const collection of [
      'chapters',
      'stories',
      'story_daily_views',
      'chapter_unlocks',
      'wallets',
    ])
      await fixture.db.collection(collection).deleteMany({});
    await fixture.db
      .collection('stories')
      .insertOne({
        _id: story,
        slug: 'view-test',
        title: 'View test',
        authorId: author,
        status: 'PUBLISHED',
        visibility: 'PUBLIC',
        stats: { viewCount: 0 },
        updatedAt: new Date('2026-12-01'),
      });
    await fixture.db.collection('chapters').insertMany([
      {
        _id: free,
        storyId: story,
        chapterNumber: 1,
        title: 'Free',
        content: '<p>Free content</p>',
        isFree: true,
        coinPrice: 0,
        status: 'PUBLISHED',
        viewCount: 0,
        wordCount: 2,
        updatedAt: new Date('2026-12-01'),
      },
      {
        _id: paid,
        storyId: story,
        chapterNumber: 2,
        title: 'Paid',
        content: '<p>Paid content</p>',
        isFree: false,
        coinPrice: 10,
        status: 'PUBLISHED',
        viewCount: 0,
        wordCount: 2,
      },
    ]);
  });
  const get = (path = url) => request(fixture.app.getHttpServer()).get(path);
  const view = (id = free) =>
    request(fixture.app.getHttpServer()).post(
      `/api/chapters/${String(id)}/view`,
    );
  async function counts() {
    const chapter = await fixture.db
      .collection('chapters')
      .findOne({ _id: free });
    const parent = await fixture.db
      .collection('stories')
      .findOne({ _id: story });
    const daily = await fixture.db
      .collection('story_daily_views')
      .find({ storyId: story })
      .toArray();
    return [
      chapter?.viewCount ?? 0,
      parent?.stats.viewCount ?? 0,
      daily.reduce((sum, row) => sum + row.views, 0),
    ];
  }

  it('SSR and browser content loads do not count as two reading visits', async () => {
    await get().expect(200);
    await get().expect(200);
    expect(await counts()).toEqual([0, 0, 0]);
  });

  it('documents all public chapter query parameters and their validation bounds', () => {
    const document = SwaggerModule.createDocument(
      fixture.app,
      new DocumentBuilder().setTitle('Chapter contract').build(),
    );
    const operation = document.paths['/api/chapters/story/{slug}'].get!;
    const parameters = operation.parameters!.filter(
      (parameter) => 'in' in parameter && parameter.in === 'query',
    );
    expect(
      parameters
        .map((parameter) => 'name' in parameter && parameter.name)
        .sort(),
    ).toEqual(['aroundChapter', 'limit', 'order', 'page', 'scope', 'search']);
    const limit = parameters.find(
      (parameter) => 'name' in parameter && parameter.name === 'limit',
    );
    expect(limit).toMatchObject({
      required: false,
      schema: { minimum: 1, maximum: 200 },
    });
  });

  it('records one displayed free chapter in chapter, story and daily totals, without counting refetches', async () => {
    await get().expect(200);
    const result = await view().expect(200);
    expect(result.body.data.viewCount).toBe(1);
    await get().expect(200);
    await get().expect(200);
    expect(await counts()).toEqual([1, 1, 1]);
    expect(
      (await fixture.db.collection('chapters').findOne({ _id: free }))
        ?.updatedAt,
    ).toEqual(new Date('2026-12-01'));
    expect(
      (await fixture.db.collection('stories').findOne({ _id: story }))
        ?.updatedAt,
    ).toEqual(new Date('2026-12-01'));
    await view().expect(200);
    expect(await counts()).toEqual([2, 2, 2]);
  });

  it.each(['Story', 'StoryDailyView'])(
    'rolls all view counters back if writing %s fails, then accepts a retry',
    async (modelName) => {
      const failure = vi
        .spyOn(fixture.db.model(modelName), 'updateOne')
        .mockRejectedValueOnce(new Error('QA_TEST_view_write_failure'));
      try {
        await view().expect(500);
      } finally {
        failure.mockRestore();
      }
      expect(await counts()).toEqual([0, 0, 0]);
      await view().expect(200);
      expect(await counts()).toEqual([1, 1, 1]);
    },
  );

  it('keeps chapter, story and daily counters consistent for concurrent visits', async () => {
    const responses = await Promise.all(
      Array.from({ length: 10 }, () => view()),
    );
    expect(responses.map((response) => response.status)).toEqual(
      Array(10).fill(200),
    );
    expect(await counts()).toEqual([10, 10, 10]);
  });

  it('does not count locked content, invalid chapters or inaccessible stories', async () => {
    const locked = await get('/api/chapters/story/view-test/chapter/2').expect(
      200,
    );
    expect(locked.body.data.content).toBe('');
    await view(paid).expect(403);
    await view(paid).set('Authorization', `Bearer ${token}`).expect(403);
    await request(fixture.app.getHttpServer())
      .post('/api/chapters/invalid/view')
      .expect(400);
    await view(new Types.ObjectId()).expect(404);
    await fixture.db
      .collection('stories')
      .updateOne({ _id: story }, { $set: { visibility: 'PRIVATE' } });
    await view().expect(404);
    expect(await counts()).toEqual([0, 0, 0]);
  });

  it('counts paid chapters only when an authorized reader displays their unlocked content', async () => {
    await fixture.db
      .collection('chapter_unlocks')
      .insertOne({
        userId: reader,
        chapterId: paid,
        storyId: story,
        coinPrice: 10,
        unlockedAt: new Date(),
      });
    await get('/api/chapters/story/view-test/chapter/2')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(
      (await fixture.db.collection('stories').findOne({ _id: story }))?.stats
        .viewCount,
    ).toBe(0);
    await view(paid).set('Authorization', `Bearer ${token}`).expect(200);
    expect(
      (await fixture.db.collection('chapters').findOne({ _id: paid }))
        ?.viewCount,
    ).toBe(1);
    expect(
      (await fixture.db.collection('stories').findOne({ _id: story }))?.stats
        .viewCount,
    ).toBe(1);
  });

  it('does not count a purchase and its automatic content refresh as extra reading visits', async () => {
    await fixture.db
      .model('Wallet')
      .create({ userId: reader, balance: 100, totalSpent: 0 });
    const result = await request(fixture.app.getHttpServer())
      .post(`/api/chapters/${String(paid)}/unlock`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(result.body.data.chapter.viewCount).toBe(0);
    expect(result.body.data.wallet.balance).toBe(90);
    await get('/api/chapters/story/view-test/chapter/2')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(
      (await fixture.db.collection('chapters').findOne({ _id: paid }))
        ?.viewCount,
    ).toBe(0);
    expect(
      (await fixture.db.collection('stories').findOne({ _id: story }))?.stats
        .viewCount,
    ).toBe(0);
    await view(paid).set('Authorization', `Bearer ${token}`).expect(200);
    await get('/api/chapters/story/view-test/chapter/2')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(
      (await fixture.db.collection('chapters').findOne({ _id: paid }))
        ?.viewCount,
    ).toBe(1);
    expect(
      (await fixture.db.collection('stories').findOne({ _id: story }))?.stats
        .viewCount,
    ).toBe(1);
    expect(
      await fixture.db
        .collection('chapter_unlocks')
        .countDocuments({ chapterId: paid, userId: reader }),
    ).toBe(1);
  });

  it('pagination audit: limit without page still loads all chapters; explicit pages expose chapter 201', async () => {
    await fixture.db.collection('chapters').insertMany(
      Array.from({ length: 199 }, (_, index) => ({
        storyId: story,
        chapterNumber: index + 3,
        title: `Chapter ${index + 3}`,
        status: 'PUBLISHED',
        isFree: true,
        coinPrice: 0,
      })),
    );
    const first = await get(
      '/api/chapters/story/view-test?limit=200&order=asc',
    ).expect(200);
    expect(first.body.data.total).toBe(201);
    expect(first.body.data.items).toHaveLength(201);
    const paged = await get(
      '/api/chapters/story/view-test?page=1&limit=200&order=asc',
    ).expect(200);
    expect(paged.body.data.items).toHaveLength(200);
    const last = await get(
      '/api/chapters/story/view-test?page=2&limit=200&order=asc',
    ).expect(200);
    expect(
      last.body.data.items.map(
        (item: { chapterNumber: number }) => item.chapterNumber,
      ),
    ).toEqual([201]);
    expect(await counts()).toEqual([0, 0, 0]);
  });

  async function addLongTableOfContents() {
    await fixture.db.collection('chapters').insertMany(
      Array.from({ length: 199 }, (_, index) => ({
        storyId: story,
        chapterNumber: index + 3,
        title: index === 198 ? 'Cuộc hẹn [cuối]' : `Hành trình ${index + 3}`,
        status: 'PUBLISHED',
        isFree: true,
        coinPrice: 0,
      })),
    );
  }

  it('paginates ten chapters and searches titles or numbers beyond the current page', async () => {
    await addLongTableOfContents();
    const first = await get(
      '/api/chapters/story/view-test?page=1&limit=10',
    ).expect(200);
    expect(
      first.body.data.items.map(
        (item: { chapterNumber: number }) => item.chapterNumber,
      ),
    ).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(first.body.data.totalPages).toBe(21);
    const last = await get(
      '/api/chapters/story/view-test?page=21&limit=10',
    ).expect(200);
    expect(last.body.data.items[0].chapterNumber).toBe(201);
    for (const search of ['201', 'Chương 201', 'cuộc hẹn', '[cuối]']) {
      const result = await get(
        `/api/chapters/story/view-test?page=1&limit=10&search=${encodeURIComponent(search)}`,
      ).expect(200);
      expect(result.body.data.total).toBe(1);
      expect(result.body.data.items[0].chapterNumber).toBe(201);
    }
    const literal = await get(
      '/api/chapters/story/view-test?page=1&limit=10&search=.*',
    ).expect(200);
    expect(literal.body.data.items).toEqual([]);
    expect(await counts()).toEqual([0, 0, 0]);
  });

  it('locates the current chapter page in either order and avoids full navigation payloads', async () => {
    await addLongTableOfContents();
    const asc = await get(
      '/api/chapters/story/view-test?aroundChapter=195&limit=10',
    ).expect(200);
    expect(asc.body.data.page).toBe(20);
    expect(
      asc.body.data.items.some(
        (item: { chapterNumber: number }) => item.chapterNumber === 195,
      ),
    ).toBe(true);
    const desc = await get(
      '/api/chapters/story/view-test?aroundChapter=195&limit=10&order=desc',
    ).expect(200);
    expect(desc.body.data.page).toBe(1);
    expect(desc.body.data.items[0].chapterNumber).toBe(201);
    const reading = await get(`${url}?includeChapterList=false`).expect(200);
    expect(reading.body.data.chapterCount).toBe(201);
    expect(reading.body.data.chaptersList).toEqual([]);
    expect(reading.body.data.nextChapter.chapterNumber).toBe(2);
    const invalid = [
      'page=0',
      'page=abc',
      'limit=201',
      'aroundChapter=-1',
      'order=invalid',
    ];
    for (const query of invalid)
      await get(`/api/chapters/story/view-test?${query}`).expect(400);
  });

  it('keeps unreleased chapters out of search and current-chapter positioning', async () => {
    await addLongTableOfContents();
    await fixture.db
      .collection('chapters')
      .updateOne({ _id: paid }, { $set: { status: 'DRAFT' } });
    const hidden = await get(
      '/api/chapters/story/view-test?page=1&limit=10&search=201',
    ).expect(200);
    expect(hidden.body.data.items).toEqual([]);
    const around = await get(
      '/api/chapters/story/view-test?aroundChapter=195&limit=10',
    ).expect(200);
    expect(around.body.data.page).toBe(1);
    expect(around.body.data.total).toBe(1);
    const readerScope = await get(
      '/api/chapters/story/view-test?scope=reader&page=1&limit=10&search=201',
    ).expect(200);
    expect(readerScope.body.data.total).toBe(0);
    const authorToken = await fixture.app
      .get(JwtService)
      .signAsync(
        { sub: String(author), tokenType: 'access', versionToken: 0 },
        { secret: 'QA_TEST_quality_access_secret' },
      );
    const authorScope = await get(
      '/api/chapters/story/view-test?scope=reader&aroundChapter=195&limit=10',
    )
      .set('Authorization', `Bearer ${authorToken}`)
      .expect(200);
    expect(authorScope.body.data.total).toBe(201);
    expect(authorScope.body.data.page).toBe(20);
  });

  it('paginates author chapters and searches globally while keeping full-story statistics', async () => {
    await addLongTableOfContents();
    const authorToken = await fixture.app
      .get(JwtService)
      .signAsync(
        { sub: String(author), tokenType: 'access', versionToken: 0 },
        { secret: 'QA_TEST_quality_access_secret' },
      );
    const base = `/api/chapters?storyId=${String(story)}&page=2&limit=20`;
    const result = await get(base)
      .set('Authorization', `Bearer ${authorToken}`)
      .expect(200);
    expect(result.body.data.items).toHaveLength(20);
    expect(result.body.data.items[0].chapterNumber).toBe(21);
    expect(result.body.data.stats.totalChapters).toBe(201);
    const searched = await get(`${base}&search=201`)
      .set('Authorization', `Bearer ${authorToken}`)
      .expect(200);
    expect(searched.body.data.page).toBe(1);
    expect(searched.body.data.total).toBe(1);
    expect(searched.body.data.items[0].chapterNumber).toBe(201);
    expect(searched.body.data.stats.totalChapters).toBe(201);
  });
});
