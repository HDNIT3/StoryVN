import { describe, expect, it, vi } from 'vitest';
import { CommentsService } from './comments.service.js';
import { CommentStatus } from '../schemas/comment.schema.js';
import { StoryStatus, StoryVisibility } from '../../stories/schemas/story.schema.js';
import { ForumPostStatus } from '../../forum/schemas/forum-post.schema.js';
import { UserRole } from '../../users/schemas/user.schema.js';

describe('Public comment visibility', () => {
  const id = '507f1f77bcf86cd799439011';
  const owner = '507f1f77bcf86cd799439022';
  const story = { _id: id, authorId: owner, status: StoryStatus.PUBLISHED, visibility: StoryVisibility.PUBLIC };
  function setup(commentOverrides: Record<string, unknown> = {}, storyOverride: any = story, post: any = null) {
    const comment = { _id: id, storyId: storyOverride, forumPostId: post, status: CommentStatus.VISIBLE, content: 'private original', ...commentOverrides };
    const chain: any = { lean: vi.fn().mockResolvedValue(comment) };
    chain.populate = vi.fn().mockReturnValue(chain);
    const comments: any = { findById: vi.fn().mockReturnValue(chain), find: vi.fn(), countDocuments: vi.fn() };
    const stories: any = { findById: vi.fn().mockReturnValue({ lean: vi.fn().mockResolvedValue(storyOverride) }) };
    const posts: any = { findById: vi.fn().mockReturnValue({ lean: vi.fn().mockResolvedValue(post) }) };
    const service = new CommentsService(comments, stories, {} as any, {} as any, undefined, posts);
    return { service, comments };
  }

  it('does not expose hidden comment content by ID to guests', async () => {
    const { service } = setup({ status: CommentStatus.HIDDEN });
    await expect(service.getCommentById(id)).rejects.toMatchObject({ status: 404 });
  });

  it('masks deleted comment content even for the owner', async () => {
    const { service } = setup({ status: CommentStatus.DELETED });
    const result = await service.getCommentById(id, { _id: owner, role: UserRole.AUTHOR });
    expect(result.content).toBe('Bình luận này đã bị xóa');
    expect(JSON.stringify(result)).not.toContain('private original');
  });

  it('allows the story owner to moderate a hidden comment', async () => {
    const { service } = setup({ status: CommentStatus.HIDDEN });
    expect((await service.getCommentById(id, { _id: owner, role: UserRole.AUTHOR })).content).toBe('private original');
  });

  it.each([
    { status: StoryStatus.DRAFT },
    { visibility: StoryVisibility.PRIVATE },
    { hiddenByModerator: true },
  ])('blocks details and lists for inaccessible stories: %j', async (overrides) => {
    const { service, comments } = setup({}, { ...story, ...overrides });
    await expect(service.getCommentById(id)).rejects.toMatchObject({ status: 404 });
    await expect(service.getStoryComments(id, {} as any)).rejects.toMatchObject({ status: 404 });
    expect(comments.find).not.toHaveBeenCalled();
  });

  it.each([ForumPostStatus.HIDDEN, ForumPostStatus.PENDING, ForumPostStatus.DELETED])('blocks details and lists for %s posts', async (status) => {
    const { service, comments } = setup({}, null, { _id: id, userId: owner, status });
    await expect(service.getCommentById(id)).rejects.toMatchObject({ status: 404 });
    await expect(service.getForumPostComments(id, {} as any)).rejects.toMatchObject({ status: 404 });
    expect(comments.find).not.toHaveBeenCalled();
  });

  it('blocks reply access through a hidden parent comment', async () => {
    const { service } = setup({ storyId: id, status: CommentStatus.HIDDEN });
    await expect(service.getCommentReplies(id, {} as any)).rejects.toMatchObject({ status: 404 });
  });

  it('blocks reply access when the containing story has become private', async () => {
    const { service } = setup({ storyId: id }, { ...story, visibility: StoryVisibility.PRIVATE });
    await expect(service.getCommentReplies(id, {} as any)).rejects.toMatchObject({ status: 404 });
  });
});
