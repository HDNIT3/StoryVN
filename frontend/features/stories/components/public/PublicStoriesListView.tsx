"use client";

import React, { useState, useMemo } from "react";
import Link from "next/link";
import { periodLabel, type PublicPeriod } from "@/components/statistics/PublicDateFilter";
import { useSearchParams, useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { storyService, storyKeys } from "@/features/stories";
import { useAllCategories } from "@/features/categories";
import { useTags } from "@/features/tags";
import { useAuth } from "@/lib/context/AuthContext";
import { useFollowStatusBatch, useToggleFollow } from "@/features/follows";
import { useLoginHref } from "@/lib/hooks/useLoginHref";
import { toast } from "@/lib/toast";
import type {
  FilteredStoryItem,
  StorySortOption,
  StoryViewTimeFrame,
} from "@/features/stories";
import {
  StoryFilterBar,
  PROGRESS_OPTIONS,
  SORT_OPTIONS,
  VIEW_TIMEFRAME_OPTIONS,
} from "./StoryFilterBar";
import { StoryListItemCard } from "./StoryListItemCard";
import { TopViewsWidget } from "./TopViewsWidget";
import { BookIcon } from "./StoryIcons";
import { formatNumber } from "./StoryDateUtils";

export const PublicStoriesListView: React.FC = () => {
  const router = useRouter();
  const searchParams = useSearchParams();

  const { isAuthenticated, user, isLoading: checkingSession } = useAuth();
  const forYou = searchParams.get("view") === "for-you";
  const urlSearch = searchParams.get("search") || "";
  const selectedGenre = searchParams.get("genre") || "";
  const selectedTag = searchParams.get("tag") || "";
  const selectedProgress = searchParams.get("progressState") || "";
  const selectedSort = forYou ? "published" : (searchParams.get("sortBy") as StorySortOption) || "published";
  const selectedTimeFrame = (searchParams.get("timeFrame") as StoryViewTimeFrame) || "all";
  const mode = searchParams.get("dateMode");
  const period: PublicPeriod = {
    startDate: searchParams.get("startDate") || undefined,
    endDate: searchParams.get("endDate") || undefined,
    mode: mode === "day" || mode === "week" || mode === "month" || mode === "year" ? mode : undefined,
  };
  const currentPage = parseInt(searchParams.get("page") || "1", 10) || 1;

  const [searchInput, setSearchInput] = useState(urlSearch);
  const [widgetTimeFrame, setWidgetTimeFrame] = useState<StoryViewTimeFrame>("week");
  const [previousSearch, setPreviousSearch] = useState(urlSearch);
  if (previousSearch !== urlSearch) {
    setPreviousSearch(urlSearch);
    setSearchInput(urlSearch);
  }

  const progressStates = PROGRESS_OPTIONS
    .map(({ value }) => value)
    .filter((value) => selectedProgress.split(",").includes(value));

  const { data: genresData = [] } = useAllCategories();
  const { data: tagsData, isLoading: isLoadingTags } = useTags({
    all: true,
    isActive: true,
    sortBy: "name",
    sortOrder: "asc",
  });

  const {
    data: storiesResponse,
    isLoading: isLoadingStories,
    isError,
    refetch,
  } = useQuery({
    enabled: !forYou || (isAuthenticated && Boolean(user?._id)),
    queryKey: [
      ...(forYou ? ["stories", "recommendations", user?._id, "catalog"] : storyKeys.filtered()),
      {
        startDate: period.startDate,
        endDate: period.endDate,
        search: urlSearch,
        genre: selectedGenre,
        tag: selectedTag,
        progressState: selectedProgress,
        sortBy: selectedSort,
        timeFrame: selectedSort === "views" ? selectedTimeFrame : "all",
        page: currentPage,
        limit: 10,
      },
    ],
    queryFn: async () => {
      const res = await storyService.getStories({
        startDate: period.startDate,
        endDate: period.endDate,
        search: urlSearch || undefined,
        genre: selectedGenre || undefined,
        tag: selectedTag || undefined,
        progressState: progressStates.length ? progressStates : undefined,
        sortBy: forYou ? undefined : selectedSort,
        timeFrame: selectedSort === "views" ? selectedTimeFrame : "all",
        page: currentPage,
        limit: 10,
      }, forYou);
      return res.data;
    },
  });

  const { data: topViewsData, isLoading: isLoadingTopViews } = useQuery({
    queryKey: storyKeys.topViews(6, widgetTimeFrame),
    queryFn: async () => {
      const res = await storyService.getTopViews(6, widgetTimeFrame);
      return res.data || [];
    },
    staleTime: 5 * 60 * 1000,
  });

  const handleApplyFilter = (overrideParams?: {
    forYou?: boolean;
    period?: PublicPeriod;
    search?: string;
    genre?: string;
    tag?: string;
    progressState?: string;
    sortBy?: StorySortOption;
    timeFrame?: StoryViewTimeFrame;
    page?: number;
  }) => {
    const personal = overrideParams?.forYou ?? forYou;
    const qSearch = overrideParams?.search !== undefined ? overrideParams.search : searchInput;
    const qGenre = overrideParams?.genre !== undefined ? overrideParams.genre : selectedGenre;
    const qTag = overrideParams?.tag ?? selectedTag;
    const qProgress = overrideParams?.progressState !== undefined ? overrideParams.progressState : selectedProgress;
    const qSort = overrideParams?.sortBy !== undefined ? overrideParams.sortBy : selectedSort;
    const qTimeFrame =
      overrideParams?.timeFrame !== undefined ? overrideParams.timeFrame : selectedTimeFrame;
    const qPage = overrideParams?.page !== undefined ? overrideParams.page : 1;


    const params = new URLSearchParams();
    const dates = overrideParams?.period ?? period;
    if (dates.startDate && dates.endDate) {
      params.set("startDate", dates.startDate);
      params.set("endDate", dates.endDate);
      if (dates.mode) params.set("dateMode", dates.mode);
    }
    if (personal) params.set("view", "for-you");
    if (qSearch.trim()) params.set("search", qSearch.trim());
    if (qGenre) params.set("genre", qGenre);
    if (qTag) params.set("tag", qTag);
    if (qProgress) params.set("progressState", qProgress);
    if (!personal && qSort) params.set("sortBy", qSort);
    if (!dates.startDate && !personal && qSort === "views" && qTimeFrame && qTimeFrame !== "all") {
      params.set("timeFrame", qTimeFrame);
    }
    if (qPage > 1) params.set("page", qPage.toString());

    const qs = params.toString();
    router.push(qs ? `/truyen?${qs}` : "/truyen");
  };

  const needsLogin = forYou && !checkingSession && !isAuthenticated;
  const needsHistory = forYou && storiesResponse?.personalized === false;
  const hasFilters = Boolean(urlSearch || selectedGenre || selectedTag || selectedProgress || period.startDate || period.endDate);
  const storiesList = storiesResponse?.items || [];
  const pagination = storiesResponse?.pagination;
  const totalItems = pagination?.totalItems ?? 0;
  const totalPages = pagination?.totalPages ?? 1;

  const loginHref = useLoginHref();
  const storyIds = useMemo(
    () => (storiesResponse?.items ?? []).map((story) => story._id),
    [storiesResponse]
  );
  const { data: followStatusMap } = useFollowStatusBatch("STORY", storyIds, isAuthenticated);
  const { mutate: toggleFollow, isPending: isTogglePending, variables } = useToggleFollow();

  const handleToggleBookmark = (story: FilteredStoryItem) => {
    if (!isAuthenticated) {
      toast.info("Vui lòng đăng nhập để lưu truyện vào tủ truyện!");
      router.push(loginHref);
      return;
    }
    toggleFollow({ targetType: "STORY", targetId: story._id });
  };

  const currentSortName = useMemo(() => {
    const found = SORT_OPTIONS.find((s) => s.value === selectedSort);
    const baseLabel = found ? found.label : "Mới xuất bản";
    if (selectedSort === "views" && selectedTimeFrame !== "all") {
      const tfFound = VIEW_TIMEFRAME_OPTIONS.find((t) => t.value === selectedTimeFrame);
      if (tfFound) return `${baseLabel} • ${tfFound.label}`;
    }
    return baseLabel;
  }, [selectedSort, selectedTimeFrame]);

  return (
    <div className="min-h-screen bg-paper py-5 sm:py-8">
      <div className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <nav className="flex items-center gap-2 text-xs sm:text-sm text-zinc-500 mb-4 sm:mb-6 select-none">
          <Link href="/" className="hover:text-emerald-700 transition-colors">
            Trang chủ
          </Link>
          <span className="text-zinc-300">›</span>
          <span aria-current="page">Kho truyện</span>
        </nav>

        <StoryFilterBar
          forYou={forYou}
          onChangeView={(value) => handleApplyFilter({ forYou: value })}
          searchInput={searchInput}
          setSearchInput={setSearchInput}
          selectedGenre={selectedGenre}
          selectedProgress={selectedProgress}
          selectedSort={selectedSort}
          period={period}
          genresData={genresData}
          selectedTag={selectedTag}
          tags={tagsData?.items ?? []}
          isLoadingTags={isLoadingTags}
          onApplyFilter={handleApplyFilter}
        />

        {!needsLogin && !needsHistory && !isError && storiesResponse && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 text-sm text-stone-600" aria-live="polite">
            <span><strong className="text-stone-900">{formatNumber(totalItems)} truyện</strong> · {forYou ? "Phù hợp nhất" : currentSortName}{period.startDate && ` · ${periodLabel(period)}`}</span>
            {hasFilters && (
              <button className="font-medium text-emerald-800 hover:underline" onClick={() => handleApplyFilter({ search: "", genre: "", tag: "", progressState: "", period: {}, timeFrame: "all" })}>Xóa bộ lọc</button>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="min-w-0 lg:col-span-8 space-y-4">
            {needsLogin || needsHistory || isError ? (
              <div className="rounded-2xl border border-stone-200 bg-white px-5 py-12 text-center">
                <BookIcon className="mx-auto mb-4 size-8 text-emerald-800" />
                <h2 className="text-xl font-bold">
                  {needsLogin ? "Đăng nhập để xem gợi ý riêng" : isError ? "Chưa tải được danh sách truyện" : "Bạn thích đọc truyện gì?"}
                </h2>
                <p className="mx-auto my-4 max-w-sm text-sm text-stone-600">
                  {needsLogin ? "Tìm truyện mới dựa trên những thể loại và tác giả bạn yêu thích." : isError ? "Vui lòng thử tải lại." : "Hãy đọc hoặc theo dõi một truyện yêu thích để nhận gợi ý tại đây."}
                </p>
                {isError && !needsLogin ? (
                  <button className="font-semibold text-emerald-800 underline" onClick={() => void refetch()}>Thử lại</button>
                ) : (
                  <Link href={needsLogin ? loginHref : "/truyen"} className="inline-block rounded-xl bg-[#0d5c46] px-6 py-3 text-sm font-semibold text-white">
                    {needsLogin ? "Đăng nhập" : "Khám phá kho truyện"}
                  </Link>
                )}
              </div>
            ) : isLoadingStories || (forYou && checkingSession) ? (
              <div className="space-y-4">
                {[1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="bg-white rounded-2xl border border-zinc-200/80 p-5 flex gap-4 animate-pulse"
                  >
                    <div className="w-28 sm:w-32 h-36 sm:h-44 bg-zinc-200 rounded-xl shrink-0" />
                    <div className="flex-1 space-y-3 py-2">
                      <div className="h-5 bg-zinc-200 rounded w-3/4" />
                      <div className="h-4 bg-zinc-100 rounded w-1/2" />
                      <div className="h-4 bg-zinc-100 rounded w-1/3" />
                      <div className="h-10 bg-zinc-100 rounded w-full mt-4" />
                    </div>
                  </div>
                ))}
              </div>
            ) : storiesList.length === 0 ? (
              <div className="bg-white rounded-2xl border border-zinc-200/80 p-12 text-center shadow-xs">
                <div className="w-16 h-16 mx-auto mb-4 bg-emerald-50 text-emerald-700 rounded-full flex items-center justify-center">
                  <BookIcon className="w-8 h-8" />
                </div>
                <h3 className="text-base font-semibold text-zinc-800 mb-1">
                  Không tìm thấy truyện phù hợp
                </h3>
                <p className="text-xs sm:text-sm text-zinc-500 max-w-md mx-auto mb-5">
                  {forYou && !hasFilters ? "Hãy khám phá thêm truyện hoặc theo dõi tác giả bạn thích." : "Hãy thử thay đổi từ khóa tìm kiếm hoặc bỏ bớt bộ lọc."}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput("");
                    router.push(forYou && hasFilters ? "/truyen?view=for-you" : "/truyen");
                  }}
                  className="px-4 py-2 bg-zinc-900 hover:bg-zinc-800 text-white text-xs sm:text-sm rounded-xl font-medium transition-colors cursor-pointer"
                >
                  {forYou && !hasFilters ? "Xem tất cả truyện" : "Xóa tất cả bộ lọc"}
                </button>
              </div>
            ) : (
              storiesList.map((story) => (
                <StoryListItemCard
                  key={story._id}
                  story={story}
                  activeTimeFrame={selectedSort === "views" ? selectedTimeFrame : "all"}
                  isFollowing={Boolean(followStatusMap?.[story._id])}
                  isFollowPending={isTogglePending && variables?.targetId === story._id}
                  onToggleBookmark={() => handleToggleBookmark(story)}
                  onSelectTag={(tag) => handleApplyFilter({ tag })}
                />
              ))
            )}

            {totalPages > 1 && (
              <div className="flex flex-wrap items-center justify-center gap-1.5 pt-6 pb-4">
                <button
                  type="button"
                  disabled={currentPage <= 1}
                  onClick={() => handleApplyFilter({ page: currentPage - 1 })}
                  className="px-3 py-1.5 rounded-lg border border-zinc-200 bg-white text-xs sm:text-sm font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  Trước
                </button>

                {Array.from({ length: totalPages }).map((_, idx) => {
                  const pNum = idx + 1;
                  if (
                    pNum === 1 ||
                    pNum === totalPages ||
                    (pNum >= currentPage - 1 && pNum <= currentPage + 1)
                  ) {
                    const isActive = pNum === currentPage;
                    return (
                      <button
                        key={pNum}
                        type="button"
                        onClick={() => handleApplyFilter({ page: pNum })}
                        className={`min-w-[34px] h-[34px] flex items-center justify-center rounded-lg text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
                          isActive
                            ? "bg-[#0d5c46] text-white"
                            : "border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
                        }`}
                      >
                        {pNum}
                      </button>
                    );
                  }
                  if (pNum === currentPage - 2 || pNum === currentPage + 2) {
                    return (
                      <span key={pNum} className="px-1 text-zinc-400">
                        ...
                      </span>
                    );
                  }
                  return null;
                })}

                <button
                  type="button"
                  disabled={currentPage >= totalPages}
                  onClick={() => handleApplyFilter({ page: currentPage + 1 })}
                  className="px-3 py-1.5 rounded-lg border border-zinc-200 bg-white text-xs sm:text-sm font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  Sau
                </button>
              </div>
            )}
          </div>

          <div className="min-w-0 lg:col-span-4">
            <TopViewsWidget
              items={topViewsData}
              isLoading={isLoadingTopViews}
              timeFrame={widgetTimeFrame}
              onTimeFrameChange={setWidgetTimeFrame}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
