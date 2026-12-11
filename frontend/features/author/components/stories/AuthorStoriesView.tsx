"use client";

import React, { useState, useRef } from "react";
import { DateRangeToolbar, useDateRange, exportStatisticsData } from "@/components/statistics";
import { toast } from "@/lib/toast";
import { StoryPagination } from "@/features/admin/components/stories/StoryPagination";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useMyStories,
  useMyStoryCounts,
  storyService,
  useUpdateStory,
  MyStorySortOption,
  StoryItem,
  StoryStatus,
  StoryVisibility,
} from "@/features/stories";
import {
  StoryStatsCards,
  StoryFilterBar,
  StoryCardItem,
  StoryViewsAnalyticsModal,
} from "./index";

function useAuthorStoriesViewState() {
  const router = useRouter();
  const dateRange = useDateRange();
  const [exporting, setExporting] = useState(false);
  const exportLock = useRef(false);
  const [page, setPage] = useState(1);

  // Filters & Search
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | StoryStatus>("ALL");
  const [visibilityFilter, setVisibilityFilter] = useState<"ALL" | StoryVisibility>("ALL");
  const [sortBy, setSortBy] = useState<MyStorySortOption>("updatedAt");
  const [analyticsStory, setAnalyticsStory] = useState<StoryItem | null>(null);
  const resetPage = () => setPage(1);
  const dateFilters: typeof dateRange = {
    ...dateRange,
    setMode: (mode: Parameters<typeof dateRange.setMode>[0]) => { resetPage(); dateRange.setMode(mode); },
    setValue: (value) => { resetPage(); dateRange.setValue(value); },
    setEndValue: (value) => { resetPage(); dateRange.setEndValue(value); },
  };
  const params = { ...dateRange.range, page, limit: 10, status: statusFilter === "ALL" ? undefined : statusFilter, visibility: visibilityFilter === "ALL" ? undefined : visibilityFilter, search: search.trim() || undefined, sortBy };

  // Fetch stories using TanStack Query Hook
  const {
    data: storiesData,
    isLoading,
    isFetching,
    isError,
    error,
    refetch,
  } = useMyStories(params);

  // Fetch all stories for status counts overview
  const countsQuery = useMyStoryCounts(dateRange.range);

  const stories = storiesData?.items || [];
  const counts = countsQuery.data;

  // Filter visibility client-side if needed
  const filteredStories = stories;

  // Compute status counts from all stories (khớp filter phía API:
  // truyện đã xuất bản vẫn có thể có bản chỉnh sửa chờ duyệt / bị từ chối)
  const statusCounts = { ALL: counts?.all ?? 0, PUBLISHED: counts?.published ?? 0, PENDING_REVIEW: counts?.pending ?? 0, DRAFT: counts?.draft ?? 0, REJECTED: counts?.rejected ?? 0 };
  async function exportAll(format: "xlsx" | "csv" = "xlsx") {
    if (exportLock.current || isFetching || countsQuery.isFetching || !counts || !dateRange.isValid) return;
    exportLock.current = true; setExporting(true);
    try {
      const items: StoryItem[] = [];
      for (let next = 1; ; next++) {
        const response = await storyService.getMyStories({ ...params, page: next, limit: 100 });
        items.push(...response.data.items);
        if (next >= response.data.pagination.totalPages) break;
      }
      await exportStatisticsData({ filename: "author-stories", range: dateRange.range, notes: ["Story cohort: createdAt in selected Vietnam dates; statuses and chapter/view totals are current snapshots. Selected-period views apply to this cohort.", `Filters: ${JSON.stringify(params)}`], sheets: [
        { name: "Summary", columns: ["Metric", "Value"], rows: [["Matching records", items.length], ...Object.entries(counts).map(([key, value]) => [key, value])] },
        { name: "Stories", columns: ["ID", "Title", "Status", "Visibility", "Created at", "Current views", "Current chapters"], rows: items.map(s => [s._id, s.title, s.status, s.visibility, s.createdAt, s.stats?.viewCount ?? 0, s.stats?.chapterCount ?? 0]) },
      ] }, format);
    } catch (error) { toast.error(error instanceof Error ? error.message : "Không thể xuất Excel"); }
    finally { exportLock.current = false; setExporting(false); }
  }

  // Mutation for submitting review from list
  const updateStoryMutation = useUpdateStory();

  // Handlers
  const handleOpenCreateModal = () => {
    router.push("/tac-gia/tac-pham/them-moi");
  };

  const handleOpenEditModal = (story: StoryItem) => {
    const slug = story.slug || story._id || story.id;
    if (slug) {
      router.push(`/tac-gia/tac-pham/chinh-sua/${slug}`);
    }
  };

  const handleSubmitReview = (story: StoryItem) => {
    const id = story._id || story.id;
    if (id) {
      updateStoryMutation.mutate({ id, payload: {}, action: "SUBMIT" });
    }
  };

  const handleResetFilters = () => {
    resetPage();
    setSearch("");
    setStatusFilter("ALL");
    setVisibilityFilter("ALL");
    setSortBy("updatedAt");
  };


 return { dateRange, exporting, page, setPage, search, setSearch, statusFilter, setStatusFilter, visibilityFilter, setVisibilityFilter, sortBy, setSortBy, analyticsStory, setAnalyticsStory, resetPage, dateFilters, storiesData, isLoading, isFetching, isError, error, refetch, countsQuery, counts, filteredStories, statusCounts, exportAll, updateStoryMutation, handleOpenCreateModal, handleOpenEditModal, handleSubmitReview, handleResetFilters };
}

export function AuthorStoriesView() {
 const view = useAuthorStoriesViewState();
 const { dateRange, exporting, page, setPage, search, setSearch, statusFilter, setStatusFilter, visibilityFilter, setVisibilityFilter, sortBy, setSortBy, analyticsStory, setAnalyticsStory, resetPage, dateFilters, storiesData, isLoading, isFetching, isError, error, refetch, countsQuery, counts, filteredStories, statusCounts, exportAll, updateStoryMutation, handleOpenCreateModal, handleOpenEditModal, handleSubmitReview, handleResetFilters } = view;
 return (
    <div className="w-full px-4 sm:px-6 lg:px-8 py-6 sm:py-8 max-w-7xl mx-auto">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-zinc-900 tracking-tight flex items-center gap-2">
            <svg className="w-6 h-6 text-sky-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.746 0 3.332.477 4.5 1.253v13C19.832 18.477 18.246 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
            </svg>
            Quản lý tác phẩm
          </h1>
          <p className="text-xs sm:text-sm text-zinc-500 mt-1">
            Không gian sáng tác, theo dõi tương tác độc giả và quản lý danh sách tiểu thuyết của bạn.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <Link
            href="/tac-gia/dang-ky"
            className="self-start sm:self-auto inline-flex items-center gap-1.5 text-xs text-sky-600 hover:text-sky-700 bg-sky-50 hover:bg-sky-100 px-3 py-2 rounded-lg transition font-medium"
          >
            <svg className="w-3.5 h-3.5 text-sky-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
            </svg>
            <span>Hồ sơ tác giả</span>
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
            </svg>
          </Link>

          <Link
            href="/tac-gia/tac-pham/them-moi"
            className="inline-flex items-center gap-1.5 text-xs sm:text-sm text-white bg-sky-600 hover:bg-sky-700 px-4 py-2 rounded-lg transition font-semibold shadow-xs"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
            </svg>
            <span>Viết truyện mới</span>
          </Link>
        </div>
      </div>

      {/* Overview Statistics Cards */}
      <DateRangeToolbar dateRange={dateFilters} onExport={(format) => void exportAll(format)} exporting={exporting} exportDisabled={isFetching || countsQuery.isFetching || isError || countsQuery.isError || !counts} />
      <fieldset disabled={exporting} className="min-w-0">
      <p className="my-3 text-xs text-zinc-500">Lọc theo ngày tạo truyện. Trạng thái và số chương là số liệu hiện tại của nhóm truyện trong kỳ.</p>
      {countsQuery.isPending ? <p role="status">Đang tải thống kê...</p> : countsQuery.isError ? <p role="alert">Không thể tải thống kê.</p> : <StoryStatsCards counts={counts} />}

      {/* Filter and Search Bar */}
      <StoryFilterBar
        search={search}
        onSearchChange={(value) => { resetPage(); setSearch(value); }}
        statusFilter={statusFilter}
        onStatusFilterChange={(value) => { resetPage(); setStatusFilter(value); }}
        visibilityFilter={visibilityFilter}
        onVisibilityFilterChange={(value) => { resetPage(); setVisibilityFilter(value); }}
        sortBy={sortBy}
        onSortByChange={(value) => { resetPage(); setSortBy(value); }}
        statusCounts={statusCounts}
        onOpenCreateModal={handleOpenCreateModal}
      />

      {/* Story List / States */}
      {isFetching && filteredStories.length > 0 && <p role="status" className="text-xs text-zinc-600">Đang cập nhật danh sách tác phẩm…</p>}
      {isError && storiesData && <p role="alert" className="text-sm text-red-600">Chưa cập nhật được danh sách tác phẩm. <button type="button" className="underline" onClick={() => void refetch()}>Thử lại</button></p>}
      {isLoading || (isFetching && filteredStories.length === 0) ? (
        <div className="space-y-3" role="status" aria-label="Đang tải danh sách tác phẩm">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="bg-white rounded-xl border border-zinc-200 p-5 flex flex-col md:flex-row gap-5 animate-pulse"
            >
              <div className="w-full md:w-32 h-44 bg-zinc-200 rounded-lg shrink-0" />
              <div className="flex-1 space-y-3">
                <div className="h-4 bg-zinc-200 rounded w-1/4" />
                <div className="h-6 bg-zinc-200 rounded w-1/2" />
                <div className="h-3 bg-zinc-200 rounded w-3/4" />
                <div className="h-3 bg-zinc-200 rounded w-1/3" />
              </div>
            </div>
          ))}
        </div>
      ) : isError && !storiesData ? (
        <div className="bg-white rounded-xl border border-red-200 p-8 text-center">
          <p className="text-sm font-semibold text-red-600">
             {error?.message || "Không thể tải danh sách tác phẩm"}
          </p>
          <button
            type="button"
            onClick={() => refetch()}
            className="mt-3 px-3.5 py-1.5 bg-zinc-100 hover:bg-zinc-200 text-zinc-800 rounded-md text-xs font-semibold cursor-pointer"
          >
            Thử lại
          </button>
        </div>
      ) : filteredStories.length > 0 ? (
        <div className="space-y-3 sm:space-y-4">
          {filteredStories.map((story) => (
            <StoryCardItem
              key={story._id || story.id}
              story={story}
              onEdit={handleOpenEditModal}
              onViewStats={setAnalyticsStory}
              onSubmitReview={handleSubmitReview}
              isSubmittingReview={updateStoryMutation.isPending}
            />
          ))}
        </div>
      ) : (
        /* Empty State */
        <div className="bg-white rounded-xl border border-zinc-200 p-10 sm:p-12 text-center flex flex-col items-center justify-center">
          <div className="w-12 h-12 rounded-xl bg-zinc-100 flex items-center justify-center text-zinc-400 mb-3">
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.746 0 3.332.477 4.5 1.253v13C19.832 18.477 18.246 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
            </svg>
          </div>
          <h3 className="text-sm sm:text-base font-bold text-zinc-900">
            Không tìm thấy tác phẩm phù hợp
          </h3>
          <p className="text-xs sm:text-sm text-zinc-500 mt-1 max-w-sm">
            {statusCounts.ALL === 0
              ? "Bạn chưa có tác phẩm nào. Hãy bắt đầu sáng tác tác phẩm đầu tiên của bạn!"
              : "Không có truyện nào thỏa mãn từ khóa tìm kiếm hoặc bộ lọc hiện tại của bạn."}
          </p>
          <div className="mt-4 flex items-center gap-2.5">
            {statusCounts.ALL > 0 && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="px-3.5 py-1.5 bg-zinc-100 hover:bg-zinc-200 text-zinc-700 rounded-md text-xs font-semibold transition cursor-pointer"
              >
                Đặt lại bộ lọc
              </button>
            )}
            <button
              type="button"
              onClick={handleOpenCreateModal}
              className="px-3.5 py-1.5 bg-sky-600 hover:bg-sky-700 text-white rounded-md text-xs font-semibold transition cursor-pointer shadow-xs"
            >
              + Thêm tác phẩm mới
            </button>
          </div>
        </div>
      )}

      <StoryPagination page={page} totalPages={storiesData?.pagination.totalPages ?? 1} onPageChange={setPage} />
      </fieldset>
      {/* Modal thống kê lượt đọc theo ngày của từng tác phẩm */}
      <StoryViewsAnalyticsModal
        story={analyticsStory}
        range={dateRange.range}
        isOpen={Boolean(analyticsStory)}
        onClose={() => setAnalyticsStory(null)}
      />
    </div>
  );
}
