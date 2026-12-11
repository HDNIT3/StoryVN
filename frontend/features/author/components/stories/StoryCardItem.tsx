"use client";

import { StoryItem, StoryAgeRating } from "@/features/stories";

interface StoryCardItemProps {
  story: StoryItem;
  onEdit: (story: StoryItem) => void;
  onViewStats?: (story: StoryItem) => void;
  onSubmitReview?: (story: StoryItem) => void;
  isSubmittingReview?: boolean;
}

function storyCardTaxonomies(story: StoryItem) {
  const genreNames = (story.genreIds || [])
    .map((g) => (typeof g === "object" && g !== null ? g.name : g))
    .filter(Boolean);

  const tagNames = (story.tagIds || [])
    .map((t) => (typeof t === "object" && t !== null ? t.name : t))
    .filter(Boolean);

  const displayGenres = genreNames.length > 0 ? genreNames : story.genres || [];
  const displayTags = tagNames.length > 0 ? tagNames : story.tags || [];

  return { displayGenres, displayTags };
}

export function StoryCardItem({
  story,
  onEdit,
  onViewStats,
  onSubmitReview,
  isSubmittingReview = false,
}: StoryCardItemProps) {
  const storyId = story._id || story.id;

  const statusBadgeConfig: Record<
    string,
    { label: string; bg: string; text: string; dot: string }
  > = {
    PUBLISHED: {
      label: "Đã xuất bản",
      bg: "bg-emerald-50 border-emerald-200",
      text: "text-emerald-700",
      dot: "bg-emerald-500",
    },
    PENDING_REVIEW: {
      label: "Chờ duyệt",
      bg: "bg-amber-50 border-amber-200",
      text: "text-amber-700",
      dot: "bg-amber-500",
    },
    DRAFT: {
      label: "Bản nháp",
      bg: "bg-zinc-100 border-zinc-200",
      text: "text-zinc-700",
      dot: "bg-zinc-400",
    },
    REJECTED: {
      label: "Bị từ chối",
      bg: "bg-rose-50 border-rose-200",
      text: "text-rose-700",
      dot: "bg-rose-500",
    },
  };



  const statusConfig = statusBadgeConfig[story.status] || statusBadgeConfig.DRAFT;

  const progressBadgeConfig: Record<string, { label: string; bg: string; text: string }> = {
    ONGOING: {
      label: "Đang ra",
      bg: "bg-sky-50 border-sky-200",
      text: "text-sky-700",
    },
    COMPLETED: {
      label: "Hoàn thành",
      bg: "bg-teal-50 border-teal-200",
      text: "text-teal-700",
    },
    ON_HOLD: {
      label: "Tạm ngưng",
      bg: "bg-zinc-100 border-zinc-200",
      text: "text-zinc-600",
    },
  };

  const formatNumber = (num?: number) => {
    if (!num) return "0";
    if (num >= 1000000) return (num / 1000000).toFixed(1) + "M";
    if (num >= 1000) return (num / 1000).toFixed(1) + "K";
    return num.toLocaleString("vi-VN");
  };

  const formattedDate = story.updatedAt
    ? new Date(story.updatedAt).toLocaleDateString("vi-VN", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      })
    : "";

  const { displayGenres, displayTags } = storyCardTaxonomies(story);

  return (
    <div className="bg-white rounded-lg border border-zinc-200 shadow-2xs hover:border-zinc-300 transition-colors p-4 sm:p-5 flex flex-col md:flex-row gap-4 sm:gap-5">
      {/* Cover Image (Chuẩn tỉ lệ 2:3) */}
      <div className="w-28 sm:w-32 aspect-[2/3] shrink-0 rounded-md overflow-hidden relative border border-zinc-200/80 bg-zinc-100 flex items-center justify-center shadow-2xs mx-auto sm:mx-0">
        {story.coverUrl ? (
          <img
            src={story.coverUrl}
            alt={story.title}
            className="w-full h-full object-cover"
            loading="lazy"
          />
        ) : (
          <div className="w-full h-full bg-linear-to-b from-sky-700 to-indigo-900 p-3 flex flex-col justify-between text-white select-none">
            <span className="text-[10px] font-semibold uppercase bg-white/20 self-start px-1.5 py-0.5 rounded">
              {displayGenres[0] || "Truyện"}
            </span>
            <p className="text-xs font-bold line-clamp-3 text-center my-auto leading-tight drop-shadow-xs">
              {story.title}
            </p>
            <span className="text-[10px] text-white/70 text-center border-t border-white/20 pt-1">
              Chưa có bìa
            </span>
          </div>
        )}
      </div>

      {/* Main Info */}
      <div className="flex-1 flex flex-col justify-between min-w-0">
        <div>
          {/* Top Status & Meta Badges */}
          <div className="flex flex-wrap items-center gap-1.5 mb-2">
            {story.status !== "DRAFT" && (
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium border ${statusConfig.bg} ${statusConfig.text}`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${statusConfig.dot}`} />
                {statusConfig.label}
              </span>
            )}

            {story.status === "PUBLISHED" && story.pendingRevision && (
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium border ${
                  story.pendingRevision.status === "PENDING_REVIEW"
                    ? "bg-amber-50 border-amber-200 text-amber-700"
                    : story.pendingRevision.status === "REJECTED"
                    ? "bg-rose-50 border-rose-200 text-rose-700"
                    : "bg-zinc-50 border-zinc-200 text-zinc-600"
                }`}
                title={
                  story.pendingRevision.rejectReason
                    ? `Lý do từ chối bản sửa: ${story.pendingRevision.rejectReason}`
                    : undefined
                }
              >
                {story.pendingRevision.status === "PENDING_REVIEW"
                  ? "Bản sửa chờ duyệt"
                  : story.pendingRevision.status === "REJECTED"
                  ? "Bản sửa bị từ chối"
                  : "Có bản sửa nháp"}
              </span>
            )}

            {story.ageRating && story.ageRating !== "ALL" && (
              <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium bg-amber-50 text-amber-800 border border-amber-200">
                {story.ageRating}
              </span>
            )}

            <span
              className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium border ${
                story.visibility === "PUBLIC"
                  ? "bg-sky-50 border-sky-200 text-sky-700"
                  : "bg-zinc-100 border-zinc-200 text-zinc-600"
              }`}
            >
              {story.visibility === "PUBLIC" ? "Công khai" : "Riêng tư"}
            </span>

            {/* Progress Badge */}
            {story.progressState && (
              <span
                className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium border ${
                  progressBadgeConfig[story.progressState]?.bg || "bg-zinc-100 border-zinc-200"
                } ${progressBadgeConfig[story.progressState]?.text || "text-zinc-700"}`}
              >
                {progressBadgeConfig[story.progressState]?.label || story.progressState}
              </span>
            )}

            {formattedDate && (
              <span className="text-xs text-zinc-400 ml-auto hidden sm:inline">
                Cập nhật: {formattedDate}
              </span>
            )}
          </div>

          {/* Title & Slug */}
          <h3
            onClick={() => onEdit(story)}
            className="text-base sm:text-lg font-bold text-zinc-900 hover:text-sky-600 cursor-pointer transition-colors line-clamp-1"
          >
            {story.title}
          </h3>
          <p className="text-xs text-zinc-400 font-mono mt-0.5 truncate">
            /truyen/{story.slug}
          </p>

          {/* Description */}
          {story.description ? (
            <p className="text-xs sm:text-sm text-zinc-600 mt-2 line-clamp-2 leading-relaxed">
              {story.description}
            </p>
          ) : (
            <p className="text-xs text-zinc-400 italic mt-2">Chưa có phần tóm tắt nội dung.</p>
          )}

          {/* Rejection notice if REJECTED */}
          {story.status === "REJECTED" && story.rejectReason && (
            <div className="mt-2.5 p-2.5 rounded bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-start gap-2">
              <svg className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
              </svg>
              <div>
                <span className="font-semibold">Lý do từ chối:</span> {story.rejectReason}
              </div>
            </div>
          )}

          {/* Genres & Tags */}
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            {displayGenres.map((g, idx) => (
              <span
                key={idx}
                className="text-[11px] font-medium px-2 py-0.5 rounded bg-sky-50 text-sky-700 border border-sky-100"
              >
                {g}
              </span>
            ))}
            {displayTags.map((t, idx) => (
              <span
                key={idx}
                className="text-[11px] px-1.5 py-0.5 rounded bg-zinc-100 text-zinc-600"
              >
                #{t}
              </span>
            ))}
          </div>
        </div>

        {/* Bottom Row: Stats & Actions */}
        <div className="mt-4 pt-3 border-t border-zinc-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 sm:gap-3 text-xs text-zinc-500">
            <span>
              <strong className="text-zinc-800 font-semibold">{story.stats?.chapterCount || 0}</strong> chương
            </span>
            <span>•</span>
            <span>
              <strong className="text-zinc-800 font-semibold">{formatNumber(story.stats?.viewCount)}</strong> lượt đọc
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 border border-sky-100 text-[11px] font-medium">
              Hôm nay: <strong>+{formatNumber(story.stats?.viewsToday || 0)}</strong>
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-100 text-[11px] font-medium">
              7 ngày: <strong>+{formatNumber(story.stats?.viewsWeek || 0)}</strong>
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-100 text-[11px] font-medium">
              30 ngày: <strong>+{formatNumber(story.stats?.viewsMonth || 0)}</strong>
            </span>
            {story.stats?.wordCount ? (
              <>
                <span>•</span>
                <span>
                  <strong className="text-zinc-800 font-semibold">{formatNumber(story.stats.wordCount)}</strong> chữ
                </span>
              </>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            {onViewStats && (
              <button
                type="button"
                onClick={() => onViewStats(story)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium border border-sky-200 bg-sky-50/70 text-sky-700 hover:bg-sky-100 transition cursor-pointer"
                title="Xem lượt đọc, đánh giá, tương tác và thống kê chương"
              >
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                </svg>
                <span>Thống kê</span>
              </button>
            )}

            {((story.status === "DRAFT" || story.status === "REJECTED") ||
              (story.status === "PUBLISHED" &&
                story.pendingRevision &&
                (story.pendingRevision.status === "DRAFT" ||
                  story.pendingRevision.status === "REJECTED"))) &&
              onSubmitReview && (
              <button
                type="button"
                disabled={isSubmittingReview}
                onClick={() => onSubmitReview(story)}
                className="px-3 py-1.5 rounded text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white transition disabled:opacity-50 cursor-pointer shadow-xs"
              >
                Gửi xét duyệt
              </button>
            )}

            <button
              type="button"
              onClick={() => onEdit(story)}
              className="px-3 py-1.5 rounded-md text-xs font-medium border border-zinc-700/80 bg-white text-zinc-800 hover:bg-zinc-900 hover:text-white transition shadow-2xs cursor-pointer"
            >
              Chỉnh sửa
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

