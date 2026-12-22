import type { ClientSession, Model, Types } from 'mongoose';
import { RevisionStatus } from '../../../common/enums/revision-status.enum.js';
import { getActiveRevision, trimRevisions } from '../../../common/utils/revision.util.js';
import { StoryStatus, StoryVisibility, type StoryDocument } from '../../stories/schemas/story.schema.js';
import { ChapterStatus, type ChapterDocument } from '../schemas/chapter.schema.js';
import { countChapterWords } from '../chapter-writing.js';

export function dueSchedules(now: Date) {
  return [
    { status: ChapterStatus.SCHEDULED, publishAt: null },
    { status: ChapterStatus.SCHEDULED, publishAt: { $lte: now } },
    { status: ChapterStatus.PUBLISHED, 'revisions.status': RevisionStatus.SCHEDULED, publishAt: { $lte: now } },
  ];
}

function applyScheduledContent(chapter: ChapterDocument, now: Date) {
  const revision = getActiveRevision(chapter.revisions);
  if (chapter.status === ChapterStatus.PUBLISHED) {
    if (revision?.status !== RevisionStatus.SCHEDULED) return false;
    chapter.title = revision.snapshot.title;
    chapter.content = revision.snapshot.content;
    revision.status = RevisionStatus.APPROVED;
    revision.updatedAt = now;
  } else {
    const { title, content, isFree, coinPrice, requirePreviousChapter } = chapter;
    chapter.revisions.push({
      snapshot: { title, content, isFree, coinPrice, requirePreviousChapter },
      status: RevisionStatus.APPROVED, createdAt: now, updatedAt: now,
      reviewerId: chapter.scheduledReviewerId,
      reviewedAt: chapter.scheduledReviewedAt,
    });
    chapter.scheduledReviewerId = undefined;
    chapter.scheduledReviewedAt = undefined;
    chapter.status = ChapterStatus.PUBLISHED;
    chapter.releasedAt ??= now;
    chapter.notifyFollowersPending = !chapter.followerNotifiedAt;
  }
  chapter.wordCount = countChapterWords(chapter.content);
  chapter.publishAt = null;
  trimRevisions(chapter.revisions);
  return true;
}

async function applyDuePrefix(
  chapters: Model<ChapterDocument>, due: ChapterDocument[], storyId: Types.ObjectId,
  now: Date, session: ClientSession,
) {
  const byNumber = new Map(due.map(chapter => [chapter.chapterNumber, chapter]));
  const rows = await chapters.find({ storyId }).select('chapterNumber status wordCount')
    .sort({ chapterNumber: 1 }).session(session).lean();
  let chapterCount = 0;
  let wordCount = 0;
  let changed = false;
  for (const row of rows) {
    if (row.chapterNumber !== chapterCount + 1) break;
    const candidate = byNumber.get(row.chapterNumber);
    if (candidate && applyScheduledContent(candidate, now)) {
      await candidate.save({ session });
      changed = true;
    } else if (row.status !== ChapterStatus.PUBLISHED) break;
    chapterCount++;
    wordCount += candidate?.wordCount ?? row.wordCount ?? 0;
  }
  return changed ? { chapterCount, wordCount } : null;
}

// Re-read inside the transaction so an author changing a date wins over stale job data.
export async function publishDueChapters(
  chapters: Model<ChapterDocument>, stories: Model<StoryDocument>,
  storyId: Types.ObjectId, now: Date,
) {
  const filter = { storyId, $or: dueSchedules(now) };
  if (!await chapters.exists(filter)) return;
  await chapters.db.transaction(async session => {
    const story = await stories.findOne({
      _id: storyId, status: StoryStatus.PUBLISHED, visibility: StoryVisibility.PUBLIC,
      hiddenByModerator: { $ne: true },
    }).session(session);
    if (!story) return;
    const candidates = await chapters.find(filter).select('+revisions +scheduledReviewerId +scheduledReviewedAt').sort({ chapterNumber: 1 }).session(session);
    const changed = await applyDuePrefix(chapters, candidates, storyId, now, session);
    if (!changed) return;
    const { chapterCount, wordCount } = changed;
    await stories.updateOne({ _id: storyId }, { $set: {
      'stats.chapterCount': chapterCount, 'stats.wordCount': wordCount,
    } }, { session, timestamps: false });
  });
}
