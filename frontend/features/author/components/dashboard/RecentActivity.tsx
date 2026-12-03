"use client";

import React from "react";
import Link from "next/link";
import { AuthorNotificationsPanel } from "./AuthorNotificationsPanel";
import type { AuthorRecentCommentItem } from "../../types";

interface RecentActivityProps {
  comments?: AuthorRecentCommentItem[];
  isLoading?: boolean;
}

function formatTimeAgo(dateStr?: string): string {
  if (!dateStr) return "Vừa xong";
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return "Vừa xong";
    const diffMs = Date.now() - d.getTime();
    if (diffMs < 60_000) return "Vừa xong";
    const mins = Math.floor(diffMs / 60_000);
    if (mins < 60) return `${mins} phút trước`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours} giờ trước`;
    const days = Math.floor(hours / 24);
    if (days < 30) return `${days} ngày trước`;
    const months = Math.floor(days / 30);
    return `${months} tháng trước`;
  } catch {
    return "Vừa xong";
  }
}

export function RecentActivity({
  comments = [],
  isLoading = false,
}: RecentActivityProps) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 mb-8">
      {/* Latest Comments */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden min-w-0">
        <div className="flex items-center justify-between gap-2 px-4 sm:px-5 py-4 border-b border-slate-100">
          <h3 className="text-sm sm:text-base font-bold text-slate-800 flex items-center gap-2 truncate">
            <span className="w-2 h-2 rounded-full bg-blue-500 shrink-0" />
            <span className="truncate">Bình luận mới nhất</span>
          </h3>
          <Link
            href="/tac-gia/tac-pham"
            className="text-xs font-semibold text-sky-600 hover:text-sky-700 transition shrink-0"
          >
            Xem tác phẩm →
          </Link>
        </div>

        {isLoading ? (
          <div className="divide-y divide-slate-100">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="p-4 flex items-start gap-3.5 animate-pulse"
              >
                <div className="w-10 h-10 rounded-full bg-slate-200 shrink-0" />
                <div className="flex-1 space-y-2">
                  <div className="h-3 bg-slate-200 rounded w-2/3" />
                  <div className="h-10 bg-slate-100 rounded w-full" />
                </div>
              </div>
            ))}
          </div>
        ) : comments.length === 0 ? (
          <div className="p-8 text-center">
            <div className="w-12 h-12 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-2.5 text-xl">
              💬
            </div>
            <p className="text-xs sm:text-sm font-semibold text-slate-700">
              Chưa có bình luận nào
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Khi độc giả bình luận ở tác phẩm hoặc chương truyện của bạn, nội
              dung sẽ hiển thị tại đây.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {comments.map((comment) => {
              const displayName = comment.user?.displayName || "Độc giả";
              const storyTitle = comment.story?.title || "Tác phẩm";
              const storySlug = comment.story?.slug || "";
              const chapterNum = comment.chapter?.chapterNumber;
              const targetHref =
                storySlug && chapterNum
                  ? `/truyen/${storySlug}/chuong/${chapterNum}`
                  : storySlug
                    ? `/truyen/${storySlug}`
                    : "/tac-gia/tac-pham";

              return (
                <div
                  key={comment._id}
                  className="p-4 flex items-start gap-3.5 hover:bg-slate-50/50 transition"
                >
                  <div className="w-10 h-10 rounded-full bg-linear-to-br from-indigo-500 to-purple-600 text-white font-bold flex items-center justify-center shrink-0 text-sm shadow-xs overflow-hidden">
                    {comment.user?.avatarUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={comment.user.avatarUrl}
                        alt={displayName}
                        className="w-full h-full rounded-full object-cover"
                      />
                    ) : (
                      displayName.charAt(0).toUpperCase()
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 mb-1">
                      <strong className="font-semibold text-slate-900">
                        {displayName}
                      </strong>
                      <span>đã bình luận ở</span>
                      <Link
                        href={targetHref}
                        className="text-sky-600 font-medium hover:underline truncate max-w-[160px] sm:max-w-[220px]"
                      >
                        {storyTitle}
                        {chapterNum ? ` - Chương ${chapterNum}` : ""}
                      </Link>
                      <span className="text-slate-400">
                        • {formatTimeAgo(comment.createdAt)}
                      </span>
                    </div>
                    <p className="text-xs text-slate-700 leading-relaxed bg-slate-50 rounded-lg p-2.5 border border-slate-100 break-words">
                      {comment.content}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <AuthorNotificationsPanel />
    </div>
  );
}
