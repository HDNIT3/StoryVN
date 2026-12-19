import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Model, Types } from 'mongoose';
import { RevisionStatus } from '../../../common/enums/revision-status.enum.js';
import { StoryDocument, StoryStatus } from '../schemas/story.schema.js';

/** Delete a never-published story and its chapters atomically; preserve reader transactions. */
export async function deleteUnpublishedStory(
  stories: Model<StoryDocument>,
  storyId: Types.ObjectId,
  authorId: Types.ObjectId,
): Promise<void> {
  await stories.db.transaction(async (session) => {
    const story = await stories
      .findById(storyId)
      .select('+revisions')
      .session(session);
    if (!story) throw new NotFoundException('Không tìm thấy tác phẩm');
    if (String(story.authorId) !== String(authorId))
      throw new ForbiddenException('Bạn không sở hữu tác phẩm này');
    if (
      story.publishedAt ||
      story.status === StoryStatus.PUBLISHED ||
      story.revisions?.some((r) => r.status === RevisionStatus.APPROVED)
    ) {
      throw new ConflictException(
        'Tác phẩm đã từng xuất bản. Vui lòng dùng Ẩn tác phẩm.',
      );
    }
    const db = stories.db;
    const chapters = await db
      .collection('chapters')
      .find(
        { storyId },
        {
          session,
          projection: { _id: 1, releasedAt: 1, followerNotifiedAt: 1 },
        },
      )
      .toArray();
    const chapterIds = chapters.map((chapter) => chapter._id);
    const purchased = await db
      .collection('chapter_unlocks')
      .findOne(
        { chapterId: { $in: chapterIds } },
        { session, projection: { _id: 1 } },
      );
    if (
      purchased ||
      chapters.some(
        (chapter) => chapter.releasedAt || chapter.followerNotifiedAt,
      )
    ) {
      throw new ConflictException(
        'Tác phẩm có chương đã phát hành hoặc giao dịch mua. Vui lòng dùng Ẩn tác phẩm.',
      );
    }
    for (const name of [
      'comments',
      'reading_history',
      'story_ratings',
      'story_daily_views',
    ]) {
      if (
        await db
          .collection(name)
          .findOne(
            { $or: [{ storyId }, { chapterId: { $in: chapterIds } }] },
            { session, projection: { _id: 1 } },
          )
      ) {
        throw new ConflictException(
          'Tác phẩm đã có dữ liệu độc giả liên quan. Vui lòng chuyển sang Riêng tư.',
        );
      }
    }
    for (const name of ['follows', 'content_reports']) {
      if (
        await db.collection(name).findOne(
          {
            $or: [
              { targetType: 'STORY', targetId: storyId },
              { targetType: 'CHAPTER', targetId: { $in: chapterIds } },
            ],
          },
          { session, projection: { _id: 1 } },
        )
      ) {
        throw new ConflictException(
          'Tác phẩm đã có dữ liệu liên quan. Vui lòng chuyển sang Riêng tư.',
        );
      }
    }
    // New chapter creation writes the parent in its transaction, preventing orphan chapters.
    await stories.deleteOne({ _id: storyId }, { session });
    await db.collection('chapters').deleteMany({ storyId }, { session });
    // Keep historical moderation notifications; their references safely populate as null.
    await db
      .collection('author_profiles')
      .updateOne(
        { userId: story.authorId, storyCount: { $gt: 0 } },
        { $inc: { storyCount: -1 } },
        { session },
      );
  });
}
