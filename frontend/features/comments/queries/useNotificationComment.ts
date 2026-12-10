"use client";

import { useCommentDetail } from "./useCommentQueries";
import type { CommentItem } from "../types";

interface CommentScope {
  storyId?: string;
  forumPostId?: string;
  chapterId?: string;
}

/** Load the linked thread directly, even when it is outside the current page. */
export function useNotificationComment(
  targetCommentId: string | null,
  items: CommentItem[],
  scope: CommentScope,
) {
  const targetQuery = useCommentDetail(targetCommentId);
  const target = targetQuery.data?.data;
  const matchesScope = (comment: CommentItem) =>
    (!scope.storyId || comment.storyId === scope.storyId) &&
    (!scope.forumPostId || comment.forumPostId === scope.forumPostId) &&
    (!scope.chapterId || comment.chapterId?._id === scope.chapterId);
  const validTarget = target && matchesScope(target) ? target : undefined;
  const parentQuery = useCommentDetail(validTarget?.parentId);
  const root = validTarget?.parentId ? parentQuery.data?.data : validTarget;
  const validRoot = root && !root.parentId && matchesScope(root) ? root : undefined;

  return {
    items: validRoot && !items.some((item) => item._id === validRoot._id)
      ? [validRoot, ...items]
      : items,
    targetParentId: validTarget?.parentId ?? null,
    isTargetLoading: !!targetCommentId && (targetQuery.isLoading || parentQuery.isLoading),
    isTargetUnavailable: !!targetCommentId && (
      targetQuery.isError || parentQuery.isError ||
      (!!target && !validTarget) || (!!root && !validRoot)
    ),
  };
}
