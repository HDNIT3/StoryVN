import { beforeAll, afterAll, describe, expect, it, vi } from 'vitest';
import { Types } from 'mongoose';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isolatedApp } from '../../../helpers/isolated-app.js';
import { UserRole } from '../../../../src/modules/users/schemas/user.schema.js';
import { AdminDashboardService } from '../../../../src/modules/admin-dashboard/admin-dashboard.service.js';

const id = (value: number) => new Types.ObjectId(value.toString(16).padStart(24, '0'));
const at = (day: number) => new Date(`2026-12-${String(day).padStart(2, '0')}T03:00:00Z`);
const expectedFile = fileURLToPath(new URL('./fixtures/dashboard-contract.json', import.meta.url));
let fixture: Awaited<ReturnType<typeof isolatedApp>>;
beforeAll(async () => {
  fixture = await isolatedApp();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-10T10:00:00Z'));
  const db = fixture.db;
  await db.collection('users').insertMany([
    { _id: id(1), displayName: 'QA Author', email: 'author@example.invalid', role: 'AUTHOR', status: 'ACTIVE', createdAt: at(5) },
    { _id: id(2), displayName: 'QA Applicant', email: 'applicant@example.invalid', role: 'USER', status: 'ACTIVE', createdAt: at(8) },
    { _id: id(3), displayName: 'QA Banned', email: 'banned@example.invalid', role: 'USER', status: 'BANNED', createdAt: at(9) },
  ]);
  await db.collection('author_profiles').insertOne({ _id: id(4), userId: id(1), penName: 'QA Approved' });
  await db.collection('author_requests').insertMany([
    { _id: id(5), userId: id(1), penName: 'QA Old application', status: 'PENDING', createdAt: at(8) },
    { _id: id(6), userId: id(2), penName: 'QA Pending', status: 'PENDING', createdAt: at(9) },
  ]);
  await db.collection('genres').insertOne({ _id: id(7), name: 'QA Genre' });
  await db.collection('stories').insertMany([
    { _id: id(10), authorId: id(1), title: 'QA Published', slug: 'qa-published', status: 'PUBLISHED', visibility: 'PUBLIC', genreIds: [id(7)], createdAt: at(6), stats: { viewCount: 30, followCount: 4, chapterCount: 2, ratingAverage: 4, ratingCount: 2 } },
    { _id: id(11), authorId: id(2), title: 'QA Pending', slug: 'qa-pending', status: 'PENDING_REVIEW', visibility: 'PRIVATE', genreIds: [id(7), id(8)], createdAt: at(9), stats: { viewCount: 5, followCount: 0, chapterCount: 0, ratingAverage: 0, ratingCount: 0 } },
    { _id: id(12), authorId: id(1), title: 'QA Draft', slug: 'qa-draft', status: 'DRAFT', visibility: 'PRIVATE', genreIds: [id(7)], createdAt: at(10), stats: { viewCount: 0, followCount: 0, chapterCount: 0, ratingAverage: 0, ratingCount: 0 } },
  ]);
  await db.collection('chapters').insertMany([
    { _id: id(20), storyId: id(10), title: 'QA Official', chapterNumber: 1, status: 'PUBLISHED', createdAt: at(8), revisions: [{ status: 'PENDING_REVIEW' }] },
    { _id: id(21), storyId: id(10), title: 'QA Draft', chapterNumber: 2, status: 'DRAFT', createdAt: at(9) },
    { _id: id(22), storyId: id(11), title: 'QA Pending chapter', chapterNumber: 1, status: 'PENDING_REVIEW', createdAt: at(10) },
  ]);
  await db.collection('story_daily_views').insertMany([
    { _id: id(30), storyId: id(10), date: '2026-12-08', views: 10 },
    { _id: id(31), storyId: id(10), date: '2026-12-10', views: 20 },
    { _id: id(32), storyId: id(11), date: '2026-12-10', views: 5 },
  ]);
  await db.collection('story_ratings').insertMany([
    { _id: id(40), storyId: id(10), userId: id(2), rating: 5, status: 'VISIBLE', createdAt: at(8) },
    { _id: id(41), storyId: id(11), userId: id(3), rating: 1, status: 'HIDDEN', createdAt: at(9) },
  ]);
  await db.collection('comments').insertOne({ _id: id(50), storyId: id(10), userId: id(2), content: 'QA comment', status: 'VISIBLE', createdAt: at(8) });
  await db.collection('coin_packages').insertOne({ _id: id(60), name: 'QA Package' });
  await db.collection('transactions').insertMany([
    { _id: id(61), userId: id(2), packageId: id(60), orderCode: 'QA_SUCCESS', status: 'SUCCESS', amount: 10000, coinAmount: 100, bonusCoin: 10, totalCoin: 110, createdAt: at(8) },
    { _id: id(62), userId: id(3), packageId: id(60), orderCode: 'QA_FAILED', status: 'FAILED', amount: 20000, coinAmount: 200, bonusCoin: 0, totalCoin: 200, createdAt: at(9) },
  ]);
}, 120000);
afterAll(async () => { vi.useRealTimers(); await fixture?.close(); });

describe('dashboard contract with isolated real MongoDB aggregates', () => {
  it('keeps published totals across periods and matches the selected author dashboard', async () => {
    const service = fixture.app.get(AdminDashboardService);
    const range = { startDate: '2026-12-10', endDate: '2026-12-10' };
    const result = await service.searchAuthors({ ...range, q: 'approved', minStories: 1, maxChapters: 0, minViews: 20 });
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({ _id: String(id(1)), stories: 1, chapters: 0, views: 20 });
    const selected = await service.getContentStatistics({ ...range, authorId: result.items[0]._id });
    expect(selected.counts).toMatchObject({ chapters: 0, views: 20 });
    expect((await service.searchAuthors({ q: 'old application' })).items).toEqual([]);
    expect((await service.searchAuthors({ maxStories: 0 })).items).toMatchObject([{ penName: 'QA Pending', chapters: 1, views: 5 }]);
    expect((await service.searchAuthors({})).items[0]).toMatchObject({ chapters: 2, views: 30 });
  });

  it('retains complete overview/content payloads for all-time, explicit range, author and numeric range queries', async () => {
    const service = fixture.app.get(AdminDashboardService);
    const range = { startDate: '2026-12-08', endDate: '2026-12-10' };
    const actual = JSON.parse(JSON.stringify({
      overviewAll: await service.getOverview(), overviewRange: await service.getOverview(range), overviewNumeric: await service.getOverview(3),
      contentAll: await service.getContentStatistics(), contentRange: await service.getContentStatistics(range),
      contentAuthor: await service.getContentStatistics({ ...range, authorId: String(id(1)) }), contentEmpty: await service.getContentStatistics({ ...range, authorId: String(id(99)) }),
    }));
    expect(actual.overviewRange.kpi.revenue.total).toBe(10000);
    expect(actual.overviewNumeric).toEqual(actual.overviewRange);
    expect(actual.contentAuthor.counts).toEqual({ stories: 1, chapters: 2, authors: 1, views: 30 });
    expect(actual.contentEmpty.counts).toEqual({ stories: 0, chapters: 0, authors: 0, views: 0 });
    if (process.env.QUALITY_CAPTURE_DASHBOARD === '1') {
      expect(existsSync(expectedFile)).toBe(false);
      mkdirSync(dirname(expectedFile), { recursive: true });
      writeFileSync(expectedFile, JSON.stringify(actual, null, 2));
    }
    expect(actual).toEqual(JSON.parse(readFileSync(expectedFile, 'utf8')));
  });
});

it('counts open queues, including pending revisions, and restricts transactions to admins', async () => {
  const service = fixture.app.get(AdminDashboardService);
  const db = fixture.db;
  await db.collection('forum_posts').insertMany([{ status: 'PENDING' }, { status: 'VISIBLE' }]);
  await db.collection('content_reports').insertOne({ status: 'PENDING' });
  await db.collection('support_tickets').insertMany([
    { ticketCode: 'SP-A', status: 'OPEN' }, { ticketCode: 'SP-B', status: 'RESOLVED' },
  ]);
  await db.collection('withdrawal_requests').insertOne({ status: 'PENDING' });
  await db.collection('transactions').insertOne({ status: 'PENDING', transactionCode: 'QA-PENDING' });
  const counts = { stories: 1, chapters: 2, authors: 2, forum: 1, reports: 1, support: 1, withdrawals: 1 };
  expect(await service.getPendingCounts(UserRole.ADMIN)).toEqual({ ...counts, transactions: 1 });
  const manager = await service.getPendingCounts(UserRole.MANAGER);
  expect(manager).toMatchObject(counts);
  expect(manager.transactions).toBeUndefined();
  await db.collection('forum_posts').updateOne({ status: 'PENDING' }, { $set: { status: 'VISIBLE' } });
  expect((await service.getPendingCounts(UserRole.ADMIN)).forum).toBe(0);
});
