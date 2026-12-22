import { beforeAll, afterAll, beforeEach, describe, it, expect, vi } from 'vitest';
import { hash } from 'bcrypt';
import { Types } from 'mongoose';
import request from 'supertest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { ChapterReleaseService } from '../src/modules/chapters/services/chapter-release.service.js';
import { isolatedApp } from './helpers/isolated-app.js';

describe('chapter writing lifecycle — isolated HTTP/database', () => {
  let fixture: Awaited<ReturnType<typeof isolatedApp>>;
  const tokens: Record<string, string> = {};
  const ids: Record<string, Types.ObjectId> = {};
  const storyId = new Types.ObjectId();
  const api = (method: 'get' | 'post' | 'patch', path: string, actor = 'author') => request(fixture.app.getHttpServer())[method]('/api' + path).set('Authorization', 'Bearer ' + tokens[actor]);
  const create = (n: number, content = '<p>Nội dung truyện</p>', action = 'DRAFT') => api('post', '/chapters').send({ storyId: String(storyId), chapterNumber: n, title: 'Chương ' + n, content, action });
  const approve = (id: string) => api('patch', '/admin/chapters/' + id + '/approve', 'admin').send({});
  const stored = () => fixture.db.collection('chapters').find({ storyId }).sort({ chapterNumber: 1 }).toArray();
  beforeAll(async () => {
    fixture = await isolatedApp();
    for (const [name, role] of [['author', 'AUTHOR'], ['other', 'AUTHOR'], ['admin', 'ADMIN'], ['reader', 'USER']]) {
      const user = await fixture.db.model('User').create({ email: `chapter_${name}@example.invalid`, displayName: 'Chapter QA ' + name, role, status: 'ACTIVE', passwordHash: await hash('QA_password_123!', 4) });
      ids[name] = user._id;
      const login = await request(fixture.app.getHttpServer()).post('/api/auth/login').send({ email: user.email, password: 'QA_password_123!' }).expect(200);
      tokens[name] = login.body.data.accessToken;
    }
    await fixture.db.collection('stories').insertOne({ _id: storyId, authorId: ids.author, title: 'Chapter QA', slug: 'chapter-writing-qa', status: 'PUBLISHED', visibility: 'PUBLIC', stats: {}, createdAt: new Date(), updatedAt: new Date() });
  }, 180000);
  afterAll(async () => { await fixture?.close(); });
  beforeEach(async () => { await fixture.db.collection('chapters').deleteMany({ storyId }); });

  const later = '2099-02-02T13:00:00.000Z';

  it.each(['DRAFT', 'PENDING_REVIEW', 'REJECTED'])('allows drafts only while the parent story is %s, including direct and bulk API calls', async (status) => {
    const stories = fixture.db.collection('stories');
    await stories.updateOne({ _id: storyId }, { $set: { status } });
    try {
      const first = (await create(1).expect(201)).body.data._id;
      await create(2, 'Blocked content', 'SUBMIT').expect(400);
      await api('patch', '/chapters/' + first).send({ action: 'SUBMIT' }).expect(400);
      await api('post', '/chapters/bulk-submit').send({ chapterIds: [first] }).expect(400);
      expect((await stored()).map(row => row.status)).toEqual(['DRAFT']);
      await fixture.db.collection('chapters').updateOne({ _id: new Types.ObjectId(first) }, { $set: { status: 'PENDING_REVIEW' } });
      await approve(first).expect(400);
      expect((await stored())[0].status).toBe('PENDING_REVIEW');
      await api('patch', '/chapters/' + first).send({ action: 'WITHDRAW' }).expect(200);
      await api('patch', '/chapters/' + first).send({ content: 'Updated draft', action: 'DRAFT' }).expect(200);
      await stories.updateOne({ _id: storyId }, { $set: { status: 'PUBLISHED' } });
      await api('patch', '/chapters/' + first).send({ action: 'SUBMIT' }).expect(200);
      await approve(first).expect(200);
      expect((await stored())[0].status).toBe('PUBLISHED');
    } finally {
      await stories.updateOne({ _id: storyId }, { $set: { status: 'PUBLISHED' } });
    }
  });
  const earlier = '2099-02-01T13:00:00.000Z';

  it('keeps an approved chapter waiting for release while its approved parent is PRIVATE even without a date', async () => {
    await fixture.db.collection('stories').updateOne({ _id: storyId }, { $set: { visibility: 'PRIVATE' } });
    try {
      const id = (await create(1, 'Approved but private', 'SUBMIT').expect(201)).body.data._id;
      await approve(id).expect(200);
      expect((await stored())[0].status).toBe('SCHEDULED');
      await api('get', '/chapters/' + id, 'reader').expect(404);
      await fixture.db.collection('stories').updateOne({ _id: storyId }, { $set: { visibility: 'PUBLIC' } });
      await fixture.app.get(ChapterReleaseService).processPendingReleases();
      expect((await stored())[0].status).toBe('PUBLISHED');
      await api('get', '/chapters/' + id, 'reader').expect(200);
    } finally { await fixture.db.collection('stories').updateOne({ _id: storyId }, { $set: { visibility: 'PUBLIC' } }); }
  });
  const schedule = (n: number, publishAt: string) => api('post', '/chapters').send({
    storyId: String(storyId), chapterNumber: n, title: 'Secret ' + n, content: 'Private text', action: 'SUBMIT', publishAt,
  });
  const tick = () => fixture.app.get(ChapterReleaseService).processPendingReleases();
  const due = async (id: string) => fixture.db.collection('chapters').updateOne(
    { _id: new Types.ObjectId(id) }, { $set: { publishAt: new Date(0) } },
  );
  it('keeps an approved future chapter private on all reader entry points and releases the due prefix once', async () => {
    const first = (await schedule(1, later).expect(201)).body.data._id;
    await approve(first).expect(200);
    const second = (await schedule(2, earlier).expect(201)).body.data._id;
    await approve(second).expect(200);
    const approvals = await stored();
    await due(second);
    await tick();
    expect((await stored()).map(row => row.status)).toEqual(['SCHEDULED', 'SCHEDULED']);
    for (const path of ['/chapters/' + first, '/chapters/' + first + '/unlock-status', '/chapters/story/chapter-writing-qa/chapter/2']) {
      await api('get', path, 'reader').expect(403);
      await request(fixture.app.getHttpServer()).get('/api' + path).expect(403);
    }
    await api('post', '/chapters/' + first + '/unlock', 'reader').send({}).expect(404);
    await api('patch', '/admin/chapters/' + first + '/unhide', 'admin').send({}).expect(409);
    for (const path of ['/chapters?storyId=' + storyId, '/chapters/story/chapter-writing-qa']) {
      const list = await api('get', path, 'reader').expect(200);
      expect(list.body.data.items).toEqual([]);
    }
    await due(first);
    await tick();
    const rows = await stored();
    expect(rows.map(row => row.status)).toEqual(['PUBLISHED', 'PUBLISHED']);
    expect(rows.map(row => row.revisions.length)).toEqual([1, 1]);
    rows.forEach((row, index) => {
      expect(approvals[index].scheduledReviewedAt).toBeInstanceOf(Date);
      expect(row.revisions[0]).toMatchObject({
        reviewerId: ids.admin, reviewedAt: approvals[index].scheduledReviewedAt,
      });
      expect(row).not.toHaveProperty('scheduledReviewerId');
      expect(row).not.toHaveProperty('scheduledReviewedAt');
    });
    await tick();
    expect((await stored())[0].releasedAt).toEqual(rows[0].releasedAt);
    await api('get', '/chapters/story/chapter-writing-qa/chapter/2', 'reader').expect(200);
  });
  it('keeps scheduled edits private and preserves current pricing and release time', async () => {
    const id = (await create(1, 'Original', 'SUBMIT').expect(201)).body.data._id;
    await approve(id).expect(200);
    const path = '/chapters/' + id;
    const original = (await stored())[0];
    await api('patch', path).send({ content: 'Replacement', publishAt: later, action: 'SUBMIT' }).expect(200);
    await approve(id).expect(200);
    const detail = await api('get', path, 'reader').expect(200);
    expect(detail.body.data.content).toBe('Original');
    expect(detail.body.data).not.toHaveProperty('publishAt');
    expect(JSON.stringify(detail.body)).not.toContain('Replacement');
    await api('patch', path).send({ content: 'Bypass' }).expect(409);
    await api('patch', path).send({ isFree: false, coinPrice: 25 }).expect(200);
    await due(id);
    await tick();
    expect((await stored())[0]).toMatchObject({ content: 'Replacement', coinPrice: 25, releasedAt: original.releasedAt, publishAt: null });
  });
  it('validates schedules and protects against stale writes, cancellation and unauthorized edits', async () => {
    await schedule(1, '2020-01-01T00:00:00Z').expect(400);
    await schedule(1, '2099-01-01T00:00:00').expect(400);
    const id = (await schedule(1, later).expect(201)).body.data._id;
    await approve(id).expect(200);
    const path = '/chapters/' + id;
    const change = { scheduleAction: 'RESCHEDULE', publishAt: earlier, expectedUpdatedAt: (await stored())[0].updatedAt };
    await api('patch', path, 'other').send(change).expect(403);
    await api('patch', path).send(change).expect(200);
    await api('patch', path).send(change).expect(409);
    await api('patch', path).send({ scheduleAction: 'CANCEL_TO_DRAFT', expectedUpdatedAt: (await stored())[0].updatedAt }).expect(200);
    await tick();
    const draft = (await stored())[0];
    expect(draft).toMatchObject({ status: 'DRAFT', publishAt: null });
    expect(draft).not.toHaveProperty('scheduledReviewerId');
    expect(draft).not.toHaveProperty('scheduledReviewedAt');
  });

  it('keeps drafts and pending chapters private, and releases a waiting successor without a date', async () => {
    const first = (await create(1).expect(201)).body.data._id;
    const path = '/chapters/' + first;
    await api('patch', path).send({ publishAt: later }).expect(200);
    const list = await api('get', '/chapters?storyId=' + storyId).expect(200);
    expect(list.body.data.items[0].publishAt).toBe(later);
    await due(first);
    await tick();
    await api('post', '/chapters/bulk-submit').send({ chapterIds: [first] }).expect(400);
    await api('patch', path).send({ action: 'SUBMIT', publishAt: later }).expect(200);
    await due(first);
    await tick();
    await api('get', path, 'reader').expect(403);
    await api('patch', path).send({ publishAt: later }).expect(200);
    await approve(first).expect(200);
    const second = (await create(2, 'Two', 'SUBMIT').expect(201)).body.data._id;
    await approve(second).expect(200);
    expect((await stored())[1]).toMatchObject({ status: 'SCHEDULED', publishAt: null });
    await api('patch', path).send({ scheduleAction: 'PUBLISH_NOW', expectedUpdatedAt: (await stored())[0].updatedAt }).expect(200);
    expect((await stored()).map(row => row.status)).toEqual(['PUBLISHED', 'PUBLISHED']);
  });
  it('holds due dates while moderated, then recovers once across two competing releases', async () => {
    const id = (await schedule(1, later).expect(201)).body.data._id;
    await approve(id).expect(200);
    await due(id);
    const stories = fixture.db.collection('stories');
    await stories.updateOne({ _id: storyId }, { $set: { hiddenByModerator: true } });
    try {
      await tick();
      expect((await stored())[0].status).toBe('SCHEDULED');
    } finally {
      await stories.updateOne({ _id: storyId }, { $unset: { hiddenByModerator: '' } });
    }
    const release = fixture.app.get(ChapterReleaseService);
    await Promise.all([release.releaseAndNotifyStoryChapters(storyId), release.releaseAndNotifyStoryChapters(storyId)]);
    const row = (await stored())[0];
    expect(row.status).toBe('PUBLISHED');
    expect(row.revisions).toHaveLength(1);
    expect((await stories.findOne({ _id: storyId }))?.stats.chapterCount).toBe(1);
  });
  it('keeps a scheduled edit out of reader URLs and cancels it to a fresh draft', async () => {
    const id = (await create(1, 'Visible', 'SUBMIT').expect(201)).body.data._id;
    await approve(id).expect(200);
    const path = '/chapters/' + id;
    await api('patch', path).send({ content: 'Later', publishAt: later, action: 'SUBMIT' }).expect(200);
    await approve(id).expect(200);
    const slug = await api('get', '/chapters/story/chapter-writing-qa/chapter/1', 'reader').expect(200);
    expect(slug.body.data.content).toBe('Visible');
    expect(JSON.stringify(slug.body)).not.toContain('Later');
    await api('get', path + '/history', 'other').expect(403);
    const detail = await api('get', path).expect(200);
    expect(detail.body.data.pendingRevision.status).toBe('SCHEDULED');
    await api('patch', path).send({ scheduleAction: 'CANCEL_TO_DRAFT', expectedUpdatedAt: detail.body.data.updatedAt }).expect(200);
    await tick();
    const row = (await stored())[0];
    expect(row).toMatchObject({ status: 'PUBLISHED', publishAt: null, content: 'Visible' });
    expect(row.revisions.at(-1).status).toBe('DRAFT');
  });

  it('excludes scheduled chapters from navigation, paid unlocks, and public filters until due', async () => {
    const first = (await create(1, 'Visible', 'SUBMIT').expect(201)).body.data._id;
    await approve(first).expect(200);
    const id = (await schedule(2, later).expect(201)).body.data._id;
    await api('patch', '/chapters/' + id).send({ isFree: false, coinPrice: 15 }).expect(200);
    await approve(id).expect(200);
    const list = await api('get', '/chapters?storyId=' + storyId + '&status=SCHEDULED', 'reader').expect(200);
    expect(list.body.data.items.map((row: { _id: string }) => row._id)).toEqual([first]);
    const nav = await api('get', '/chapters/story/chapter-writing-qa/chapter/1', 'reader').expect(200);
    expect(nav.body.data.nextChapter).toBeNull();
    expect(nav.body.data.chaptersList).toHaveLength(1);
    expect(JSON.stringify(nav.body)).not.toContain('Secret 2');
    await api('post', '/chapters/' + id + '/unlock', 'reader').send({}).expect(404);
    await api('get', '/chapters/story/chapter-writing-qa/chapter/2').expect(403);
    await api('get', '/chapters/' + id).expect(200);
    await due(id);
    await tick();
    const paid = await api('get', '/chapters/story/chapter-writing-qa/chapter/2', 'reader').expect(200);
    expect(paid.body.data).toMatchObject({ isUnlocked: false, coinPrice: 15, content: '' });
  });

  it('AU-08: rejects an excessive price on create without saving a draft', async () => {
    const draft = { storyId: String(storyId), chapterNumber: 1, title: 'Price QA', content: '<p>Test</p>', action: 'DRAFT', isFree: false };
    await api('post', '/chapters').send({ ...draft, coinPrice: 10001 }).expect(400);
    expect(await stored()).toHaveLength(0);
    await api('post', '/chapters').send({ ...draft, coinPrice: 10000 }).expect(201);
    expect((await stored())[0].coinPrice).toBe(10000);
  });

  it('AU-08: preserves the saved price when an edit exceeds the limit', async () => {
    const first = await create(1).expect(201);
    const path = '/chapters/' + first.body.data._id;
    await api('patch', path).send({ isFree: false, coinPrice: 10000 }).expect(200);
    await api('patch', path).send({ coinPrice: 10001 }).expect(400);
    expect((await stored())[0].coinPrice).toBe(10000);
    await api('patch', path).send({ isFree: true, coinPrice: 0 }).expect(200);
    expect((await stored())[0]).toMatchObject({ isFree: true, coinPrice: 0 });
  });

  it.each(['DRAFT', 'SUBMIT'])('accepts exactly 3000 and rejects 3001 for %s without persisting invalid text', async action => {
    await create(1, '<p>' + Array(3001).fill('chữ').join(' ') + '</p>', action).expect(400);
    expect(await stored()).toHaveLength(0);
    const res = await create(1, '<p>' + Array(3000).fill('chữ').join(' ') + '</p>', action).expect(201);
    expect(res.body.data.wordCount).toBe(3000);
    expect(res.body.data).not.toHaveProperty('scheduledAt');
  });
  it.each(['', '   ', '<p></p><p><br></p>', '<p>&nbsp;&#32;\u200b</p>'])('rejects visually empty content %j', async content => {
    await create(1, content).expect(400); expect(await stored()).toHaveLength(0);
  });
  it('validates edits, keeps draft saves as draft, and rejects retired scheduling input', async () => {
    const first = await create(1).expect(201); const id = first.body.data._id;
    await api('patch', '/chapters/' + id).send({ content: '<p>Viết dở tiếp</p>', action: 'DRAFT' }).expect(200);
    expect((await stored())[0].status).toBe('DRAFT');
    await api('patch', '/chapters/' + id).send({ content: Array(3001).fill('chữ').join(' '), action: 'DRAFT' }).expect(400);
    await api('patch', '/chapters/' + id).send({ content: '<p> </p>', action: 'SUBMIT' }).expect(400);
    await api('patch', '/chapters/' + id).send({ scheduledAt: '2099-01-01T00:00:00Z' }).expect(400);
    expect((await stored())[0].content).toBe('<p>Viết dở tiếp</p>');
  });
  it('enforces sequence for create-and-submit, quick submit, bulk submit and moderation', async () => {
    const one = await create(1).expect(201);
    await create(2, 'Chương hai', 'SUBMIT').expect(400);
    const two = await create(2).expect(201);
    await api('patch', '/chapters/' + two.body.data._id).send({ action: 'SUBMIT' }).expect(400);
    await api('post', '/chapters/bulk-submit').send({ chapterIds: [two.body.data._id] }).expect(400);
    await api('post', '/chapters/bulk-submit').send({ chapterIds: [two.body.data._id, one.body.data._id] }).expect(200);
    await approve(two.body.data._id).expect(400);
    await approve(one.body.data._id).expect(200); await approve(two.body.data._id).expect(200);
    expect((await stored()).map(row => row.status)).toEqual(['PUBLISHED', 'PUBLISHED']);
  });
  it('submits five, withdraws the middle, retains successors and resumes after resubmission', async () => {
    const chapterIds: string[] = [];
    for (let n = 1; n <= 5; n++) chapterIds.push((await create(n).expect(201)).body.data._id);
    await api('post', '/chapters/bulk-submit').send({ chapterIds }).expect(200);
    await api('patch', '/chapters/' + chapterIds[2]).send({ action: 'WITHDRAW' }).expect(200);
    expect((await stored()).map(c => c.status)).toEqual(['PENDING_REVIEW','PENDING_REVIEW','DRAFT','PENDING_REVIEW','PENDING_REVIEW']);
    const list = await api('get', '/chapters?storyId=' + storyId).expect(200);
    expect(list.body.data.items[3].waitingForChapter).toBe(1);
    await approve(chapterIds[0]).expect(200); await approve(chapterIds[1]).expect(200);
    await approve(chapterIds[3]).expect(400);
    const blocked = await api('get', '/chapters?storyId=' + storyId).expect(200);
    expect(blocked.body.data.items[3].waitingForChapter).toBe(3);
    await api('patch', '/chapters/' + chapterIds[2]).send({ action: 'SUBMIT' }).expect(200);
    for (const id of chapterIds.slice(2)) await approve(id).expect(200);
    expect((await stored()).every(c => c.status === 'PUBLISHED')).toBe(true);
  });
  it('validates the complete bulk batch before changing any chapter', async () => {
    const one = await create(1).expect(201); const two = await create(2).expect(201);
    await fixture.db.collection('chapters').updateOne({ _id: new Types.ObjectId(two.body.data._id) }, { $set: { content: Array(3001).fill('chữ').join(' ') } });
    const res = await api('post', '/chapters/bulk-submit').send({ chapterIds: [one.body.data._id, two.body.data._id] }).expect(400);
    expect(JSON.stringify(res.body)).toContain('Chương 2');
    expect((await stored()).map(c => c.status)).toEqual(['DRAFT','DRAFT']);
    await api('post', '/chapters/bulk-submit').send({ chapterIds: [one.body.data._id, String(new Types.ObjectId())] }).expect(400);
    await api('post', '/chapters/bulk-submit').send({ chapterIds: [one.body.data._id, one.body.data._id] }).expect(400);
  });
  it('withdraws a selected batch, rejects stale withdrawal and protects ownership', async () => {
    const one = await create(1, 'Một', 'SUBMIT').expect(201); const two = await create(2, 'Hai', 'SUBMIT').expect(201);
    const chapterIds = [one.body.data._id, two.body.data._id];
    await api('patch', '/chapters/' + chapterIds[0]).send({ content: 'Đang chờ duyệt', action: 'DRAFT' }).expect(409);
    expect((await stored())[0].content).toBe('Một');
    await api('post', '/chapters/bulk-withdraw', 'other').send({ chapterIds }).expect(403);
    await api('post', '/chapters/bulk-withdraw').send({ chapterIds }).expect(200);
    expect((await stored()).every(c => c.status === 'DRAFT')).toBe(true);
    await api('post', '/chapters/bulk-withdraw').send({ chapterIds }).expect(409);
    await api('patch', '/chapters/' + chapterIds[0], 'other').send({ action: 'SUBMIT' }).expect(403);
    await api('post', '/chapters/bulk-submit', 'reader').send({ chapterIds }).expect(403);
  });
  it('rejects the middle and allows the chain to continue after correction', async () => {
    const chapterIds: string[] = [];
    for (let n=1;n<=3;n++) chapterIds.push((await create(n, 'Nội dung', 'SUBMIT').expect(201)).body.data._id);
    await approve(chapterIds[0]).expect(200);
    await api('patch', '/admin/chapters/' + chapterIds[1] + '/reject', 'admin').send({ reason: 'Cần chỉnh sửa' }).expect(200);
    await approve(chapterIds[2]).expect(400);
    await api('patch', '/chapters/' + chapterIds[1]).send({ content: 'Đã chỉnh sửa', action: 'SUBMIT' }).expect(200);
    await approve(chapterIds[1]).expect(200); await approve(chapterIds[2]).expect(200);
    expect((await stored()).map(row => row.status)).toEqual(['PUBLISHED', 'PUBLISHED', 'PUBLISHED']);
  });
  it('published edits preserve the public original until approved; withdrawing edits does not block successors', async () => {
    const one = await create(1, 'Bản chính', 'SUBMIT').expect(201); await approve(one.body.data._id).expect(200);
    await api('patch', '/chapters/' + one.body.data._id).send({ content: 'Bản sửa', action: 'DRAFT' }).expect(200);
    expect((await stored())[0].content).toBe('Bản chính');
    await api('post', '/chapters/bulk-submit').send({ chapterIds: [one.body.data._id] }).expect(200);
    await api('post', '/chapters/bulk-withdraw').send({ chapterIds: [one.body.data._id] }).expect(200);
    expect((await stored())[0].status).toBe('PUBLISHED');
    const two = await create(2, 'Hai', 'SUBMIT').expect(201); await approve(two.body.data._id).expect(200);
    await api('post', '/chapters/bulk-submit').send({ chapterIds: [one.body.data._id] }).expect(200);
    await approve(one.body.data._id).expect(200); expect((await stored())[0].content).toBe('Bản sửa');
  });
  it('ignores legacy future dates, blocks successors of a hidden chapter, restores them on unhide', async () => {
    const chapterIds: string[] = [];
    for (let n=1;n<=3;n++) { const c=await create(n, 'Nội dung', 'SUBMIT').expect(201); chapterIds.push(c.body.data._id); await approve(c.body.data._id).expect(200); }
    await fixture.db.collection('chapters').updateMany({ storyId }, { $set: { scheduledAt: new Date('2099-01-01') } });
    const publicList=await api('get', '/chapters/story/chapter-writing-qa', 'reader').expect(200);
    expect(publicList.body.data.items).toHaveLength(3);
    await api('patch', '/admin/chapters/' + chapterIds[1] + '/hide', 'admin').send({ reason: 'Rà soát' }).expect(200);
    const blocked=await api('get', '/chapters/story/chapter-writing-qa', 'reader').expect(200);
    expect(blocked.body.data.items).toHaveLength(1);
    await api('get', '/chapters/' + chapterIds[2], 'reader').expect(404);
    await api('patch', '/admin/chapters/' + chapterIds[1] + '/unhide', 'admin').send({}).expect(200);
    expect((await api('get','/chapters/story/chapter-writing-qa','reader').expect(200)).body.data.items).toHaveLength(3);
  });
  it('rolls back the whole submission batch if a later write fails', async () => {
    const one=await create(1).expect(201),two=await create(2).expect(201);
    await fixture.db.db!.command({collMod:'chapters',validator:{$or:[{chapterNumber:{$ne:2}},{status:{$ne:'PENDING_REVIEW'}}]},validationLevel:'strict'});
    try {
      await api('post','/chapters/bulk-submit').send({chapterIds:[one.body.data._id,two.body.data._id]}).expect(500);
      expect((await stored()).map(c=>c.status)).toEqual(['DRAFT','DRAFT']);
    } finally { await fixture.db.db!.command({collMod:'chapters',validator:{}}); }
  });
  it('restoring historical content still enforces the 3000-word draft limit', async () => {
    const first=await create(1,'Bản chính','SUBMIT').expect(201);await approve(first.body.data._id).expect(200);
    const revisionId=new Types.ObjectId();
    await fixture.db.collection<{ _id: Types.ObjectId; revisions: Record<string, unknown>[] }>('chapters').updateOne({_id:new Types.ObjectId(first.body.data._id)},{$push:{revisions:{_id:revisionId,status:'APPROVED',snapshot:{title:'Bản cũ',content:Array(3001).fill('chữ').join(' '),isFree:true,coinPrice:0},createdAt:new Date(),updatedAt:new Date()}}});
    await api('patch','/chapters/'+first.body.data._id+'/revisions/'+revisionId+'/restore').send({}).expect(400);
    expect((await stored())[0].content).toBe('Bản chính');
  });
  it.each(['DRAFT', 'SUBMIT', 'WITHDRAW', 'DISCARD_UPDATE', 'PRICING'])('returns 409 and preserves published content for a concurrent %s edit', async action => {
    const first = await create(1, 'Bản chính', 'SUBMIT').expect(201);
    const id = first.body.data._id;
    await approve(id).expect(200);
    if (action !== 'DRAFT') {
      await api('patch', '/chapters/' + id).send({ content: 'Bản sửa đang chờ', action: 'SUBMIT' }).expect(200);
    }
    const before = (await stored())[0];
    const model = fixture.db.model('Chapter');
    const save = model.prototype.save;
    let changed = false;
    const spy = vi.spyOn(model.prototype, 'save').mockImplementation(async function (this: any, ...args: any[]) {
      if (!changed && this.$where?.updatedAt) {
        changed = true;
        await model.collection.updateOne({ _id: this._id }, { $set: { updatedAt: new Date(this.$where.updatedAt.getTime() + 1000) } });
      }
      return save.apply(this, args);
    });
    try {
      const payload = action === 'PRICING' ? { isFree: false, coinPrice: 10 }
        : ['DRAFT', 'SUBMIT'].includes(action) ? { action, content: 'Bản sửa mới' } : { action };
      const result = await api('patch', '/chapters/' + id).send(payload).expect(409);
      expect(result.body.message).toContain('Vui lòng tải lại trang');
      const after = (await stored())[0];
      expect(after.content).toBe(before.content);
      expect(after.revisions).toEqual(before.revisions);
    } finally { spy.mockRestore(); }
  });
  it('cleanup removes legacy fields and indexes, preserves chapter data, and is idempotent', async () => {
    const first=await create(1).expect(201);
    const collection=fixture.db.collection('chapters');
    await collection.updateOne({_id:new Types.ObjectId(first.body.data._id)},{$set:{scheduledAt:new Date('2099-01-01')}});
    await collection.createIndex({scheduledAt:1});await collection.createIndex({status:1,notifyFollowersPending:1,scheduledAt:1});
    const cwd=resolve('../.quality/chapter-work/backend/migration-test');await mkdir(cwd,{recursive:true});
    const script=resolve('scripts/remove-chapter-schedules.ts');
    const env={...process.env,MONGODB_URI:process.env.MONGODB_URI,CHAPTER_CLEANUP_EXPECTED_DB:fixture.db.name};
    const run=promisify(execFile);
    await run(process.execPath,['--experimental-strip-types',script],{cwd,env});
    expect(await collection.countDocuments({scheduledAt:{$exists:true}})).toBe(1);
    await run(process.execPath,['--experimental-strip-types',script,'--apply'],{cwd,env});
    expect(await collection.countDocuments({scheduledAt:{$exists:true}})).toBe(0);
    expect((await collection.indexes()).some(index=>Object.hasOwn(index.key,'scheduledAt'))).toBe(false);
    const after=(await stored())[0];expect(after.title).toBe('Chương 1');expect(after.content).toBe('<p>Nội dung truyện</p>');
    await run(process.execPath,['--experimental-strip-types',script,'--apply'],{cwd,env});
    expect(await collection.countDocuments({storyId})).toBe(1);
  });

});
