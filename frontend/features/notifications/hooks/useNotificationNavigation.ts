"use client";

import { useCallback } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/context/AuthContext";
import { commentService } from "@/features/comments";
import type { Notification } from "../types";

type NavigationRouter = Pick<ReturnType<typeof useRouter>, "push">;

function navigateSystem(
  notification: Notification,
  router: NavigationRouter,
): boolean {
  const ref = notification.referenceId ? String(notification.referenceId) : "";
  if (ref.startsWith("withdrawal:")) {
    router.push("/tac-gia/doanh-thu");
    return true;
  }
  if (ref.startsWith("support-admin:")) {
    router.push("/quan-ly/ho-tro");
    return true;
  }
  if (ref.startsWith("support-user:")) {
    const code = ref.replace("support-user:", "");
    router.push(`/ho-tro?tab=inbox&code=${encodeURIComponent(code)}`);
    return true;
  }
  return false;
}

function navigateModeration(
  notification: Notification,
  router: NavigationRouter,
  role?: string,
) {
  const isModerator = role === "ADMIN" || role === "MANAGER";
  const story =
    typeof notification.storyId === "object" && notification.storyId
      ? notification.storyId.slug || notification.storyId._id
      : notification.storyId;
  if (story) {
    router.push(
      isModerator
        ? notification.chapterId
          ? "/quan-ly/chuong"
          : "/quan-ly/truyen"
        : notification.chapterId
          ? `/tac-gia/chuong-truyen?story=${encodeURIComponent(story)}`
          : `/tac-gia/tac-pham/chinh-sua/${encodeURIComponent(story)}`,
    );
  } else if (isModerator) {
    router.push("/quan-ly/duyet-tac-gia");
  } else {
    router.push("/tac-gia/dang-ky");
  }
}

function navigateNewChapter(
  notification: Notification,
  router: NavigationRouter,
) {
  const storySlug =
    typeof notification.storyId === "object" && notification.storyId !== null
      ? notification.storyId.slug
      : notification.storyId;
  const chapterNum =
    typeof notification.chapterId === "object" &&
    notification.chapterId !== null
      ? notification.chapterId.chapterNumber
      : null;

  if (storySlug) {
    if (chapterNum) {
      router.push(`/truyen/${storySlug}/chuong/${chapterNum}`);
    } else {
      router.push(`/truyen/${storySlug}`);
    }
  }
}

function navigateForum(notification: Notification, router: NavigationRouter) {
  const ref = notification.referenceId ? String(notification.referenceId) : "";
  if (ref.includes(":")) {
    const [forumPostId, commentId] = ref.split(":");
    router.push(
      `/dien-dan/${forumPostId}?commentId=${commentId}#comment-${commentId}`,
    );
  } else if (ref) {
    router.push(`/dien-dan/${ref}`);
  } else {
    router.push("/dien-dan");
  }
}

async function resolveCommentDetails(
  commentId: string,
  storySlug: string | undefined,
  chapterNum: number | null,
) {
  let parentId: string | null = null;
  try {
    const commentRes = await commentService.getCommentById(commentId);
    const commentData = commentRes?.data as
      | {
          parentId?: string | { _id: string } | null;
          storyId?: string | { slug: string } | null;
          chapterId?: string | { chapterNumber: number } | null;
        }
      | undefined;
    if (commentData) {
      if (commentData.parentId) {
        parentId =
          typeof commentData.parentId === "object"
            ? commentData.parentId._id
            : commentData.parentId;
      }
      if (commentData.storyId && typeof commentData.storyId === "object") {
        storySlug = commentData.storyId.slug;
      }
      if (commentData.chapterId && typeof commentData.chapterId === "object") {
        chapterNum = commentData.chapterId.chapterNumber;
      }
    }
  } catch {
    // fallback to notification fields
  }
  return { parentId, storySlug, chapterNum };
}

function pushCommentPath(
  router: NavigationRouter,
  storySlug: string,
  chapterNum: number | null,
  commentId?: string | null,
  parentId?: string | null,
) {
  const queryParams = new URLSearchParams();
  if (commentId) queryParams.set("commentId", commentId);
  if (parentId) queryParams.set("parentId", parentId);

  if (chapterNum) {
    const hash = commentId ? `#comment-${commentId}` : "";
    router.push(
      `/truyen/${storySlug}/chuong/${chapterNum}?${queryParams.toString()}${hash}`,
    );
  } else {
    queryParams.set("tab", "comments");
    const hash = commentId ? `#comment-${commentId}` : "";
    router.push(`/truyen/${storySlug}?${queryParams.toString()}${hash}`);
  }
}

async function navigateComment(
  notification: Notification,
  router: NavigationRouter,
) {
  const commentId = notification.referenceId;
  let storySlug =
    typeof notification.storyId === "object" && notification.storyId !== null
      ? notification.storyId.slug
      : (notification.storyId as string | undefined);
  let chapterNum =
    typeof notification.chapterId === "object" &&
    notification.chapterId !== null
      ? notification.chapterId.chapterNumber
      : null;
  let parentId: string | null = null;

  if (commentId) {
    const target = await resolveCommentDetails(
      commentId,
      storySlug,
      chapterNum,
    );
    parentId = target.parentId;
    storySlug = target.storySlug;
    chapterNum = target.chapterNum;
  }

  if (storySlug)
    pushCommentPath(router, storySlug, chapterNum, commentId, parentId);
}

function navigateFollow(notification: Notification, router: NavigationRouter) {
  const storySlug =
    typeof notification.storyId === "object" && notification.storyId !== null
      ? notification.storyId.slug
      : notification.storyId;
  if (storySlug) {
    router.push(`/truyen/${storySlug}`);
  } else {
    router.push("/ho-so");
  }
}

export function useNotificationNavigation() {
  const router = useRouter();
  const { user } = useAuth();
  const handleNavigate = useCallback(
    async (notification: Notification) => {
      if (
        notification.type === "SYSTEM" &&
        navigateSystem(notification, router)
      )
        return;
      if (notification.type === "MODERATION")
        return navigateModeration(notification, router, user?.role);
      if (notification.type === "NEW_CHAPTER")
        return navigateNewChapter(notification, router);
      if (notification.type === "FORUM")
        return navigateForum(notification, router);
      if (notification.type === "COMMENT" || notification.type === "REPLY")
        return navigateComment(notification, router);
      if (notification.type === "FOLLOW")
        return navigateFollow(notification, router);
      if (notification.storyId) {
        const storySlug =
          typeof notification.storyId === "object" &&
          notification.storyId !== null
            ? notification.storyId.slug
            : notification.storyId;
        router.push(`/truyen/${storySlug}`);
      }
    },
    [router, user],
  );
  return handleNavigate;
}

export function hasNotificationTarget(notification: Notification): boolean {
  if (notification.type === "SYSTEM") {
    return (
      !!notification.storyId ||
      /^(withdrawal:|support-admin:|support-user:)/.test(
        notification.referenceId ?? "",
      )
    );
  }
  if (notification.type === "COMMENT" || notification.type === "REPLY") {
    return !!notification.storyId || !!notification.referenceId;
  }
  if (notification.type === "NEW_CHAPTER") {
    return !!notification.storyId;
  }
  return true;
}
