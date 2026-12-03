"use client";

import { useCallback } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/context/AuthContext";
import { commentService } from "@/features/comments";
import type { Notification } from "../types";

export function useNotificationNavigation() {
  const router = useRouter();
  const { user } = useAuth();
  const handleNavigate = useCallback(
    async (notification: Notification) => {
      if (notification.type === "SYSTEM") {
        const ref = notification.referenceId
          ? String(notification.referenceId)
          : "";
        if (ref.startsWith("withdrawal:")) {
          router.push("/tac-gia/doanh-thu");
          return;
        }
        if (ref.startsWith("support-admin:")) {
          router.push("/quan-ly/ho-tro");
          return;
        }
        if (ref.startsWith("support-user:")) {
          const code = ref.replace("support-user:", "");
          router.push(`/ho-tro?tab=inbox&code=${encodeURIComponent(code)}`);
          return;
        }
      }

      if (notification.type === "MODERATION") {
        const isModerator = user?.role === "ADMIN" || user?.role === "MANAGER";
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
        return;
      }

      if (notification.type === "NEW_CHAPTER") {
        const storySlug =
          typeof notification.storyId === "object" &&
          notification.storyId !== null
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
        return;
      }

      if (notification.type === "FORUM") {
        const ref = notification.referenceId
          ? String(notification.referenceId)
          : "";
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
        return;
      }

      if (notification.type === "COMMENT" || notification.type === "REPLY") {
        const commentId = notification.referenceId;
        let storySlug =
          typeof notification.storyId === "object" &&
          notification.storyId !== null
            ? notification.storyId.slug
            : (notification.storyId as string | undefined);
        let chapterNum =
          typeof notification.chapterId === "object" &&
          notification.chapterId !== null
            ? notification.chapterId.chapterNumber
            : null;
        let parentId: string | null = null;

        if (commentId) {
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
              if (
                commentData.storyId &&
                typeof commentData.storyId === "object"
              ) {
                storySlug = commentData.storyId.slug;
              }
              if (
                commentData.chapterId &&
                typeof commentData.chapterId === "object"
              ) {
                chapterNum = commentData.chapterId.chapterNumber;
              }
            }
          } catch {
            // fallback to notification fields
          }
        }

        if (storySlug) {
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
            router.push(
              `/truyen/${storySlug}?${queryParams.toString()}${hash}`,
            );
          }
        }
        return;
      }

      if (notification.type === "FOLLOW") {
        const storySlug =
          typeof notification.storyId === "object" &&
          notification.storyId !== null
            ? notification.storyId.slug
            : notification.storyId;
        if (storySlug) {
          router.push(`/truyen/${storySlug}`);
        } else {
          router.push("/ho-so");
        }
        return;
      }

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
