"use client";

import React, { useState, useMemo } from "react";
import Link from "next/link";
import { ListPagination } from "@/components/ui/ListPagination";
import { getApiErrorMessage } from "@/lib/api";
import { toast } from "@/lib/toast";
import { chapterService } from "@/features/chapters/services/chapter.service";
import { useSearchParams, useRouter } from "next/navigation";
import { useMyStories, StoryItem } from "@/features/stories";
import {
  useStoryChapters,
  useChapterDetail,
  useUpdateChapter,
  useDeleteChapter,
  useReorderChapters,
  useBulkSubmitChapters,
  useBulkWithdrawChapters,
  ChapterItem,
  ChapterStatus,
} from "@/features/chapters";
import { selectedChapterStory, StoryPickerDropdown } from "./StoryPickerDropdown";
import { ChapterReviewNotice } from "./ChapterReviewNotice";
import { AuthorChapterFilterBar } from "./AuthorChapterFilterBar";
import { AuthorChapterTable } from "./AuthorChapterTable";
import { AuthorChapterPreviewModal } from "./AuthorChapterPreviewModal";
import { AuthorChapterReorderModal } from "./AuthorChapterReorderModal";
import { AuthorChapterDeleteModal } from "./AuthorChapterDeleteModal";

function useAuthorChaptersListViewState() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const storyParam = searchParams.get("story");

  const { data: storiesData, isLoading: isLoadingStories, isError: storiesError, refetch: refetchStories } = useMyStories({
    limit: 100,
    sortBy: "updatedAt",
  }, { allPages: true });
  const stories = useMemo(() => storiesData?.items || [], [storiesData]);

  const currentStory = selectedChapterStory(stories, storyParam);
  const selectedStoryId = currentStory?._id || currentStory?.id || "";

  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [searchKeyword, setSearchKeyword] = useState<string>("");

  const [page, setPage] = useState(1);
  const listScope = JSON.stringify([selectedStoryId, statusFilter, searchKeyword]);
  const [previousScope, setPreviousScope] = useState(listScope);

  const {
    data: chaptersData,
    isLoading: isLoadingChapters,
    isError: chaptersError,
    refetch: refetchChapters,
  } = useStoryChapters(
    {
      storyId: selectedStoryId,
      status: statusFilter === "ALL" ? undefined : (statusFilter as ChapterStatus),
      sortBy: "chapterNumber",
      order: "asc",
      page,
      limit: 20,
      search: searchKeyword.trim() || undefined,
    },
    Boolean(selectedStoryId)
  );

  const chapters = useMemo(() => chaptersData?.items || [], [chaptersData]);
  const stats = chaptersData?.stats;

  const filteredChapters = chapters;

  const updateChapterMutation = useUpdateChapter();
  const deleteChapterMutation = useDeleteChapter();
  const reorderChaptersMutation = useReorderChapters();
  const bulkSubmitMutation = useBulkSubmitChapters();
  const bulkWithdrawMutation = useBulkWithdrawChapters();

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  if (previousScope !== listScope) {
    setPreviousScope(listScope);
    setPage(1);
    setSelectedIds([]);
  }
  const onPageChange = (value: number) => { setPage(value); setSelectedIds([]); };
  const [fullChapters, setFullChapters] = useState<ChapterItem[]>([]);
  const [isLoadingFullList, setLoadingFullList] = useState(false);
  const loadFullList = async () => {
    const response = await chapterService.getChapters({ storyId: selectedStoryId, sortBy: "chapterNumber", order: "asc" });
    return response.data.items;
  };
  const handleOpenDelete = async (chapter: ChapterItem) => {
    setLoadingFullList(true);
    try { setFullChapters(await loadFullList()); setChapterToDelete(chapter); }
    catch (error) { toast.error(getApiErrorMessage(error, "Không thể tải danh sách chương. Vui lòng thử lại.")); }
    finally { setLoadingFullList(false); }
  };

  const submittableChapters = useMemo(() => {
    return filteredChapters.filter(
      (c) =>
        c.status === "PENDING_REVIEW" || c.pendingRevision?.status === "PENDING_REVIEW" || c.status === "DRAFT" ||
        c.status === "REJECTED" ||
        (c.status === "PUBLISHED" &&
          (c.pendingRevision?.status === "DRAFT" || c.pendingRevision?.status === "REJECTED"))
    );
  }, [filteredChapters]);

  const isAllSelected =
    submittableChapters.length > 0 &&
    submittableChapters.every((c) => selectedIds.includes(c._id || c.id || ""));

  const handleToggleSelectAll = () => {
    if (isAllSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(submittableChapters.map((c) => c._id || c.id || ""));
    }
  };

  const handleToggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const selectedChapters = chapters.filter(c => selectedIds.includes(c._id || c.id || ""));
  const canSubmitSelection = currentStory?.status === "PUBLISHED" && selectedChapters.length === selectedIds.length && selectedChapters.length > 0 && selectedChapters.every(c => c.status === "DRAFT" || c.status === "REJECTED" || ["DRAFT", "REJECTED"].includes(c.pendingRevision?.status || ""));
  const canWithdrawSelection = selectedChapters.length === selectedIds.length && selectedChapters.length > 0 && selectedChapters.every(c => c.status === "PENDING_REVIEW" || c.pendingRevision?.status === "PENDING_REVIEW");
  const handleBulkSubmit = async () => {
    if (!canSubmitSelection) return;
    try { await bulkSubmitMutation.mutateAsync(selectedIds); setSelectedIds([]); } catch { /* mutation displays errors */ }
  };
  const handleBulkWithdraw = async () => {
    if (!canWithdrawSelection || !window.confirm("Rút các yêu cầu duyệt đã chọn? Nội dung được giữ lại thành nháp. Các chương sau vẫn chờ và phải đợi các chương trước được duyệt.")) return;
    try { await bulkWithdrawMutation.mutateAsync(selectedIds); setSelectedIds([]); } catch { /* mutation displays errors */ }
  };

  const [previewChapter, setPreviewChapter] = useState<ChapterItem | null>(null);
  const previewChapterId = previewChapter ? (previewChapter._id || previewChapter.id || "") : "";
  const {
    data: previewDetail,
    isLoading: isLoadingPreview,
    isError: isPreviewError,
  } = useChapterDetail(previewChapterId, Boolean(previewChapterId));

  const [chapterToDelete, setChapterToDelete] = useState<ChapterItem | null>(null);

  const [isReorderOpen, setIsReorderOpen] = useState(false);
  const [reorderList, setReorderList] = useState<ChapterItem[]>([]);

  const handleOpenReorder = async () => {
    setLoadingFullList(true);
    try { setReorderList(await loadFullList()); setIsReorderOpen(true); }
    catch (error) { toast.error(getApiErrorMessage(error, "Không thể tải danh sách chương. Vui lòng thử lại.")); }
    finally { setLoadingFullList(false); }
  };

  const handleMoveChapter = (index: number, direction: "up" | "down") => {
    const targetIndex = direction === "up" ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= reorderList.length) return;

    const lastLockedIndex = reorderList.reduce(
      (maxIdx, ch, idx) =>
        ch.status === "PUBLISHED" || ch.status === "HIDDEN" || ch.status === "SCHEDULED" ? idx : maxIdx,
      -1
    );
    if (index <= lastLockedIndex || targetIndex <= lastLockedIndex) return;

    const updated = [...reorderList];
    const temp = updated[index];
    updated[index] = updated[targetIndex];
    updated[targetIndex] = temp;
    setReorderList(updated);
  };

  const handleSaveReorder = async () => {
    if (!selectedStoryId) return;
    const orders = reorderList.map((c, idx) => ({
      chapterId: c._id || c.id || "",
      chapterNumber: idx + 1,
    }));
    await reorderChaptersMutation.mutateAsync({
      storyId: selectedStoryId,
      payload: { orders },
    });
    setIsReorderOpen(false);
  };

  const handleQuickSubmitReview = async (chapter: ChapterItem) => {
    if (currentStory?.status !== "PUBLISHED") return;
    await updateChapterMutation.mutateAsync({
      id: chapter._id || chapter.id || "",
      payload: { action: "SUBMIT" },
    });
  };

  const handleConfirmDelete = async () => {
    if (!chapterToDelete) return;
    await deleteChapterMutation.mutateAsync(chapterToDelete._id || chapterToDelete.id || "");
    setChapterToDelete(null);
  };


 return { page, onPageChange, fullChapters, handleOpenDelete, isLoadingFullList, router, storiesData, isLoadingStories, storiesError, refetchStories, stories, currentStory, selectedStoryId, statusFilter, setStatusFilter, searchKeyword, setSearchKeyword, chaptersData, isLoadingChapters, chaptersError, refetchChapters, chapters, stats, filteredChapters, deleteChapterMutation, reorderChaptersMutation, bulkSubmitMutation, bulkWithdrawMutation, selectedIds, setSelectedIds, isAllSelected, handleToggleSelectAll, handleToggleSelect, canSubmitSelection, canWithdrawSelection, handleBulkSubmit, handleBulkWithdraw, previewChapter, setPreviewChapter, previewDetail, isLoadingPreview, isPreviewError, chapterToDelete, setChapterToDelete, isReorderOpen, setIsReorderOpen, reorderList, handleOpenReorder, handleMoveChapter, handleSaveReorder, handleQuickSubmitReview, handleConfirmDelete };
}

export function AuthorChaptersListView() {
 const view = useAuthorChaptersListViewState();
 const { page, onPageChange, fullChapters, handleOpenDelete, isLoadingFullList, router, storiesData, isLoadingStories, storiesError, refetchStories, stories, currentStory, selectedStoryId, statusFilter, setStatusFilter, searchKeyword, setSearchKeyword, chaptersData, isLoadingChapters, chaptersError, refetchChapters, chapters, stats, filteredChapters, deleteChapterMutation, reorderChaptersMutation, bulkSubmitMutation, bulkWithdrawMutation, selectedIds, setSelectedIds, isAllSelected, handleToggleSelectAll, handleToggleSelect, canSubmitSelection, canWithdrawSelection, handleBulkSubmit, handleBulkWithdraw, previewChapter, setPreviewChapter, previewDetail, isLoadingPreview, isPreviewError, chapterToDelete, setChapterToDelete, isReorderOpen, setIsReorderOpen, reorderList, handleOpenReorder, handleMoveChapter, handleSaveReorder, handleQuickSubmitReview, handleConfirmDelete } = view;
 return (
    <div className="w-full px-4 sm:px-6 lg:px-8 py-6 sm:py-8 max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-zinc-900 tracking-tight flex items-center gap-2">
            <svg className="w-6 h-6 text-sky-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
            Quản lý chương truyện
          </h1>
          <p className="text-xs sm:text-sm text-zinc-500 mt-1">
            Chọn tác phẩm để xem, tạo mới với trình soạn thảo hoặc chỉnh sửa các chương truyện.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            href={
              currentStory?.slug
                ? `/tac-gia/chuong-truyen/lich-su?story=${currentStory.slug}`
                : `/tac-gia/chuong-truyen/lich-su`
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-zinc-50 text-zinc-700 border border-zinc-200 rounded-lg text-xs sm:text-sm font-semibold transition shadow-xs cursor-pointer"
          >
            <svg className="w-4 h-4 text-zinc-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <span>Lịch sử chỉnh sửa</span>
          </Link>

          {selectedStoryId && (stats?.totalChapters ?? chapters.length) > 1 && (
            <button
              type="button"
              onClick={() => void handleOpenReorder()}
              disabled={isLoadingFullList}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-zinc-50 text-zinc-700 border border-zinc-200 rounded-lg text-xs sm:text-sm font-semibold transition shadow-xs cursor-pointer"
            >
              <svg className="w-4 h-4 text-zinc-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M7 16V4m0 0L3 8m4-4l4 4m6 0v12m0 0l4-4m-4 4l-4-4" />
              </svg>
              <span>Sắp xếp thứ tự</span>
            </button>
          )}

          {selectedStoryId && (
            <Link
              href={`/tac-gia/chuong-truyen/them-moi?story=${currentStory?.slug || selectedStoryId}`}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded-lg text-xs sm:text-sm font-semibold transition shadow-xs cursor-pointer"
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
              </svg>
              <span>Tạo chương mới</span>
            </Link>
          )}
        </div>
      </div>

      {isLoadingStories ? (
        <div className="bg-white rounded-lg border border-zinc-200 p-6 animate-pulse">
          <div className="h-5 bg-zinc-200 rounded w-1/4 mb-3" />
          <div className="h-14 bg-zinc-100 rounded-lg" />
        </div>
      ) : storiesError && !storiesData ? (
        <p role="alert" className="rounded-lg border border-red-200 bg-white p-4 text-sm text-red-700">
          Không thể tải danh sách tác phẩm. <button type="button" className="underline" onClick={() => void refetchStories()}>Thử lại</button>
        </p>
      ) : stories.length === 0 ? (
        <div className="bg-white rounded-lg border border-zinc-200 p-10 sm:p-12 text-center flex flex-col items-center justify-center">
          <div className="w-12 h-12 rounded-lg bg-zinc-100 text-zinc-400 flex items-center justify-center mb-3">
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.746 0 3.332.477 4.5 1.253v13C19.832 18.477 18.246 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
            </svg>
          </div>
          <h3 className="text-sm sm:text-base font-bold text-zinc-900">Bạn chưa có tác phẩm nào</h3>
          <p className="text-xs sm:text-sm text-zinc-500 mt-1 max-w-md mb-4">
            Vui lòng tạo một tác phẩm trước khi bắt đầu viết và quản lý các chương truyện.
          </p>
          <Link
            href="/tac-gia/tac-pham/them-moi"
            className="px-3.5 py-1.5 bg-sky-600 hover:bg-sky-700 text-white text-xs sm:text-sm font-semibold rounded-md transition shadow-xs cursor-pointer"
          >
            + Viết tác phẩm mới
          </Link>
        </div>
      ) : (
        <div className="bg-white rounded-lg border border-zinc-200 shadow-2xs p-4 sm:p-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex-1">
              <label className="block text-xs font-semibold text-zinc-500 uppercase tracking-wider mb-2">
                Đang quản lý tác phẩm:
              </label>
              <div className="flex flex-wrap items-center gap-3">
                <StoryPickerDropdown
                  stories={stories}
                  selectedStoryId={selectedStoryId}
                  onSelectStory={(story: StoryItem) => {
                    const identifier = story.slug || story._id || story.id;
                    if (!identifier) return;
                    setSelectedIds([]);
                    router.replace(`/tac-gia/chuong-truyen?story=${encodeURIComponent(identifier)}`, { scroll: false });
                  }}
                />

                {currentStory && (
                  <Link
                    href={`/truyen/${currentStory.slug}`}
                    target="_blank"
                    className="text-xs font-semibold text-sky-600 hover:text-sky-700 flex items-center gap-1 shrink-0"
                  >
                    Xem truyện ↗
                  </Link>
                )}
              </div>
            </div>

            {stats && (
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 sm:gap-2.5 shrink-0">
                <div className="bg-zinc-50 border border-zinc-200 rounded-md p-2.5 text-center sm:min-w-[85px]">
                  <span className="text-[11px] text-zinc-400 font-medium block">Tổng chương</span>
                  <span className="text-base font-bold text-zinc-800">{stats.totalChapters}</span>
                </div>
                <div className="bg-sky-50 border border-sky-200 rounded-md p-2.5 text-center sm:min-w-[85px]">
                  <span className="text-[11px] text-sky-600 font-medium block">Tổng từ</span>
                  <span className="text-base font-bold text-sky-700">
                    {(stats.totalWords ?? 0).toLocaleString("vi-VN")}
                  </span>
                </div>
                <div className="bg-emerald-50 border border-emerald-200 rounded-md p-2.5 text-center sm:min-w-[85px]">
                  <span className="text-[11px] text-emerald-600 font-medium block">Xuất bản</span>
                  <span className="text-base font-bold text-emerald-700">{stats.published}</span>
                </div>
                <div className="bg-amber-50 border border-amber-200 rounded-md p-2.5 text-center sm:min-w-[85px]">
                  <span className="text-[11px] text-amber-600 font-medium block">Chờ duyệt</span>
                  <span className="text-base font-bold text-amber-700">{stats.pending}</span>
                </div>
                <div className="col-span-2 sm:col-span-1 bg-zinc-100 border border-zinc-200 rounded-md p-2.5 text-center sm:min-w-[85px]">
                  <span className="text-[11px] text-zinc-500 font-medium block">Bản nháp</span>
                  <span className="text-base font-bold text-zinc-700">{stats.draft}</span>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {selectedStoryId && (
        <div className="bg-white rounded-lg border border-zinc-200 shadow-2xs overflow-hidden">
          <AuthorChapterFilterBar
            searchKeyword={searchKeyword}
            onSearchChange={setSearchKeyword}
            statusFilter={statusFilter}
            onStatusChange={(status) => { setSelectedIds([]); setStatusFilter(status); }}
          />

          {chaptersError && <p role="alert" className="p-4 text-sm text-red-700">
            Không thể cập nhật danh sách chương. <button type="button" className="underline" onClick={() => void refetchChapters()}>Thử lại</button>
          </p>}
          <ChapterReviewNotice status={currentStory?.status} />
          {isLoadingFullList && <p role="status" className="p-3 text-sm text-zinc-600">Đang tải danh sách chương…</p>}
          {(!chaptersError || chaptersData) && <AuthorChapterTable
            canSubmitReview={currentStory?.status === "PUBLISHED"}
            chapters={filteredChapters}
            isLoading={isLoadingChapters}
            searchKeyword={searchKeyword}
            statusFilter={statusFilter}
            selectedIds={selectedIds}
            isAllSelected={isAllSelected}
            currentStorySlugOrId={currentStory?.slug || selectedStoryId}
            onToggleSelectAll={handleToggleSelectAll}
            onToggleSelect={handleToggleSelect}
            onPreview={setPreviewChapter}
            onQuickSubmitReview={handleQuickSubmitReview}
            onDelete={(chapter) => { if (!isLoadingFullList) void handleOpenDelete(chapter); }}
          />}
          {!isLoadingChapters && !chaptersError && <ListPagination page={chaptersData?.page ?? page} totalPages={Math.max(1, Math.ceil((chaptersData?.total ?? 0) / 20))} onPageChange={onPageChange} label="Phân trang chương của tác giả" />}
        </div>
      )}

      {selectedIds.length > 0 && !canSubmitSelection && !canWithdrawSelection && <p role="status" className="text-sm text-amber-700">Hãy chọn riêng nhóm chương nháp để gửi duyệt hoặc nhóm chương đang chờ để rút yêu cầu.</p>}
      {selectedIds.length > 0 && (
        <div className="fixed bottom-4 sm:bottom-6 left-1/2 -translate-x-1/2 z-40 w-max max-w-[calc(100vw-1rem)] rounded-xl border border-zinc-300 bg-white/95 px-2 py-2 sm:px-4 shadow-lg shadow-ink/15 backdrop-blur-md flex flex-wrap items-center justify-center gap-x-2 gap-y-1 sm:gap-x-3 text-xs font-semibold text-ink whitespace-nowrap animate-in fade-in slide-in-from-bottom-4">
          <span className="mr-auto pl-1 sm:mr-1 sm:border-r sm:border-zinc-200 sm:pr-4">
            Đã chọn <strong className="text-sky-700 font-bold">{selectedIds.length}</strong> chương
          </span>
          <button
            type="button"
            onClick={() => setSelectedIds([])}
            className="min-[560px]:order-last min-h-9 px-2 rounded-lg text-zinc-600 hover:bg-zinc-100 hover:text-ink transition-colors cursor-pointer"
          >
            Bỏ chọn
          </button>
          <div className="flex w-full flex-wrap items-center justify-center gap-2 min-[560px]:w-auto">
            <button
              type="button"
              disabled={!canSubmitSelection || bulkSubmitMutation.isPending || bulkWithdrawMutation.isPending}
              onClick={handleBulkSubmit}
              className="min-h-9 px-2 sm:px-3.5 rounded-lg bg-jade text-white enabled:hover:bg-sky-700 transition-colors cursor-pointer disabled:cursor-not-allowed disabled:bg-zinc-100 disabled:text-zinc-500"
            >
              {bulkSubmitMutation.isPending ? "Đang gửi duyệt..." : `Gửi duyệt (${selectedIds.length})`}
            </button>
            <button
              type="button"
              disabled={!canWithdrawSelection || bulkSubmitMutation.isPending || bulkWithdrawMutation.isPending}
              onClick={handleBulkWithdraw}
              className="min-h-9 px-2 sm:px-3.5 rounded-lg border border-sky-300 bg-sky-50 text-sky-800 enabled:hover:bg-sky-100 transition-colors cursor-pointer disabled:cursor-not-allowed disabled:border-zinc-200 disabled:bg-zinc-100 disabled:text-zinc-500"
            >
              Rút yêu cầu duyệt
            </button>
          </div>
        </div>
      )}

      <AuthorChapterPreviewModal
        previewChapter={previewChapter}
        previewDetail={previewDetail}
        isLoading={isLoadingPreview}
        isError={isPreviewError}
        onClose={() => setPreviewChapter(null)}
      />

      <AuthorChapterReorderModal
        isOpen={isReorderOpen}
        reorderList={reorderList}
        isPending={reorderChaptersMutation.isPending}
        onMoveChapter={handleMoveChapter}
        onSave={handleSaveReorder}
        onClose={() => setIsReorderOpen(false)}
      />

      <AuthorChapterDeleteModal
        chapterToDelete={chapterToDelete}
        chapters={fullChapters}
        isPending={deleteChapterMutation.isPending}
        onConfirm={handleConfirmDelete}
        onClose={() => setChapterToDelete(null)}
      />
    </div>
  );
}
