"use client";
import { StoryCover } from "@/components/ui/StoryCover";
import React from "react";
import Link from "next/link";
import type { FilteredStoryItem, StoryViewTimeFrame } from "@/features/stories";
import { BookIcon, WordsIcon, EyeIcon, ClockIcon, BookmarkIcon } from "./StoryIcons";
import { formatRelativeTime, formatNumber } from "./StoryDateUtils";

interface StoryListItemCardProps {
  story: FilteredStoryItem;
  now: number;
  activeTimeFrame?: StoryViewTimeFrame;
  isFollowing?: boolean;
  isFollowPending?: boolean;
  onToggleBookmark?: () => void;
  onSelectTag: (slug: string) => void;
}

export const StoryListItemCard: React.FC<StoryListItemCardProps> = ({
  story,
  now,
  activeTimeFrame = "all",
  isFollowing = false,
  isFollowPending = false,
  onToggleBookmark,
  onSelectTag,
}) => {
  const periodViewBadge = React.useMemo(() => {
    if (story.stats?.viewsInRange !== undefined) {
      return { label: "kỳ đã chọn", count: story.stats.viewsInRange };
    }
    if (activeTimeFrame === "today") {
      return {
        label: "hôm nay",
        count: story.stats?.viewsToday ?? 0,
      };
    }
    if (activeTimeFrame === "week") {
      return {
        label: "tuần này",
        count: story.stats?.viewsWeek ?? 0,
      };
    }
    if (activeTimeFrame === "month") {
      return {
        label: "tháng này",
        count: story.stats?.viewsMonth ?? 0,
      };
    }
    if (activeTimeFrame === "year") {
      return {
        label: "năm nay",
        count: story.stats?.viewsYear ?? 0,
      };
    }
    if ((story.stats?.viewsWeek ?? 0) > 0) {
      return {
        label: "7 ngày",
        count: story.stats?.viewsWeek ?? 0,
      };
    }
    return null;
  }, [activeTimeFrame, story.stats]);
  const isCompleted = story.progressState === "COMPLETED";

  return (
    <div className="bg-white rounded-2xl border border-zinc-200/80 p-3 sm:p-5 transition-colors hover:border-emerald-700/40 grid grid-cols-[auto_minmax(0,1fr)] sm:flex gap-3 sm:gap-5">
      <div className="relative w-20 h-28 min-[380px]:w-24 min-[380px]:h-34 sm:w-32 sm:h-44 shrink-0 rounded-xl overflow-hidden bg-zinc-100 border border-zinc-200/60 shadow-2xs self-start">
        {<StoryCover src={story.coverUrl} title={story.title} className={"object-cover"} sizes={"(max-width: 640px) 112px, 128px"} fill={true} />}
      </div>

      <div className="flex-1 min-w-0 flex flex-col justify-between">
        <div>
          <Link
            href={`/truyen/${story.slug}`}
            className="text-base sm:text-lg font-bold text-zinc-900 hover:text-emerald-700 transition-colors line-clamp-2 leading-snug mb-2 font-sans"
          >
            {story.title}
          </Link>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-600 mb-1.5">
            <span>
              Tác giả:{" "}
              <span className="text-zinc-900 font-medium">
                {story.author?.name || "Đại Hiệp Mèo"}
              </span>
            </span>
          </div>

          <p className="text-xs sm:text-sm text-zinc-600 line-clamp-2 leading-relaxed mb-3">
            {story.description || "Tác phẩm chưa có mô tả tóm tắt."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {story.genres?.map((g) => (
            <span
              key={g._id}
              className="bg-zinc-100 hover:bg-zinc-200/80 text-zinc-700 text-[11px] px-2.5 py-0.5 rounded-md transition-colors"
            >
              {g.name}
            </span>
          ))}
          {story.tags?.slice(0, 2).map((tag) => (
            <button
              key={tag._id}
              type="button"
              onClick={() => onSelectTag(tag.slug)}
              className="max-w-full cursor-pointer truncate rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] text-emerald-800 transition-colors hover:bg-emerald-100 focus-visible:outline-emerald-600"
            >
              #{tag.name}
            </button>
          ))}
        </div>
      </div>

      <div className="col-span-full sm:w-40 shrink-0 flex flex-col justify-between gap-3 sm:items-end border-t sm:border-t-0 sm:border-l border-[#e6dbca] pt-3 sm:pt-0 sm:pl-3 text-xs">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 sm:block sm:space-y-1.5 text-zinc-600 sm:text-right w-full">
          <div className="flex sm:justify-end items-center gap-1.5 text-zinc-700">
            <BookIcon className="w-3.5 h-3.5 text-zinc-400" />
            <span className="font-medium">{story.stats?.chapterCount ?? 0} chương</span>
          </div>
          <div className="flex sm:justify-end items-center gap-1.5 text-zinc-500">
            <WordsIcon className="w-3.5 h-3.5 text-zinc-400" />
            <span>{formatNumber(story.stats?.wordCount)} từ</span>
          </div>
          <div className="flex sm:justify-end items-center gap-1.5 text-zinc-500">
            <EyeIcon className="w-3.5 h-3.5 text-zinc-400" />
            <span>{formatNumber(story.stats?.viewCount)} lượt đọc</span>
          </div>
          {periodViewBadge && (
            <div className="flex sm:justify-end">
              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/70 text-[10px] font-semibold">
                +{formatNumber(periodViewBadge.count)} lượt / {periodViewBadge.label}
              </span>
            </div>
          )}
          <div className="flex sm:justify-end items-center gap-1.5 text-zinc-500">
            <ClockIcon className="w-3.5 h-3.5 text-zinc-400" />
            {story.latestChapterAt ? (
              <time dateTime={story.latestChapterAt} title="Thời gian đăng chương mới nhất">
                <span className="sr-only">Chương mới nhất đăng </span>
                {formatRelativeTime(story.latestChapterAt, now)}
              </time>
            ) : (
              <span>Chưa có chương</span>
            )}
          </div>
          <div className="pt-0.5 sm:text-right font-medium text-emerald-800 text-[11px]">
            {isCompleted ? "Hoàn thành" : story.progressState === "ON_HOLD" ? "Tạm ngưng" : "Đang ra"}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Link
            href={`/truyen/${story.slug}`}
            className="inline-flex flex-1 sm:flex-none min-h-10 shrink-0 items-center justify-center whitespace-nowrap rounded-lg bg-[#0d5c46] px-2.5 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-[#084232]"
          >
            Đọc ngay
          </Link>
          <button
            type="button"
            onClick={onToggleBookmark}
            disabled={isFollowPending}
            aria-pressed={isFollowing}
            aria-label={isFollowing ? "Bỏ lưu truyện" : "Lưu truyện"}
            title={isFollowing ? "Bỏ lưu truyện" : "Lưu truyện"}
            className={`inline-flex size-9 shrink-0 items-center justify-center rounded-lg border transition-colors cursor-pointer disabled:opacity-60 ${
              isFollowing
                ? "border-emerald-200 bg-emerald-50 text-[#0d5c46] hover:bg-emerald-100"
                : "border-zinc-200 text-zinc-500 hover:text-zinc-800 hover:bg-zinc-50"
            }`}
          >
            <BookmarkIcon className={`w-4 h-4 ${isFollowing ? "fill-current" : ""}`} />
          </button>
        </div>
      </div>
    </div>
  );
};
