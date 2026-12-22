"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import Link from "next/link";
import { chapterContentError } from "@/lib/utils/chapterWriting";
import { ChapterReviewNotice } from "./ChapterReviewNotice";
import { useRouter, useSearchParams } from "next/navigation";
import { useMyStories, StoryItem } from "@/features/stories";
import { useCreateChapter, useStoryChapters, ChapterAction } from "@/features/chapters";
import { ChapterRichTextEditor } from "./ChapterRichTextEditor";
import { selectedChapterStory, StoryPickerDropdown } from "./StoryPickerDropdown";
import { ChapterScheduleFields, useChapterSchedule } from "./ChapterScheduleFields";
import { ChapterPricingFields, chapterPriceError } from "./ChapterPricingFields";

function useAuthorNewChapterViewState() {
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

  const { data: chaptersData, isPending: isPendingChapters, isError: chapterListError, refetch: refetchChapters } = useStoryChapters(
    { storyId: selectedStoryId },
    Boolean(selectedStoryId)
  );
  const existingChapters = useMemo(() => chaptersData?.items || [], [chaptersData]);
  const [lastCreated, setLastCreated] = useState<{ storyId: string; number: number }>();
  const lastNumber = lastCreated?.storyId === selectedStoryId ? lastCreated.number : 0;
  const chapterNumber = Math.max(lastNumber, ...existingChapters.map((chapter) => chapter.chapterNumber || 0)) + 1;

  const schedule = useChapterSchedule();
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [, setWordCount] = useState(0);
  const [isFree, setIsFree] = useState(true);
  const [coinPrice, setCoinPrice] = useState<number>(0);
  const [requirePrevious, setRequirePrevious] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [storySwitchNotice, setStorySwitchNotice] = useState<{ title: string } | null>(null);

  const [editorKey, setEditorKey] = useState<number>(0);
  const isSubmittedRef = useRef<boolean>(false);

  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      const hasContent =
        (title && title.trim().length > 0) ||
        (content && content.trim().length > 0 && content !== "<p></p>");

      if (hasContent && !isSubmittedRef.current) {
        e.preventDefault();
      }
    };
    const protectLink = (event: MouseEvent) => {
      const link = (event.target as Element)?.closest?.("a[href]");
      if (link && (title.trim() || content) && !isSubmittedRef.current && !window.confirm("Nội dung chưa được lưu. Bạn có muốn rời trang?")) { event.preventDefault(); event.stopPropagation(); }
    };
    document.addEventListener("click", protectLink, true);
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => { window.removeEventListener("beforeunload", handleBeforeUnload); document.removeEventListener("click", protectLink, true); };
  }, [title, content]);

  const createChapterMutation = useCreateChapter();

  const validateForm = () => {
    const errs: Record<string, string> = {};
    if (!selectedStoryId) {
      errs.story = "Vui lòng chọn tác phẩm";
    }
    if (!title.trim()) {
      errs.title = "Vui lòng nhập tiêu đề chương";
    }
    const contentError = chapterContentError(content);
    if (contentError) errs.content = contentError;
    if (!isFree) {
      const priceError = chapterPriceError(coinPrice);
      if (priceError) errs.coinPrice = priceError;
    }
    const error = schedule.validate();
    if (error) errs.schedule = error;
    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSubmit = async (action: ChapterAction, continueCreating = false) => {
    if (action === "SUBMIT" && currentStory?.status !== "PUBLISHED") return;
    if (!validateForm() || !selectedStoryId || !chaptersData) return;

    try {
    await createChapterMutation.mutateAsync({
      storyId: selectedStoryId,
      chapterNumber,
      title: title.trim(),
      content,
      isFree,
      coinPrice: isFree ? 0 : coinPrice,
      requirePreviousChapter: isFree ? false : requirePrevious,
      action,
      ...(schedule.publishAt ? { publishAt: schedule.publishAt } : {}),

    });

    isSubmittedRef.current = true;
    if (continueCreating) {
      setLastCreated({ storyId: selectedStoryId, number: chapterNumber });
      schedule.setChoice(null);
      setTitle("");
      setContent("");

      setWordCount(0);
      setErrors({});
      setEditorKey((k) => k + 1);
      isSubmittedRef.current = false;
      return;
    }

    const storySlug = currentStory?.slug || selectedStoryId;
    router.push(`/tac-gia/chuong-truyen?story=${storySlug}`);
    } catch { isSubmittedRef.current = false; }
  };


 return { schedule, storiesData, isLoadingStories, storiesError, refetchStories, stories, currentStory, selectedStoryId, chaptersData, isPendingChapters, chapterListError, refetchChapters, existingChapters, chapterNumber, title, setTitle, content, setContent, setWordCount, isFree, setIsFree, coinPrice, setCoinPrice, requirePrevious, setRequirePrevious, errors, setErrors, storySwitchNotice, setStorySwitchNotice, editorKey, createChapterMutation, handleSubmit };
}

function nextChapterNumberStatus(view: ReturnType<typeof useAuthorNewChapterViewState>) {
const { selectedStoryId, isPendingChapters, chapterListError, chaptersData, refetchChapters } = view;
return (selectedStoryId && isPendingChapters ? (
              <p role="status" className="mt-1 text-xs text-slate-600">Đang tải số chương tiếp theo…</p>
            ) : chapterListError && !chaptersData ? (
              <p role="alert" className="mt-1 text-xs text-red-700">Không thể tải số chương tiếp theo. <button type="button" className="underline" onClick={() => void refetchChapters()}>Thử lại</button></p>
            ) : <p className="mt-1 text-xs text-slate-600">Tự động gán số chương tiếp theo.</p>);
}

export function AuthorNewChapterView() {
 const view = useAuthorNewChapterViewState();
 const { storiesData, isLoadingStories, storiesError, refetchStories, stories, currentStory, selectedStoryId, chaptersData, existingChapters, chapterNumber, title, setTitle, content, setContent, setWordCount, isFree, setIsFree, coinPrice, setCoinPrice, requirePrevious, setRequirePrevious, errors, setErrors, storySwitchNotice, setStorySwitchNotice, editorKey, createChapterMutation, handleSubmit } = view;
 return (
    <div className="w-full px-4 sm:px-6 lg:px-8 py-6 sm:py-8 max-w-5xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <Link
          href={`/tac-gia/chuong-truyen${currentStory?.slug ? `?story=${currentStory.slug}` : ""}`}
          className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-slate-600 hover:text-slate-900 bg-white hover:bg-slate-100 border border-slate-200 px-3.5 py-2 rounded-xl transition shadow-xs"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M10 19l-7-7m0 0l7-7m-7 7h18" />
          </svg>
          <span>Quay lại danh sách chương</span>
        </Link>


      </div>

      <fieldset disabled={createChapterMutation.isPending} className="min-w-0 bg-white rounded-2xl border border-slate-200/90 shadow-xs p-5 sm:p-7 space-y-6">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2">
            <svg className="w-5 h-5 text-sky-600 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
            </svg>
            Soạn thảo chương mới
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Nhập tiêu đề, nội dung và cấu hình xu để xuất bản hoặc lưu nháp chương truyện.
          </p>
        </div>

        <div className="bg-slate-50/80 rounded-2xl border border-slate-200/80 p-4 sm:p-5">
          <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">
            Chọn tác phẩm <span className="text-rose-500">*</span>
          </label>
          {isLoadingStories ? (
            <div className="h-14 bg-slate-200 rounded-2xl animate-pulse" />
          ) : storiesError && !storiesData ? (
            <p role="alert" className="text-sm text-red-700">
              Không thể tải danh sách tác phẩm. <button type="button" className="underline" onClick={() => void refetchStories()}>Thử lại</button>
            </p>
          ) : stories.length === 0 ? (
            <div className="text-sm text-rose-500">
              Bạn chưa có tác phẩm nào. Vui lòng tạo tác phẩm trước!
            </div>
          ) : (
            <StoryPickerDropdown
              stories={stories}
              selectedStoryId={selectedStoryId}
              onSelectStory={(story: StoryItem) => {
                const newId = story._id || story.id || "";
                if (newId && newId !== selectedStoryId) {
                  view.schedule.setChoice(null);
                  setStorySwitchNotice({ title: story.title });
                  window.history.replaceState(null, "", `/tac-gia/chuong-truyen/them-moi?story=${encodeURIComponent(story.slug || newId)}`);
                }
              }}
            />
          )}
          {storySwitchNotice && (
            <div className="mt-3 flex items-center justify-between p-3 bg-sky-50 border border-sky-200 rounded-xl text-xs text-sky-900 animate-in fade-in duration-200">
              <div className="flex items-center gap-2 min-w-0">
                <svg className="w-4 h-4 text-sky-600 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <span className="truncate">
                  Đã chuyển sang tác phẩm <strong>&ldquo;{storySwitchNotice.title}&rdquo;</strong>. Tiêu đề và nội dung được giữ nguyên, số thứ tự chương đang được cập nhật tự động.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setStorySwitchNotice(null)}
                className="text-sky-500 hover:text-sky-700 p-1 text-xs font-bold shrink-0 ml-2"
                title="Đóng thông báo"
              >
                ✕
              </button>
            </div>
          )}
          {errors.story && (
            <span className="text-xs text-rose-500 mt-1 block">{errors.story}</span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          <div className="sm:col-span-1">
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-bold text-slate-700">
                Số thứ tự chương <span className="text-rose-500">*</span>
              </label>
              {existingChapters.length > 0 && (
                <span className="text-[10px] text-sky-600 font-bold bg-sky-50 border border-sky-200/80 px-1.5 py-0.5 rounded">
                  Tự động: #{chapterNumber}
                </span>
              )}
            </div>
            <div className="relative">
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-slate-400">
                #
              </span>
              <input
                type="number"
                min={1}
                value={chaptersData ? chapterNumber : ""}
                disabled
                readOnly
                title="Số thứ tự chương được cấp tự động theo chương tiếp theo"
                className="w-full bg-slate-100 border border-slate-200 rounded-xl pl-8 pr-3.5 py-2.5 text-sm font-bold text-slate-600 cursor-not-allowed opacity-80 transition"
              />
            </div>
            {nextChapterNumberStatus(view)}
          </div>

          <div className="sm:col-span-3">
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              Tiêu đề chương <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              placeholder="Ví dụ: Đại chiến Hắc Mộc Nhai..."
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (errors.title) setErrors((prev) => ({ ...prev, title: "" }));
              }}
              className={`w-full bg-slate-50 border rounded-xl px-4 py-2.5 text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 transition ${
                errors.title
                  ? "border-rose-300 focus:border-rose-500 focus:ring-rose-100"
                  : "border-slate-200 focus:border-sky-500 focus:ring-sky-100"
              }`}
            />
            {errors.title && (
              <span className="text-xs text-rose-500 mt-1 block">{errors.title}</span>
            )}
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-bold text-slate-700">
            Nội dung chương truyện <span className="text-rose-500">*</span>
          </label>
          <ChapterRichTextEditor
            key={editorKey}
            content={content}
              disabled={createChapterMutation.isPending}
            onChange={(html, count) => {
              setContent(html);
              setWordCount(count);
              if (errors.content) setErrors((prev) => ({ ...prev, content: "" }));
            }}
          />
          {errors.content && (
            <span className="text-xs text-rose-500 mt-1 block">{errors.content}</span>
          )}
        </div>

        <ChapterScheduleFields schedule={view.schedule} number={chapterNumber} chapters={existingChapters} error={errors.schedule} unavailable={view.chapterListError} />
        <ChapterPricingFields
          chapterNumber={chapterNumber}
          isFree={isFree}
          setIsFree={setIsFree}
          coinPrice={coinPrice}
          setCoinPrice={setCoinPrice}
          requirePrevious={requirePrevious}
          setRequirePrevious={setRequirePrevious}
          error={errors.coinPrice ? chapterPriceError(coinPrice) : undefined}
        />

        <div className="sticky bottom-0 z-10 bg-white py-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <Link
            href={`/tac-gia/chuong-truyen${currentStory?.slug ? `?story=${currentStory.slug}` : ""}`}
            className="px-4 py-2 text-xs sm:text-sm font-semibold text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-xl transition"
          >
            Hủy bỏ
          </Link>

          <ChapterReviewNotice status={currentStory?.status} />
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={createChapterMutation.isPending || !selectedStoryId || !chaptersData}
              onClick={() => handleSubmit("DRAFT", false)}
              className="px-4 py-2 text-xs sm:text-sm font-semibold text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-xl transition disabled:opacity-50"
            >
              Lưu nháp và đóng
            </button>
            <button
              type="button"
              disabled={createChapterMutation.isPending || !selectedStoryId || !chaptersData}
              onClick={() => handleSubmit("DRAFT", true)}
              className="px-4 py-2 text-xs sm:text-sm font-semibold text-sky-700 hover:text-sky-900 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-xl transition disabled:opacity-50"
              title="Lưu chương hiện tại thành nháp và mở chương tiếp theo"
            >
              Lưu nháp và tạo chương tiếp
            </button>
            <button
              type="button"
              disabled={createChapterMutation.isPending || !selectedStoryId || !chaptersData || currentStory?.status !== "PUBLISHED"}
              onClick={() => handleSubmit("SUBMIT", false)}
              className="px-6 py-2.5 text-xs sm:text-sm font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-xl transition shadow-xs hover:shadow-md disabled:opacity-50"
            >
              {createChapterMutation.isPending ? "Đang xử lý..." : "Gửi duyệt"}
            </button>
          </div>
        </div>
      </fieldset>
    </div>
  );
}
