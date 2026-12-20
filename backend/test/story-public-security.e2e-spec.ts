import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { JwtService } from '@nestjs/jwt';
import { Types } from 'mongoose';
import request from 'supertest';
import { isolatedApp } from './helpers/isolated-app.js';

describe('public story visibility and literal search', () => {
  let fixture: Awaited<ReturnType<typeof isolatedApp>>;
  let token: string;
  const author = new Types.ObjectId(),
    reader = new Types.ObjectId();
  const genre = new Types.ObjectId();
  const visible = new Types.ObjectId(),
    other = new Types.ObjectId();
  const hidden = new Types.ObjectId(),
    privateStory = new Types.ObjectId();

  beforeAll(async () => {
    fixture = await isolatedApp();
    await fixture.db.model('User').create([
      {
        _id: author,
        email: 'public-security-author@example.invalid',
        displayName: 'Writer',
        role: 'AUTHOR',
        status: 'ACTIVE',
      },
      {
        _id: reader,
        email: 'public-security-reader@example.invalid',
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
    await fixture.db.collection('genres').insertOne({
      _id: genre,
      slug: 'security-genre',
      name: 'Security genre',
    });
    await fixture.db.collection('author_profiles').insertOne({
      userId: author,
      penName: 'Writer [A]',
      slug: 'security-author',
      status: 'APPROVED',
    });
    await fixture.db
      .collection('follows')
      .insertOne({ userId: reader, targetId: author, targetType: 'AUTHOR' });
    const entries = [
      { _id: visible, slug: 'literal-visible', title: 'Tale [A].*' },
      { _id: other, slug: 'other-visible', title: 'Tale Axxxx' },
      {
        _id: hidden,
        slug: 'hidden-story',
        title: 'Hidden story',
        hiddenByModerator: true,
      },
      {
        _id: privateStory,
        slug: 'private-story',
        title: 'Private story',
        visibility: 'PRIVATE',
      },
    ];
    await fixture.db.collection('stories').insertMany(
      entries.map((entry) => ({
        authorId: author,
        genreIds: [genre],
        tagIds: [],
        status: 'PUBLISHED',
        visibility: 'PUBLIC',
        progressState: 'ONGOING',
        description: 'Fixture description',
        publishedAt: new Date('2026-12-01'),
        updatedAt: new Date('2026-12-02'),
        stats: {
          chapterCount: 1,
          wordCount: 2,
          viewCount: 100,
          ratingAverage: 5,
          ratingCount: 1,
        },
        ...entry,
      })),
    );
    await fixture.db.collection('chapters').insertMany(
      entries.map((entry) => ({
        storyId: entry._id,
        chapterNumber: 1,
        title: 'Chapter',
        content: 'Fixture chapter',
        status: 'PUBLISHED',
        isFree: true,
        wordCount: 2,
      })),
    );
    await fixture.db.collection('story_daily_views').insertMany(
      entries.map((entry) => ({
        storyId: entry._id,
        date: '2026-12-01',
        views: 10,
      })),
    );
  }, 120_000);
  afterAll(async () => {
    await fixture?.close();
  });
  const get = (path: string) => request(fixture.app.getHttpServer()).get(path);

  it.each([
    '/api/stories',
    '/api/stories?sortBy=views&startDate=2026-12-01&endDate=2026-12-01',
    '/api/stories/latest-updated',
    '/api/stories/top-views',
    '/api/stories/top-views?timeFrame=week',
    '/api/stories/top-word-count',
    '/api/stories/rankings',
    '/api/stories/literal-visible/same-genre',
  ])('excludes hidden/private stories from %s', async (path) => {
    const response = await get(path).expect(200);
    const data = response.body.data;
    const items = Array.isArray(data) ? data : data.items;
    expect(items.length).toBeGreaterThan(0);
    expect(
      items.every((item: { slug: string }) =>
        ['literal-visible', 'other-visible'].includes(item.slug),
      ),
    ).toBe(true);
  });

  it.each(['for-you', 'recommendations'])(
    'keeps hidden stories outside %s',
    async (route) => {
      const response = await get(`/api/stories/${route}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      expect(response.body.data.personalized).toBe(true);
      expect(response.body.data.items.length).toBeGreaterThan(0);
      expect(
        response.body.data.items.every((item: { slug: string }) =>
          ['literal-visible', 'other-visible'].includes(item.slug),
        ),
      ).toBe(true);
    },
  );

  it('blocks hidden story details by slug and id and excludes related metadata', async () => {
    await get('/api/stories/hidden-story').expect(404);
    await get(`/api/stories/${hidden}`).expect(404);
    await get('/api/stories/private-story').expect(404);
    const detail = await get('/api/stories/literal-visible').expect(200);
    expect(
      detail.body.data.sameGenreStories.map(
        (item: { slug: string }) => item.slug,
      ),
    ).toEqual(['other-visible']);
    const related = await get('/api/stories/hidden-story/same-genre').expect(
      200,
    );
    expect(related.body.data).toEqual([]);
  });

  it.each([
    '/api/stories',
    '/api/stories/latest-updated',
    '/api/stories/for-you',
  ])('treats regex characters as literal text on %s', async (path) => {
    const response = await get(path)
      .query({ search: '[A].*' })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(
      response.body.data.items.map((item: { slug: string }) => item.slug),
    ).toEqual(['literal-visible']);
    const missing = await get(path)
      .query({ search: '[' })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(
      missing.body.data.items.map((item: { slug: string }) => item.slug),
    ).toEqual(
      path.endsWith('latest-updated')
        ? ['literal-visible']
        : ['other-visible', 'literal-visible'],
    );
    await get(path)
      .query({ search: 'x'.repeat(200) })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    await get(path)
      .query({ search: 'x'.repeat(201) })
      .set('Authorization', `Bearer ${token}`)
      .expect(400);
  });

  it('retains case-insensitive title/slug and literal pen-name search', async () => {
    for (const search of ['tALE [a].*', 'literal-visible', 'Writer [A]']) {
      const response = await get('/api/stories').query({ search }).expect(200);
      const slugs = response.body.data.items.map(
        (item: { slug: string }) => item.slug,
      );
      expect(slugs).toContain('literal-visible');
      expect(slugs).not.toContain('hidden-story');
      expect(slugs).not.toContain('private-story');
    }
  });

  it('preserves owner access to hidden and private stories in the management list', async () => {
    const authorToken = await fixture.app.get(JwtService).signAsync(
      { sub: String(author), tokenType: 'access', versionToken: 0 },
      { secret: 'QA_TEST_quality_access_secret' },
    );
    const response = await get('/api/stories/my')
      .set('Authorization', `Bearer ${authorToken}`).expect(200);
    const slugs = response.body.data.items.map((item: { slug: string }) => item.slug);
    expect(slugs).toContain('hidden-story');
    expect(slugs).toContain('private-story');
  });

  it('makes an otherwise public story discoverable again when moderation unhides it', async () => {
    await fixture.db.collection('stories').updateOne({ _id: hidden }, { $set: { hiddenByModerator: false } });
    try {
      await get('/api/stories/hidden-story').expect(200);
      const response = await get('/api/stories').query({ search: 'Hidden story' }).expect(200);
      expect(response.body.data.items.map((item: { slug: string }) => item.slug)).toEqual(['hidden-story']);
    } finally {
      await fixture.db.collection('stories').updateOne({ _id: hidden }, { $set: { hiddenByModerator: true } });
    }
  });
});
