"use client";

import React, { useState, useMemo } from "react";
import Link from "next/link";
import { periodLabel } from "@/components/statistics/PublicDateFilter";
import { useSearchParams, useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { storyService, storyKeys } from "@/features/stories";
import { useAllCategories } from "@/features/categories";
import { useTags } from "@/features/tags";
import { useAuth } from "@/lib/context/AuthContext";
import { useFollowStatusBatch, useToggleFollow } from "@/features/follows";
import { useLoginHref } from "@/lib/hooks/useLoginHref";
import { toast } from "@/lib/toast";
import type { FilteredStoryItem, StoryViewTimeFrame } from "@/features/stories";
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
import {
  readStoryCatalogFilters,
  storyCatalogHref,
  type StoryCatalogSelection,
} from "./storyCatalogFilters";

function StoryCatalogPagination({
  currentPage,
  totalPages,
  onPageChange,
}: {
  currentPage: number;
  totalPages: number;
  onPageChange: (page: number) => void;
}) {
  if (totalPages <= 1) return null;
  return (
    <div className="flex flex-wrap items-center justify-center gap-1.5 pt-6 pb-4">
      <button
        type="button"
        disabled={currentPage <= 1}
        onClick={() => onPageChange(currentPage - 1)}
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
              onClick={() => onPageChange(pNum)}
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
        onClick={() => onPageChange(currentPage + 1)}
        className="px-3 py-1.5 rounded-lg border border-zinc-200 bg-white text-xs sm:text-sm font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
      >
        Sau
      </button>
    </div>
  );
}

function StoryCatalogNotice({
  needsLogin,
  isError,
  loginHref,
  onRetry,
}: {
  needsLogin: boolean;
  isError: boolean;
  loginHref: string;
  onRetry: () => void;
}) {
  return (
    <div className="rounded-2xl border border-stone-200 bg-white px-5 py-12 text-center">
      <BookIcon className="mx-auto mb-4 size-8 text-emerald-800" />
      <h2 className="text-xl font-bold">
        {needsLogin
          ? "Đăng nhập để xem gợi ý riêng"
          : isError
            ? "Chưa tải được danh sách truyện"
            : "Bạn thích đọc truyện gì?"}
      </h2>
      <p className="mx-auto my-4 max-w-sm text-sm text-stone-600">
        {needsLogin
          ? "Tìm truyện mới dựa trên những thể loại và tác giả bạn yêu thích."
          : isError
            ? "Vui lòng thử tải lại."
            : "Hãy đọc hoặc theo dõi một truyện yêu thích để nhận gợi ý tại đây."}
      </p>
      {isError && !needsLogin ? (
        <button
          className="font-semibold text-emerald-800 underline"
          onClick={onRetry}
        >
          Thử lại
        </button>
      ) : (
        <Link
          href={needsLogin ? loginHref : "/truyen"}
          className="inline-block rounded-xl bg-[#0d5c46] px-6 py-3 text-sm font-semibold text-white"
        >
          {needsLogin ? "Đăng nhập" : "Khám phá kho truyện"}
        </Link>
      )}
    </div>
  );
}

function usePublicStoryCatalog() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const { isAuthenticated, user, isLoading: checkingSession } = useAuth();
  const {
    forYou,
    search: urlSearch,
    genre: selectedGenre,
    tag: selectedTag,
    progressState: selectedProgress,
    sortBy: selectedSort,
    timeFrame: selectedTimeFrame,
    period,
    page: currentPage,
  } = readStoryCatalogFilters(searchParams);

  const [searchInput, setSearchInput] = useState(urlSearch);
  const [widgetTimeFrame, setWidgetTimeFrame] =
    useState<StoryViewTimeFrame>("week");
  const [previousSearch, setPreviousSearch] = useState(urlSearch);
  if (previousSearch !== urlSearch) {
    setPreviousSearch(urlSearch);
    setSearchInput(urlSearch);
  }

  const progressStates = PROGRESS_OPTIONS.map(({ value }) => value).filter(
    (value) => selectedProgress.split(",").includes(value),
  );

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
      ...(forYou
        ? ["stories", "recommendations", user?._id, "catalog"]
        : storyKeys.filtered()),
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
      const res = await storyService.getStories(
        {
          startDate: period.startDate,
          endDate: period.endDate,
          search: urlSearch || undefined,
          genre: selectedGenre || undefined,
          tag: selectedTag || undefined,
          progressState: progressStates.length ? progressStates : undefined,
          sortBy: selectedSort,
          timeFrame: selectedSort === "views" ? selectedTimeFrame : "all",
          page: currentPage,
          limit: 10,
        },
        forYou,
      );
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

  const handleApplyFilter = (overrides?: Partial<StoryCatalogSelection>) => {
    router.push(
      storyCatalogHref(
        {
          forYou,
          search: searchInput,
          genre: selectedGenre,
          tag: selectedTag,
          progressState: selectedProgress,
          sortBy: selectedSort,
          timeFrame: selectedTimeFrame,
          period,
          page: 1,
        },
        overrides,
      ),
    );
  };

  const needsLogin = forYou && !checkingSession && !isAuthenticated;
  const needsHistory = forYou && storiesResponse?.personalized === false;
  const hasFilters = Boolean(
    urlSearch ||
    selectedGenre ||
    selectedTag ||
    selectedProgress ||
    period.startDate ||
    period.endDate,
  );
  const storiesList = storiesResponse?.items || [];
  const pagination = storiesResponse?.pagination;
  const totalItems = pagination?.totalItems ?? 0;
  const totalPages = pagination?.totalPages ?? 1;

  const loginHref = useLoginHref();
  const storyIds = useMemo(
    () => (storiesResponse?.items ?? []).map((story) => story._id),
    [storiesResponse],
  );
  const { data: followStatusMap } = useFollowStatusBatch(
    "STORY",
    storyIds,
    isAuthenticated,
  );
  const {
    mutate: toggleFollow,
    isPending: isTogglePending,
    variables,
  } = useToggleFollow();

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
      const tfFound = VIEW_TIMEFRAME_OPTIONS.find(
        (t) => t.value === selectedTimeFrame,
      );
      if (tfFound) return `${baseLabel} • ${tfFound.label}`;
    }
    return baseLabel;
  }, [selectedSort, selectedTimeFrame]);

  return {
    forYou,
    searchInput,
    setSearchInput,
    selectedGenre,
    selectedProgress,
    selectedSort,
    period,
    genresData,
    selectedTag,
    tagsData,
    isLoadingTags,
    handleApplyFilter,
    needsLogin,
    needsHistory,
    isError,
    storiesResponse,
    totalItems,
    currentSortName,
    hasFilters,
    refetch,
    loginHref,
    isLoadingStories,
    checkingSession,
    storiesList,
    router,
    followStatusMap,
    isTogglePending,
    variables,
    handleToggleBookmark,
    selectedTimeFrame,
    currentPage,
    totalPages,
    topViewsData,
    isLoadingTopViews,
    widgetTimeFrame,
    setWidgetTimeFrame,
  };
}

function StoryCatalogSummary({
  catalog,
}: {
  catalog: ReturnType<typeof usePublicStoryCatalog>;
}) {
  const {
    needsLogin,
    needsHistory,
    isError,
    storiesResponse,
    totalItems,
    currentSortName,
    period,
    hasFilters,
    handleApplyFilter,
  } = catalog;
  return (
    <>
      {" "}
      {!needsLogin && !needsHistory && !isError && storiesResponse && (
        <div
          className="mb-4 flex flex-wrap items-center justify-between gap-2 text-sm text-stone-600"
          aria-live="polite"
        >
          <span>
            <strong className="text-stone-900">
              {formatNumber(totalItems)} truyện
            </strong>{" "}
            · {currentSortName}
            {period.startDate && ` · ${periodLabel(period)}`}
          </span>
          {hasFilters && (
            <button
              className="font-medium text-emerald-800 hover:underline"
              onClick={() =>
                handleApplyFilter({
                  search: "",
                  genre: "",
                  tag: "",
                  progressState: "",
                  period: {},
                  timeFrame: "all",
                })
              }
            >
              Xóa bộ lọc
            </button>
          )}
        </div>
      )}
    </>
  );
}

function StoryCatalogEmpty({
  catalog,
}: {
  catalog: ReturnType<typeof usePublicStoryCatalog>;
}) {
  const { forYou, hasFilters, setSearchInput, router } = catalog;
  return (
    <div className="bg-white rounded-2xl border border-zinc-200/80 p-12 text-center shadow-xs">
      <div className="w-16 h-16 mx-auto mb-4 bg-emerald-50 text-emerald-700 rounded-full flex items-center justify-center">
        <BookIcon className="w-8 h-8" />
      </div>
      <h3 className="text-base font-semibold text-zinc-800 mb-1">
        Không tìm thấy truyện phù hợp
      </h3>
      <p className="text-xs sm:text-sm text-zinc-500 max-w-md mx-auto mb-5">
        {forYou && !hasFilters
          ? "Hãy khám phá thêm truyện hoặc theo dõi tác giả bạn thích."
          : "Hãy thử thay đổi từ khóa tìm kiếm hoặc bỏ bớt bộ lọc."}
      </p>
      <button
        type="button"
        onClick={() => {
          setSearchInput("");
          router.push(
            forYou && hasFilters ? "/truyen?view=for-you" : "/truyen",
          );
        }}
        className="px-4 py-2 bg-zinc-900 hover:bg-zinc-800 text-white text-xs sm:text-sm rounded-xl font-medium transition-colors cursor-pointer"
      >
        {forYou && !hasFilters ? "Xem tất cả truyện" : "Xóa tất cả bộ lọc"}
      </button>
    </div>
  );
}

export const PublicStoriesListView: React.FC = () => {
  const catalog = usePublicStoryCatalog();
  const [now, setNow] = useState(Date.now);
  React.useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const {
    forYou,
    searchInput,
    setSearchInput,
    selectedGenre,
    selectedProgress,
    selectedSort,
    period,
    genresData,
    selectedTag,
    tagsData,
    isLoadingTags,
    handleApplyFilter,
    needsLogin,
    needsHistory,
    isError,
    refetch,
    loginHref,
    isLoadingStories,
    checkingSession,
    storiesList,
    followStatusMap,
    isTogglePending,
    variables,
    handleToggleBookmark,
    selectedTimeFrame,
    currentPage,
    totalPages,
    topViewsData,
    isLoadingTopViews,
    widgetTimeFrame,
    setWidgetTimeFrame,
  } = catalog;

  return (
    <div className="min-h-screen bg-paper py-5 sm:py-8">
      <div className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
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

        <StoryCatalogSummary catalog={catalog} />

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="min-w-0 lg:col-span-8 space-y-4">
            {needsLogin || needsHistory || isError ? (
              <StoryCatalogNotice
                needsLogin={needsLogin}
                isError={isError}
                loginHref={loginHref}
                onRetry={() => void refetch()}
              />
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
              <StoryCatalogEmpty catalog={catalog} />
            ) : (
              storiesList.map((story) => (
                <StoryListItemCard
                  key={story._id}
                  story={story}
                  now={now}
                  activeTimeFrame={
                    selectedSort === "views" ? selectedTimeFrame : "all"
                  }
                  isFollowing={Boolean(followStatusMap?.[story._id])}
                  isFollowPending={
                    isTogglePending && variables?.targetId === story._id
                  }
                  onToggleBookmark={() => handleToggleBookmark(story)}
                  onSelectTag={(tag) => handleApplyFilter({ tag })}
                />
              ))
            )}

            <StoryCatalogPagination
              currentPage={currentPage}
              totalPages={totalPages}
              onPageChange={(page) => handleApplyFilter({ page })}
            />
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
