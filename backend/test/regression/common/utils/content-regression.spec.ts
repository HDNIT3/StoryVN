import { describe, expect, it, vi } from 'vitest';
import { Types } from 'mongoose';
import { generateUniqueSlug, isSlugAvailable, toSlug } from '../../../../src/common/utils/slug.util.js';
import { getActiveRevision, getLatestRevisionWithStatus, hasRevisionWithStatus, trimRevisions, toRevisionView } from '../../../../src/common/utils/revision.util.js';
import { RevisionStatus as S } from '../../../../src/common/enums/revision-status.enum.js';

describe('content identifiers and revision history', () => {
  it('normalizes Vietnamese slugs and preserves configurable collision suffixes and exclusions', async () => {
    expect(toSlug('  Đường đến Ánh Sáng!!  ')).toBe('duong-den-anh-sang');
    expect(toSlug('')).toBe('');
    const findOne = vi.fn()
      .mockReturnValueOnce({ select: () => ({ lean: async () => ({ _id: new Types.ObjectId() }) }) })
      .mockReturnValue({ select: () => ({ lean: async () => null }) });
    const excludeId = new Types.ObjectId();
    expect(await generateUniqueSlug({ findOne } as never, 'Đường', { excludeId: String(excludeId), separator: '_' })).toBe('duong_1');
    expect(findOne).toHaveBeenLastCalledWith({ slug: 'duong_1', _id: { $ne: excludeId } });
    expect(await generateUniqueSlug({ findOne } as never, '!!!', { fallback: 'truyen' })).toBe('truyen');
    expect(await isSlugAvailable({ findOne } as never, 'duong', { excludeId, slugField: 'authorSlug' })).toBe(true);
    expect(findOne).toHaveBeenLastCalledWith({ authorSlug: 'duong', _id: { $ne: excludeId } });
    findOne.mockReturnValue({ select: () => ({ lean: async () => ({}) }) });
    expect(await isSlugAvailable({ findOne } as never, 'duong')).toBe(false);
  });

  it('finds the newest matching revision without changing the stored order', () => {
    const revisions = [{ status: S.APPROVED }, { status: S.REJECTED }, { status: S.DRAFT }];
    expect(getActiveRevision(revisions)).toBe(revisions[2]);
    expect(getLatestRevisionWithStatus(revisions, [S.REJECTED])).toBe(revisions[1]);
    expect(getLatestRevisionWithStatus(revisions, [S.PENDING_REVIEW])).toBeNull();
    expect(getLatestRevisionWithStatus(null, [S.APPROVED])).toBeNull();
    expect(getActiveRevision(undefined)).toBeNull();
    expect(hasRevisionWithStatus(null, S.APPROVED)).toBe(false);
    expect(hasRevisionWithStatus(revisions, S.APPROVED)).toBe(true);
    expect(revisions.map(r => r.status)).toEqual([S.APPROVED, S.REJECTED, S.DRAFT]);
  });

  it('trims oldest entries while preserving the newest approved version, including limit one', () => {
    const old = { status: S.APPROVED, snapshot: { title: 'old' } };
    const official = { status: S.APPROVED, snapshot: { title: 'official' } };
    const draft = { status: S.DRAFT, snapshot: { title: 'draft' } };
    const revisions = [old, official, draft];
    trimRevisions(revisions, 2);
    expect(revisions).toEqual([official, draft]);
    trimRevisions(revisions, 1);
    expect(revisions).toEqual([official]);
    trimRevisions(revisions, 1);
    expect(revisions).toEqual([official]);
    const unapproved = [{ status: S.REJECTED }, { status: S.DRAFT }];
    trimRevisions(unapproved, 1);
    expect(unapproved).toEqual([{ status: S.DRAFT }]);
  });

  it('returns flat public revision fields for lean objects and Mongoose snapshots', () => {
    expect(toRevisionView(null)).toBeNull();
    expect(toRevisionView({ status: S.DRAFT })).toMatchObject({ status: S.DRAFT, rejectReason: null });
    const snapshot = { title: 'QA', toObject: () => ({ title: 'QA' }) };
    expect(toRevisionView({ status: S.REJECTED, snapshot, rejectReason: 'QA reason' }, { title: 'override' })).toMatchObject({ title: 'override', status: S.REJECTED, rejectReason: 'QA reason' });
    expect(toRevisionView({ status: S.DRAFT, snapshot: { title: 'lean' } })).toMatchObject({ title: 'lean' });
  });
});
