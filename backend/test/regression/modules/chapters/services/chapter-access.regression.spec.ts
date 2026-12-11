import 'reflect-metadata';
import { afterEach, expect, it, vi } from 'vitest';
import { Types } from 'mongoose';
import { ChaptersService } from '../../../../../src/modules/chapters/services/chapters.service.js';
import { ChapterStatus } from '../../../../../src/modules/chapters/schemas/chapter.schema.js';
import { StoryStatus, StoryVisibility } from '../../../../../src/modules/stories/schemas/story.schema.js';
import { ErrorCode } from '../../../../../src/common/enums/error-code.enum.js';

const author = new Types.ObjectId('650000000000000000000001');
const reader = new Types.ObjectId('650000000000000000000002');
const id = new Types.ObjectId('650000000000000000000003');
const storyId = new Types.ObjectId('650000000000000000000004');
const actors = ['guest', 'reader', 'owner', 'ADMIN', 'MANAGER'] as const;
type Actor = typeof actors[number];
const manager = (actor: Actor) => ['owner', 'ADMIN', 'MANAGER'].includes(actor);

function setup(actor: Actor, status = ChapterStatus.PUBLISHED, future = false, unlocked = false, gap = false) {
  vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-10T00:00:00Z'));
  const chapter = { _id: id, storyId, chapterNumber: 2, title: 'QA', content: '<p>Alpha beta</p>', wordCount: 999, status, isFree: false, coinPrice: 10, scheduledAt: future ? new Date('2026-12-11T00:00:00Z') : null, revisions: [], toObject: () => ({ _id: id, content: '<p>Alpha beta</p>', wordCount: 999 }) };
  const detailQuery = Object.assign(Promise.resolve(chapter), { select: vi.fn().mockReturnThis(), lean: vi.fn().mockResolvedValue(chapter) });
  const gapQuery = { sort: vi.fn().mockReturnThis(), lean: vi.fn().mockResolvedValue(gap ? { chapterNumber: 1 } : null) };
  const unlockQuery = { select: vi.fn().mockReturnThis(), lean: vi.fn().mockResolvedValue(unlocked ? { _id: id } : null) };
  const chapters = { findById: vi.fn().mockReturnValue(detailQuery), findOne: vi.fn().mockReturnValue(gapQuery) };
  const stories = { findById: vi.fn().mockResolvedValue({ _id: storyId, authorId: author, status: StoryStatus.PUBLISHED, visibility: StoryVisibility.PUBLIC }) };
  const unlocks = { findOne: vi.fn().mockReturnValue(unlockQuery) };
  type D = ConstructorParameters<typeof ChaptersService>;
  const service = new ChaptersService(chapters as unknown as D[0], stories as unknown as D[1], {} as D[2], {} as D[3], unlocks as unknown as D[4]);
  const userId = actor === 'guest' ? undefined : String(actor === 'owner' ? author : reader);
  return { service, chapters, stories, unlocks, userId, role: actor, chapter };
}

afterEach(() => vi.useRealTimers());

const cases = actors.flatMap(actor => [ChapterStatus.PUBLISHED, ChapterStatus.DRAFT].flatMap(status => [false, true].flatMap(future => [false, true].map(unlocked => ({ actor, status, future, unlocked })))));
it.each(cases)('ignores retired schedules while preserving access/content for $actor, $status, future=$future, purchased=$unlocked', async ({ actor, status, future, unlocked }) => {
  const f = setup(actor, status, future, unlocked);
  const result = f.service.getChapterDetail(String(id), f.userId, f.role);
  if (!manager(actor) && status === ChapterStatus.DRAFT) {
    await expect(result).rejects.toMatchObject({ status: 403, response: ErrorCode.CHAPTER_FORBIDDEN });

  } else {
    const canRead = manager(actor) || (actor !== 'guest' && unlocked);
    await expect(result).resolves.toMatchObject({ _id: id, wordCount: 2, content: canRead ? '<p>Alpha beta</p>' : '', isUnlocked: canRead });
  }
  if (manager(actor) || status === ChapterStatus.DRAFT) expect(f.chapters.findOne).not.toHaveBeenCalled();
});

it.each(actors)('keeps prior-unreleased chapter rules for %s', async actor => {
  const f = setup(actor, ChapterStatus.PUBLISHED, false, false, true);
  const result = f.service.getChapterDetail(String(id), f.userId, f.role);
  if (manager(actor)) await expect(result).resolves.toMatchObject({ isUnlocked: true });
  else await expect(result).rejects.toMatchObject({ status: 404, message: 'Chương này chưa thể xem vì Chương 1 trước đó chưa được phát hành.' });
});

it('preserves malformed ID, missing chapter/story and storage-error responses', async () => {
  const f = setup('reader');
  await expect(f.service.getChapterDetail('invalid')).rejects.toMatchObject({ status: 400, response: ErrorCode.INVALID_OBJECT_ID });
  expect(f.chapters.findById).not.toHaveBeenCalled();
  f.chapters.findById.mockResolvedValueOnce(null);
  await expect(f.service.getChapterDetail(String(id))).rejects.toMatchObject({ status: 404, response: ErrorCode.CHAPTER_NOT_FOUND });
  f.stories.findById.mockResolvedValueOnce(null);
  await expect(f.service.getChapterDetail(String(id))).rejects.toMatchObject({ status: 404, response: ErrorCode.STORY_NOT_FOUND });
  const failure = new Error('isolated storage failure');
  f.chapters.findById.mockRejectedValueOnce(failure);
  await expect(f.service.getChapterDetail(String(id))).rejects.toBe(failure);
});
