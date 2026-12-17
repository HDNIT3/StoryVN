import { Types } from 'mongoose';
import { describe, expect, it, vi } from 'vitest';
import { prepareSchedule } from '../chapter-schedule.js';
import { ChapterStatus, type ChapterDocument } from '../schemas/chapter.schema.js';
import { publishDueChapters } from './scheduled-publication.js';

const now = new Date('2026-10-10T10:00:00Z');
const storyId = new Types.ObjectId();

// Each query gets its own result so the second check can simulate a reschedule.
async function publish(chapter: Record<string, unknown>, stillDue = true) {
  const session = {};
  const query = (rows: unknown[]) => ({
    select() { return this; },
    sort() { return this; },
    session() { return Object.assign(Promise.resolve(rows), { lean: async () => rows }); },
  });
  const chapters = {
    exists: vi.fn().mockResolvedValue(true),
    db: { transaction: async (fn: (s: object) => Promise<void>) => fn(session) },
    find: vi.fn().mockReturnValueOnce(query(stillDue ? [chapter] : []))
      .mockReturnValueOnce(query([chapter])),
  };
  const stories = {
    findOne: () => ({ session: async () => ({ _id: storyId }) }),
    updateOne: vi.fn(),
  };
  await publishDueChapters(
    chapters as unknown as Parameters<typeof publishDueChapters>[0],
    stories as unknown as Parameters<typeof publishDueChapters>[1], storyId, now,
  );
  return { chapters, stories };
}

describe('Chapter publication schedule', () => {
  it('publishes the first release and clears the scheduled date', async () => {
    const chapter = { chapterNumber: 1, status: 'SCHEDULED', publishAt: now,
      title: 'First', content: 'Hello world', revisions: [], save: vi.fn() };
    await publish(chapter);
    expect(chapter).toMatchObject({ status: 'PUBLISHED', releasedAt: now,
      publishAt: null, notifyFollowersPending: true, revisions: [{ status: 'APPROVED' }] });
    expect(chapter.save).toHaveBeenCalledOnce();
  });

  it('applies an approved update without changing the original release or review', async () => {
    const releasedAt = new Date('2026-01-01');
    const reviewerId = new Types.ObjectId();
    const chapter = { chapterNumber: 1, status: 'PUBLISHED', publishAt: now, releasedAt,
      revisions: [{ status: 'SCHEDULED', reviewerId, snapshot: { title: 'New', content: 'Updated' } }],
      save: vi.fn() };
    await publish(chapter);
    expect(chapter).toMatchObject({ title: 'New', content: 'Updated', publishAt: null,
      releasedAt, revisions: [{ status: 'APPROVED', reviewerId }] });
  });

  it('does not publish when the author has moved the schedule into the future', async () => {
    const chapter = { chapterNumber: 1, updatedAt: now, status: ChapterStatus.SCHEDULED,
      publishAt: now, revisions: [], save: vi.fn() };
    const later = new Date(Date.now() + 86400000);
    prepareSchedule(chapter as unknown as ChapterDocument, {
      expectedUpdatedAt: now.toISOString(), scheduleAction: 'RESCHEDULE', publishAt: later.toISOString(),
    });
    expect(chapter.publishAt).toEqual(later);
    const { chapters, stories } = await publish(chapter, false);
    expect(chapters.find.mock.calls[0][0].$or).toContainEqual({
      status: 'SCHEDULED', publishAt: { $lte: now },
    });
    expect(chapter.save).not.toHaveBeenCalled();
    expect(stories.updateOne).not.toHaveBeenCalled();
    prepareSchedule(chapter as unknown as ChapterDocument, {
      expectedUpdatedAt: now.toISOString(), scheduleAction: 'CANCEL_TO_DRAFT',
    });
    expect(chapter).toMatchObject({ status: 'DRAFT', publishAt: null });
  });
});
