import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { Types } from 'mongoose';
import { AuthorRequestsService } from '../../../../../src/modules/users/services/author-requests.service.js';
import { ReviewAction } from '../../../../../src/modules/users/dto/review-author-request.dto.js';
import { UserRole } from '../../../../../src/modules/users/schemas/user.schema.js';
import { ErrorCode } from '../../../../../src/common/enums/error-code.enum.js';

const requestId = '000000000000000000000001', reviewerId = '000000000000000000000002';
function setup() {
  const events: string[] = [];
  const sessions: object[] = [];
  const seenSessions: object[] = [];
  const inSession = (value: unknown) => ({ session: vi.fn(async (session: object) => { seenSessions.push(session); return value; }) });
  const user = { _id: new Types.ObjectId('000000000000000000000003'), email: 'qa@example.test', displayName: 'QA applicant', role: UserRole.USER };
  const request = { _id: new Types.ObjectId(requestId), userId: user._id, penName: 'QA author', biography: 'Bio', website: 'https://qa.invalid', socialLinks: { facebook: 'qa' }, bankName: 'QA bank', bankAccountNumber: '00123', bankAccountName: 'QA OWNER' };
  const transaction = vi.fn(async (callback: (session: object) => Promise<unknown>) => {
    const session = { attempt: sessions.length + 1 };
    sessions.push(session);
    events.push('begin');
    const result = await callback(session);
    events.push('commit');
    return result;
  });
  const requests = { db: { transaction }, findOneAndUpdate: vi.fn(async (_filter: unknown, _update: unknown, options: { session: object }) => { seenSessions.push(options.session); events.push('claim'); return request; }), exists: vi.fn().mockImplementation(() => inSession(null)) };
  const profiles = { findOne: vi.fn().mockImplementation(() => inSession(null)), exists: vi.fn().mockImplementation(() => inSession(null)), updateOne: vi.fn(async (_filter: unknown, _update: unknown, options: { session: object }) => { seenSessions.push(options.session); events.push('profile'); return { modifiedCount: 1 }; }) };
  const users = { findById: vi.fn().mockImplementation(() => inSession(user)), updateOne: vi.fn(async (_filter: unknown, _update: unknown, options: { session: object }) => { seenSessions.push(options.session); events.push('promote'); return { matchedCount: 1 }; }) };
  const mail = { sendAuthorRequestApproved: vi.fn(async () => { events.push('mail-approved'); }), sendAuthorRequestRejected: vi.fn(async () => { events.push('mail-rejected'); }) };
  const notifications = { notifyAuthorRequestResult: vi.fn(async () => { events.push('notification'); }) };
  type Deps = ConstructorParameters<typeof AuthorRequestsService>;
  const service = new AuthorRequestsService(requests as unknown as Deps[0], profiles as unknown as Deps[1], users as unknown as Deps[2], mail as unknown as Deps[3], notifications as unknown as Deps[4]);
  return { service, requests, profiles, users, mail, notifications, request, user, events, sessions, seenSessions, inSession };
}
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-10T10:00:00Z')); vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('author review transaction contract before extraction', () => {
  it('approves using one session and emits mail/notification only after commit', async () => {
    const f = setup();
    const result = await f.service.reviewRequest(requestId, reviewerId, { status: ReviewAction.APPROVED, adminNote: ' QA note ' });
    expect(result).toEqual({ message: 'Chấp thuận yêu cầu và đã nâng cấp quyền AUTHOR thành công', request: f.request });
    expect(f.events).toEqual(['begin', 'claim', 'profile', 'promote', 'commit', 'mail-approved', 'notification']);
    expect(f.seenSessions.every(session => session === f.sessions[0])).toBe(true);
    expect(f.requests.findOneAndUpdate).toHaveBeenCalledWith({ _id: new Types.ObjectId(requestId), status: 'PENDING' }, { $set: { status: 'APPROVED', processedBy: new Types.ObjectId(reviewerId), processedAt: new Date(), adminNote: 'QA note' } }, { returnDocument: 'after', session: f.sessions[0] });
    expect(f.profiles.updateOne).toHaveBeenCalledWith({ userId: f.user._id }, { $set: { slug: 'qa-author', penName: f.request.penName, biography: f.request.biography, website: f.request.website, socialLinks: f.request.socialLinks, bankName: f.request.bankName, bankAccountNumber: f.request.bankAccountNumber, bankAccountName: f.request.bankAccountName, status: 'ACTIVE' } }, { upsert: true, session: f.sessions[0] });
    expect(f.users.updateOne).toHaveBeenCalledWith({ _id: f.user._id, role: 'USER' }, { $set: { role: 'AUTHOR' }, $inc: { versionToken: 1 } }, { session: f.sessions[0] });
    expect(f.mail.sendAuthorRequestApproved).toHaveBeenCalledWith(f.user.email, f.user.displayName, f.request.penName);
    expect(f.notifications.notifyAuthorRequestResult).toHaveBeenCalledWith(String(f.user._id), true, f.request.penName, undefined);
  });

  it('rejects without creating profile or changing roles and retains rejection note', async () => {
    const f = setup();
    await expect(f.service.reviewRequest(requestId, reviewerId, { status: ReviewAction.REJECTED, adminNote: '  reason  ' })).resolves.toEqual({ message: 'Từ chối yêu cầu nâng cấp tác giả thành công', request: f.request });
    expect(f.events).toEqual(['begin', 'claim', 'commit', 'mail-rejected', 'notification']);
    expect(f.profiles.findOne).not.toHaveBeenCalled();
    expect(f.users.updateOne).not.toHaveBeenCalled();
    expect(f.mail.sendAuthorRequestRejected).toHaveBeenCalledWith(f.user.email, f.user.displayName, f.request.penName, 'reason');
    expect(f.notifications.notifyAuthorRequestResult).toHaveBeenCalledWith(String(f.user._id), false, f.request.penName, 'reason');
  });

  it('reuses existing profile slug and preserves candidate collision order for new slugs', async () => {
    for (const existing of [true, false]) {
      const f = setup();
      f.profiles.findOne.mockImplementationOnce(() => f.inSession(null)).mockImplementationOnce(() => f.inSession(existing ? { slug: 'permanent-slug' } : null));
      f.profiles.exists.mockImplementationOnce(() => f.inSession({ _id: 'occupied' })).mockImplementationOnce(() => f.inSession(null));
      await f.service.reviewRequest(requestId, reviewerId, { status: ReviewAction.APPROVED });
      expect(f.profiles.updateOne.mock.calls[0][1]).toMatchObject({ $set: { slug: existing ? 'permanent-slug' : 'qa-author-2' } });
      expect(f.profiles.exists.mock.calls.map(call => call[0])).toEqual(existing ? [] : [{ slug: 'qa-author' }, { slug: 'qa-author-2' }]);
    }
  });

  it('stops after exactly 10000 occupied slug candidates without promoting', async () => {
    const f = setup();
    f.profiles.exists.mockImplementation(() => f.inSession({ _id: 'occupied' }));
    await expect(f.service.reviewRequest(requestId, reviewerId, { status: ReviewAction.APPROVED })).rejects.toMatchObject({ status: 409, message: 'Chưa thể tạo đường dẫn tác giả. Vui lòng thử lại.' });
    expect(f.profiles.exists).toHaveBeenCalledTimes(10000);
    expect(f.profiles.exists).toHaveBeenLastCalledWith({ slug: 'qa-author-10000' });
    expect(f.users.updateOne).not.toHaveBeenCalled();
    expect(f.mail.sendAuthorRequestApproved).not.toHaveBeenCalled();
  });

  it.each(['slug', 'userId'])('restarts a fresh transaction on duplicate %s and notifies once', async key => {
    const f = setup();
    f.requests.findOneAndUpdate.mockRejectedValueOnce({ code: 11000, keyPattern: { [key]: 1 } });
    await f.service.reviewRequest(requestId, reviewerId, { status: ReviewAction.APPROVED });
    expect(f.sessions).toHaveLength(2);
    expect(f.sessions[0]).not.toBe(f.sessions[1]);
    expect(f.profiles.updateOne.mock.calls[0][2].session).toBe(f.sessions[1]);
    expect(f.mail.sendAuthorRequestApproved).toHaveBeenCalledTimes(1);
    expect(f.notifications.notifyAuthorRequestResult).toHaveBeenCalledTimes(1);
  });

  it('turns the fourth duplicate collision into the original conflict error', async () => {
    const f = setup();
    f.requests.findOneAndUpdate.mockRejectedValue({ code: 11000, keyPattern: { slug: 1 } });
    await expect(f.service.reviewRequest(requestId, reviewerId, { status: ReviewAction.APPROVED })).rejects.toMatchObject({ status: 409, message: 'Hồ sơ tác giả vừa thay đổi. Vui lòng tải lại và thử lại.' });
    expect(f.sessions).toHaveLength(4);
    expect(f.notifications.notifyAuthorRequestResult).not.toHaveBeenCalled();
  });

  it.each([{ code: 11000, keyPattern: { penName: 1 } }, { code: 11000 }, new Error('DB offline')])('propagates unrelated errors without retry or external effects: %j', async failure => {
    const f = setup();
    f.requests.findOneAndUpdate.mockRejectedValue(failure);
    await expect(f.service.reviewRequest(requestId, reviewerId, { status: ReviewAction.APPROVED })).rejects.toBe(failure);
    expect(f.sessions).toHaveLength(1);
    expect(f.notifications.notifyAuthorRequestResult).not.toHaveBeenCalled();
  });

  it.each([false, true])('retains missing/already-processed errors for an unclaimable request (exists=%s)', async exists => {
    const f = setup();
    f.requests.findOneAndUpdate.mockResolvedValue(null as never);
    f.requests.exists.mockImplementation(() => f.inSession(exists ? { _id: requestId } : null));
    await expect(f.service.reviewRequest(requestId, reviewerId, { status: ReviewAction.APPROVED })).rejects.toMatchObject({ status: exists ? 409 : 404, response: exists ? ErrorCode.AUTHOR_REQUEST_ALREADY_PROCESSED : ErrorCode.AUTHOR_REQUEST_NOT_FOUND });
    expect(f.users.findById).not.toHaveBeenCalled();
  });

  it.each([UserRole.AUTHOR, UserRole.MANAGER, UserRole.ADMIN])('refuses to approve after role changes to %s', async role => {
    const f = setup(); f.user.role = role;
    await expect(f.service.reviewRequest(requestId, reviewerId, { status: ReviewAction.APPROVED })).rejects.toMatchObject({ status: 409, message: 'Quyền tài khoản đã thay đổi. Vui lòng tải lại đơn đăng ký.' });
    expect(f.profiles.findOne).not.toHaveBeenCalled();
  });

  it('guards missing user, duplicate pen name and promotion race before notifications', async () => {
    for (const branch of ['missing-user', 'duplicate-name', 'promotion-race']) {
      const f = setup();
      if (branch === 'missing-user') f.users.findById.mockImplementation(() => f.inSession(null));
      if (branch === 'duplicate-name') f.profiles.findOne.mockImplementationOnce(() => f.inSession({ _id: 'duplicate' }));
      if (branch === 'promotion-race') f.users.updateOne.mockResolvedValue({ matchedCount: 0 });
      await expect(f.service.reviewRequest(requestId, reviewerId, { status: ReviewAction.APPROVED })).rejects.toMatchObject({ status: branch === 'missing-user' ? 404 : branch === 'duplicate-name' ? 400 : 409 });
      expect(f.events).not.toContain('commit');
      expect(f.notifications.notifyAuthorRequestResult).not.toHaveBeenCalled();
    }
  });

  it('keeps external delivery failures from failing an already committed review', async () => {
    const f = setup();
    f.mail.sendAuthorRequestApproved.mockRejectedValue(new Error('mail down'));
    f.notifications.notifyAuthorRequestResult.mockRejectedValue(new Error('notification down'));
    await expect(f.service.reviewRequest(requestId, reviewerId, { status: ReviewAction.APPROVED })).resolves.toHaveProperty('request', f.request);
    expect(f.events).toContain('commit');
  });

  it('emits effects once if the transaction driver reruns its callback', async () => {
    const f = setup();
    f.requests.db.transaction.mockImplementationOnce(async callback => {
      const session = { driverRetry: true };
      await callback(session);
      f.events.push('callback-retry');
      const result = await callback(session);
      f.events.push('commit');
      return result;
    });
    await f.service.reviewRequest(requestId, reviewerId, { status: ReviewAction.APPROVED });
    expect(f.requests.findOneAndUpdate).toHaveBeenCalledTimes(2);
    expect(f.profiles.updateOne).toHaveBeenCalledTimes(2);
    expect(f.mail.sendAuthorRequestApproved).toHaveBeenCalledTimes(1);
    expect(f.notifications.notifyAuthorRequestResult).toHaveBeenCalledTimes(1);
    expect(f.events.slice(-3)).toEqual(['commit', 'mail-approved', 'notification']);
  });

  it.each([['invalid', reviewerId], [requestId, 'invalid']])('rejects invalid IDs before opening a transaction: %s/%s', async (id, reviewer) => {
    const f = setup();
    await expect(f.service.reviewRequest(id, reviewer, { status: ReviewAction.APPROVED })).rejects.toMatchObject({ status: 400, response: ErrorCode.INVALID_OBJECT_ID });
    expect(f.requests.db.transaction).not.toHaveBeenCalled();
  });
});
