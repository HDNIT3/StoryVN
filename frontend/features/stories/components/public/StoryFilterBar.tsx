"use client";

import React from "react";
import { PublicDateFilter, type PublicPeriod } from "@/components/statistics/PublicDateFilter";
import type { CategoryItem } from "@/features/categories";
import type { TagItem } from "@/features/tags";
import type {
  StoryProgressState,
  StorySortOption,
  StoryViewTimeFrame,
} from "@/features/stories";
import { StoryFilterDialog } from "./StoryFilterDialog";
import { SearchIcon } from "./StoryIcons";

export const SORT_OPTIONS: { label: string; value: StorySortOption }[] = [
  { label: "Mới xuất bản", value: "published" },
  { label: "Mới cập nhật", value: "updated" },
  { label: "Lượt đọc nhiều nhất", value: "views" },
  { label: "Nhiều chương nhất", value: "chapters" },
  { label: "Đánh giá cao nhất", value: "rating" },
];

export const VIEW_TIMEFRAME_OPTIONS: { label: string; value: StoryViewTimeFrame }[] = [
  { label: "Toàn thời gian", value: "all" },
  { label: "Hôm nay", value: "today" },
  { label: "Tuần này (7 ngày)", value: "week" },
  { label: "Tháng này (30 ngày)", value: "month" },
  { label: "Năm nay (365 ngày)", value: "year" },
];

export const PROGRESS_OPTIONS: { label: string; value: StoryProgressState }[] = [
  { label: "Hoàn thành", value: "COMPLETED" },
  { label: "Đang ra", value: "ONGOING" },
  { label: "Tạm ngưng", value: "ON_HOLD" },
];

interface StoryFilterBarProps {
  forYou: boolean;
  onChangeView: (forYou: boolean) => void;
  searchInput: string;
  setSearchInput: (val: string) => void;
  selectedGenre: string;
  selectedProgress: string;
  selectedSort: StorySortOption;
  period: PublicPeriod;
  genresData: CategoryItem[];
  selectedTag: string;
  tags: TagItem[];
  isLoadingTags: boolean;
  onApplyFilter: (overrideParams?: {
    search?: string;
    genre?: string;
    tag?: string;
    progressState?: string;
    sortBy?: StorySortOption;
    timeFrame?: StoryViewTimeFrame;
    period?: PublicPeriod;
    page?: number;
  }) => void;
}

export const StoryFilterBar: React.FC<StoryFilterBarProps> = ({
  forYou,
  onChangeView,
  searchInput,
  setSearchInput,
  selectedGenre,
  selectedProgress,
  selectedSort,
  period,
  genresData,
  selectedTag,
  tags,
  isLoadingTags,
  onApplyFilter,
}) => {
  return (
    <section aria-label="Tìm truyện" className="mb-6">
      <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="font-serif text-3xl font-bold tracking-tight text-[#0f3d33] sm:text-4xl">Kho truyện</h1>
        <div className="grid grid-cols-2 rounded-xl bg-[#eee7dc] p-1 text-sm font-semibold" role="group" aria-label="Phạm vi tìm kiếm">
          {[false, true].map((personal) => (
            <button type="button" key={String(personal)} aria-pressed={personal === forYou}
              onClick={() => { if (personal !== forYou) onChangeView(personal); }}
              className="flex min-h-10 items-center justify-center gap-1.5 rounded-lg px-1 text-stone-700 transition-colors hover:text-emerald-900 aria-pressed:bg-[#0d5c46] aria-pressed:text-white sm:px-5">
              {personal && <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4" fill="currentColor"><path d="M10 3q1 8 9 9-8 1-9 9-1-8-9-9 8-1 9-9M19 0q.5 4 5 5-4.5 1-5 5-.5-4-5-5 4.5-1 5-5"/></svg>}
              {personal ? "Dành cho bạn" : "Tất cả truyện"}
            </button>
          ))}
        </div>
      </div>
      <div className="rounded-2xl border border-[#e6dbca] bg-white p-3 sm:p-5">
        {forYou && <p className="mb-4 text-sm leading-relaxed text-stone-600">Ưu tiên thể loại và tác giả bạn yêu thích. Truyện đã đọc hết hoặc vừa đọc trong 7 ngày qua sẽ được ẩn.</p>}
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center">
          <form role="search" onSubmit={(event) => { event.preventDefault(); onApplyFilter(); }} className="flex min-w-0 flex-1 items-center rounded-xl border border-stone-300 bg-[#faf7f2] p-1 focus-within:border-emerald-700">
            <SearchIcon className="ml-2 size-4 shrink-0 text-stone-500" />
            <input type="search" value={searchInput} onChange={(event) => setSearchInput(event.target.value)}
              aria-label="Tên truyện hoặc tác giả" placeholder="Tên truyện, tác giả…"
              className="min-w-0 flex-1 bg-transparent px-2 py-1.5 text-base outline-none sm:text-sm" />
            <button type="submit" aria-label="Tìm kiếm" className="shrink-0 rounded-lg bg-[#0d5c46] px-4 py-2 text-sm font-semibold text-white hover:bg-[#084232]">
              Tìm<span className="hidden sm:inline"> kiếm</span>
            </button>
          </form>
          <StoryFilterDialog
            genres={genresData}
            tags={tags}
            loadingTags={isLoadingTags}
            genre={selectedGenre}
            tag={selectedTag}
            progressState={selectedProgress}
            progressOptions={PROGRESS_OPTIONS}
            sortBy={selectedSort}
            sortOptions={forYou ? [] : SORT_OPTIONS}
            onApply={onApplyFilter}
          />

        </div>
        <div className="mt-3 border-t border-stone-200 pt-3">
          <PublicDateFilter
            label={selectedSort === "views" ? "Thời gian tính lượt đọc" : selectedSort === "updated" ? "Ngày cập nhật" : "Ngày xuất bản"}
            period={period}
            quickRanges
            onApply={(next) => onApplyFilter({ period: next, timeFrame: "all" })}
          />
        </div>
      </div>
    </section>
  );
};
