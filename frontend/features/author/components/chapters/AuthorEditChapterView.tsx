"use client";

import React, { useState, useMemo, useRef, useEffect } from "react";
import Link from "next/link";
import { chapterContentError } from "@/lib/utils/chapterWriting";
import { ChapterReviewNotice } from "./ChapterReviewNotice";
import { useRouter } from "next/navigation";
import { useStoryChapters, useChapterDetail, useUpdateChapter, UpdateChapterPayload } from "@/features/chapters";
import { useMyStories } from "@/features/stories";
import { ChapterRichTextEditor } from "./ChapterRichTextEditor";
import { ChapterScheduleFields, useChapterSchedule } from "./ChapterScheduleFields";
import { ChapterPricingFields, chapterPriceError } from "./ChapterPricingFields";
import { toast } from "@/lib/toast";

interface AuthorEditChapterViewProps {
  chapterId: string;
}

function chapterFormChanges(title: string, content: string, savedContent: string, currentContent: { title?: string } | null | undefined, chapter: ReturnType<typeof useChapterDetail>['data'], isFree: boolean, coinPrice: number, requirePrevious: boolean) {
  const titleChanged = title.trim() !== (currentContent?.title ?? "").trim();
  const textChanged = content !== savedContent && (Boolean(savedContent) || content !== "<p></p>");
  const contentChanged = titleChanged || textChanged;
  const pricingChanged = isFree !== chapter?.isFree ||
    (!isFree && (coinPrice !== (chapter?.coinPrice ?? 0) ||
      requirePrevious !== (chapter?.requirePreviousChapter ?? false)));
  return { titleChanged, textChanged, contentChanged, pricingChanged };
}

function chapterRevisionLabels(pendingRevision: { status?: string } | null) {
  if (pendingRevision?.status === "SCHEDULED") return { pendingRevisionLabel: "Bản sửa đã hẹn giờ", pendingRevisionChipClass: "border-sky-200 bg-sky-50 text-sky-700" };
  const pendingRevisionLabel =
    pendingRevision?.status === "PENDING_REVIEW"
      ? "Bản sửa chờ duyệt"
      : pendingRevision?.status === "REJECTED"
      ? "Bản sửa bị từ chối"
      : "Bản sửa nháp";
  const pendingRevisionChipClass =
    pendingRevision?.status === "PENDING_REVIEW"
      ? "border-amber-200 bg-amber-50 text-amber-700"
      : pendingRevision?.status === "REJECTED"
      ? "border-rose-200 bg-rose-50 text-rose-700"
      : "border-zinc-200 bg-zinc-50 text-zinc-600";

  return { pendingRevisionLabel, pendingRevisionChipClass };
}

export function AuthorEditChapterView({ chapterId }: AuthorEditChapterViewProps) {
  const router = useRouter();

  const { data: chapter, isLoading, isError } = useChapterDetail(chapterId);
  const hasOfficialVersion = chapter?.status === "PUBLISHED" || chapter?.status === "HIDDEN" || !!chapter?.pendingRevision;

  const { data: storiesData } = useMyStories({ limit: 100 }, { allPages: true });
  const story = useMemo(
    () => storiesData?.items.find((s) => (s._id || s.id) === chapter?.storyId),
    [storiesData, chapter?.storyId]
  );

  const [titleChoice, setTitle] = useState<string>();
  const [contentChoice, setContent] = useState<string>();
  const [, setWordCount] = useState(0);
  const [freeChoice, setIsFree] = useState<boolean>();
  const [priceChoice, setCoinPrice] = useState<number>();
  const [previousChoice, setRequirePrevious] = useState<boolean>();
  const [errors, setErrors] = useState<Record<string, string>>({});

  const currentContent = chapter?.pendingRevision ?? chapter;
  const chapterNumber = chapter?.chapterNumber ?? 1;
  const title = titleChoice ?? currentContent?.title ?? "";
  const savedContent = (currentContent?.content ?? "").normalize("NFC");
  const content = contentChoice ?? savedContent;
  const isFree = freeChoice ?? chapter?.isFree ?? true;
  const coinPrice = priceChoice ?? chapter?.coinPrice ?? 0;
  const requirePrevious = previousChoice ?? chapter?.requirePreviousChapter ?? false;
  const { titleChanged, textChanged, contentChanged, pricingChanged } = chapterFormChanges(title, content, savedContent, currentContent, chapter, isFree, coinPrice, requirePrevious);
  const schedule = useChapterSchedule(chapter?.publishAt);
  const approved = chapter?.status === "SCHEDULED" || chapter?.pendingRevision?.status === "SCHEDULED";
  const { data: siblings, isError: listError } = useStoryChapters({ storyId: chapter?.storyId ?? "" }, schedule.value !== null || approved);
  const hasChanges = contentChanged || pricingChanged || schedule.changed;

  const savedRef = useRef(false);
  useEffect(() => {
    savedRef.current = false;
    const protect = (event: BeforeUnloadEvent) => { if (hasChanges && !savedRef.current) event.preventDefault(); };
    const protectLink = (event: MouseEvent) => {
      const link = (event.target as Element)?.closest?.("a[href]");
      if (link && hasChanges && !savedRef.current && !window.confirm("Nội dung chưa được lưu. Bạn có muốn rời trang?")) { event.preventDefault(); event.stopPropagation(); }
    };
    window.addEventListener("beforeunload", protect);
    document.addEventListener("click", protectLink, true);
    return () => { window.removeEventListener("beforeunload", protect); document.removeEventListener("click", protectLink, true); };
  }, [hasChanges]);
  const updateChapterMutation = useUpdateChapter();

  const manageSchedule = async (scheduleAction: "PUBLISH_NOW" | "CANCEL_TO_DRAFT") => {
    const prompt = scheduleAction === "PUBLISH_NOW"
      ? "Đăng ngay khi đủ điều kiện, không chờ giờ đã chọn?"
      : "Hủy lịch và đưa nội dung về nháp để chỉnh sửa và duyệt lại?";
    if (!chapter || !window.confirm(prompt)) return;
    try {
      await updateChapterMutation.mutateAsync({ id: chapterId, payload: { scheduleAction, expectedUpdatedAt: chapter.updatedAt } });
      savedRef.current = true;
      router.push(`/tac-gia/chuong-truyen?story=${story?.slug || chapter.storyId}`);
    } catch {
      // Mutation displays the server error.
    }
  };

  const validateForm = () => {
    const errs: Record<string, string> = {};
    if (contentChanged && !title.trim()) {
      errs.title = "Vui lòng nhập tiêu đề chương";
    }
    const contentError = chapterContentError(content);
    if (contentError) errs.content = contentError;
    if (pricingChanged && !isFree) {
      const priceError = chapterPriceError(coinPrice);
      if (priceError) errs.coinPrice = priceError;
    }
    const scheduleError = schedule.changed && schedule.validate();
    if (scheduleError) errs.schedule = scheduleError;
    if (schedule.changed && hasOfficialVersion && !chapter?.pendingRevision && !contentChanged && schedule.publishAt) {
      errs.schedule = "Hãy sửa tiêu đề hoặc nội dung để hẹn giờ cập nhật.";
    }
    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSubmit = async (action: "DRAFT" | "SUBMIT" = "SUBMIT") => {
    if (action === "SUBMIT" && contentChanged && story?.status !== "PUBLISHED") return;
    if (!chapterId || !hasChanges || !validateForm()) return;

    const payload: UpdateChapterPayload = { expectedUpdatedAt: chapter?.updatedAt };
    if (schedule.changed) {
      payload.publishAt = schedule.publishAt;
      if (approved) payload.scheduleAction = "RESCHEDULE";
    }
    if (titleChanged) payload.title = title.trim();
    if (textChanged) payload.content = content;
    if (contentChanged) payload.action = action;
    if (pricingChanged) {
      payload.isFree = isFree;
      payload.coinPrice = isFree ? 0 : coinPrice;
      payload.requirePreviousChapter = !isFree && requirePrevious;
    }


    try {
      await updateChapterMutation.mutateAsync({ id: chapterId, payload });
      savedRef.current = true;
      const storySlug = story?.slug || chapter?.storyId;
      router.push(`/tac-gia/chuong-truyen?story=${storySlug}`);
    } catch {
      // The mutation displays the error.
    }
  };

  const handleDiscardUpdate = async () => {
    if (!chapterId) return;
    try {
      await updateChapterMutation.mutateAsync({
        id: chapterId,
        payload: { action: "DISCARD_UPDATE" },
      });
      if (chapter) {
        setTitle(chapter.title);
        setContent((chapter.content || "").normalize("NFC"));
        setWordCount(0);
        setIsFree(undefined);
        setCoinPrice(undefined);
        setRequirePrevious(undefined);
      }
      toast.success("Đã hủy bản sửa đổi thành công!");
    } catch {
      // Keep the current form when the mutation reports a conflict or save error.
    }
  };

  const handleWithdraw = async () => {
    if (!chapterId) return;
    try {
      await updateChapterMutation.mutateAsync({
        id: chapterId,
        payload: { action: "WITHDRAW" },
      });
      toast.success("Đã rút yêu cầu duyệt, bạn có thể tiếp tục chỉnh sửa!");
      window.location.reload();
    } catch {
      // The mutation displays the warning; do not reload or discard entered text.
    }
  };

  if (isLoading) {
    return (
      <div className="w-full max-w-4xl mx-auto px-4 py-16 flex flex-col items-center justify-center">
        <div className="w-10 h-10 border-3 border-sky-600 border-t-transparent rounded-full animate-spin mb-3" />
        <p className="text-xs text-slate-500 font-medium">Đang tải thông tin chương truyện...</p>
      </div>
    );
  }

  if (isError || !chapter) {
    return (
      <div className="w-full max-w-lg mx-auto px-4 py-16 text-center">
        <h3 className="text-base font-bold text-slate-800 mb-2">Không tìm thấy chương truyện</h3>
        <p className="text-xs text-slate-500 mb-4">
          Chương này không tồn tại hoặc bạn không có quyền chỉnh sửa.
        </p>
        <Link
          href="/tac-gia/chuong-truyen"
          className="px-4 py-2 bg-slate-800 text-white text-xs font-semibold rounded-md"
        >
          ← Quay lại danh sách
        </Link>
      </div>
    );
  }

  const pendingRevision = chapter.pendingRevision ?? null;
  const { pendingRevisionLabel, pendingRevisionChipClass } = chapterRevisionLabels(pendingRevision);

  return (
    <div className="w-full px-4 sm:px-6 lg:px-8 py-6 max-w-5xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href={`/tac-gia/chuong-truyen${story?.slug ? `?story=${story.slug}` : ""}`}
          className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-slate-600 hover:text-slate-900 bg-white hover:bg-slate-50 border border-slate-200 px-3.5 py-2 rounded-md transition shadow-xs"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M10 19l-7-7m0 0l7-7m-7 7h18" />
          </svg>
          <span>Quay lại danh sách chương</span>
        </Link>

        <div className="flex items-center gap-2">
          <Link
            href={`/tac-gia/chuong-truyen/lich-su?story=${story?.slug || ""}&chapter=${chapter.chapterNumber}`}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs sm:text-sm font-semibold text-zinc-700 hover:text-zinc-900 bg-white hover:bg-zinc-50 border border-zinc-200 rounded-md transition shadow-xs cursor-pointer"
          >
            <svg className="w-4 h-4 text-zinc-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <span>Lịch sử chỉnh sửa</span>
          </Link>
        </div>
      </div>

      <div className="bg-white rounded-lg border border-slate-200 shadow-xs p-5 sm:p-7 space-y-6">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <span className="text-xs font-bold px-2 py-0.5 rounded-sm bg-slate-100 text-slate-700">
              Chương #{chapter.chapterNumber}
            </span>
            <span className="text-xs text-slate-400">•</span>
            <span className="text-xs font-semibold text-sky-600">{story?.title || "Tác phẩm"}</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            Chỉnh sửa chương truyện
          </h1>
        </div>

        {chapter.status === "PUBLISHED" && (
          <div className="rounded-lg border border-zinc-200 bg-white p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-zinc-900">Đã xuất bản</h3>
                    {pendingRevision && (
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${pendingRevisionChipClass}`}
                      >
                        <span className="h-1.5 w-1.5 rounded-full bg-current" />
                        {pendingRevisionLabel}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-zinc-500">
                    {pendingRevision?.status === "PENDING_REVIEW"
                      ? "Nếu sửa nội dung, lần gửi tiếp theo sẽ cập nhật bản đang chờ duyệt."
                      : "Tiêu đề và nội dung chỉnh sửa có hiệu lực sau khi được duyệt."}
                  </p>
                  {pendingRevision?.status === "REJECTED" && pendingRevision.rejectReason && (
                    <p className="mt-1 text-xs text-rose-600">
                      Lý do từ chối: {pendingRevision.rejectReason}
                    </p>
                  )}
                </div>
              </div>

              {pendingRevision && (
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <Link
                    href={`/tac-gia/chuong-truyen/lich-su?story=${story?.slug || ""}&chapter=${chapter.chapterNumber}`}
                    className="rounded-md px-3 py-1.5 text-xs font-semibold text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-900 cursor-pointer"
                  >
                    Xem bản sửa
                  </Link>
                  {pendingRevision.status === "PENDING_REVIEW" && (
                    <button
                      type="button"
                      onClick={() => { if (window.confirm("Rút yêu cầu duyệt? Các chương phía sau sẽ phải chờ chương này được duyệt.")) void handleWithdraw(); }}
                      disabled={updateChapterMutation.isPending}
                      className="rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                    >
                      Rút bản sửa
                    </button>
                  )}
                  <button
                    type="button"
                    hidden={approved}
                    onClick={handleDiscardUpdate}
                    disabled={updateChapterMutation.isPending}
                    className="rounded-md border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                  >
                    Hủy bản sửa
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {chapter.status === "PENDING_REVIEW" && !hasOfficialVersion && (
          <div className="p-4 bg-amber-50 border rounded-md text-sm">
            Chương đang chờ duyệt. Rút yêu cầu sẽ đưa chương về nháp; các chương sau vẫn chờ duyệt nhưng phải đợi chương này được duyệt.
            <button type="button" disabled={updateChapterMutation.isPending} onClick={() => { if (window.confirm("Rút yêu cầu duyệt? Các chương phía sau sẽ phải chờ chương này được duyệt.")) void handleWithdraw(); }} className="ml-3 underline">Rút yêu cầu duyệt</button>
          </div>
        )}
        {chapter.status === "REJECTED" && (
          <div className="p-4 bg-rose-50 border border-rose-200 rounded-lg flex items-start gap-3 text-rose-800 text-xs sm:text-sm">
            <svg className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <div>
              <strong className="font-bold block mb-0.5">Chương này đã bị từ chối trước đó:</strong>
              {chapter.rejectReason ? `Lý do: "${chapter.rejectReason}". ` : ""}
              Vui lòng điều chỉnh nội dung cho phù hợp với tiêu chuẩn cộng đồng rồi gửi duyệt lại.
            </div>
          </div>
        )}

        <fieldset disabled={updateChapterMutation.isPending} className="min-w-0 space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div className="sm:col-span-1">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Số thứ tự chương <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-bold text-slate-400">
                  #
                </span>
                <input
                  type="number"
                  min={1}
                  value={chapterNumber}
                  disabled
                  readOnly
                  title={
                    chapter.status === "PUBLISHED"
                      ? "Không thể đổi số thứ tự chương sau khi đã xuất bản"
                      : "Sử dụng chức năng Sắp xếp thứ tự ở danh sách chương để đổi vị trí"
                  }
                  className="w-full bg-slate-50 border border-slate-200 rounded-md pl-7 pr-3 py-2 text-sm font-bold text-slate-900 transition disabled:cursor-not-allowed disabled:opacity-60"
                />
              </div>
              {chapter.status !== "PUBLISHED" && (
                <p className="text-[11px] text-slate-400 mt-1">
                  Đổi vị trí tại mục Sắp xếp thứ tự.
                </p>
              )}
            </div>

            <div className="sm:col-span-3">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Tiêu đề chương <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                placeholder="Nhập tiêu đề chương..."
                disabled={approved}
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  if (errors.title) setErrors((prev) => ({ ...prev, title: "" }));
                }}
                className={`w-full bg-slate-50 border rounded-md px-3.5 py-2 text-sm font-semibold text-slate-900 focus:outline-none transition ${
                  errors.title
                    ? "border-rose-300 focus:border-rose-500 focus:ring-1 focus:ring-rose-500"
                    : "border-slate-200 focus:border-sky-500 focus:ring-1 focus:ring-sky-500"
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
              content={content}
              disabled={approved || updateChapterMutation.isPending}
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

          {chapter.status !== "HIDDEN" && <ChapterScheduleFields schedule={schedule} number={chapterNumber}
            chapters={siblings?.items} unavailable={listError || !siblings} revision={hasOfficialVersion} approved={approved} error={errors.schedule} />}
          {approved && <div className="flex flex-wrap gap-3 text-sm">
            <button type="button" disabled={hasChanges || story?.status !== "PUBLISHED"} className="rounded-lg border px-3 py-2 disabled:opacity-50" onClick={() => manageSchedule("PUBLISH_NOW")}>Đăng ngay</button>
            <button type="button" disabled={hasChanges} className="rounded-lg border px-3 py-2 text-rose-700 disabled:opacity-50" onClick={() => manageSchedule("CANCEL_TO_DRAFT")}>Hủy lịch về nháp</button>
          </div>}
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

        </fieldset>

        <ChapterReviewNotice status={story?.status} />
        {hasChanges && (
          <div className="flex justify-end gap-3 border-t border-slate-100 pt-4">
            {contentChanged && chapter.status !== "PENDING_REVIEW" && chapter.pendingRevision?.status !== "PENDING_REVIEW" && <button type="button" disabled={updateChapterMutation.isPending} onClick={() => handleSubmit("DRAFT")} className="px-5 py-2 border rounded-md">Lưu nháp và đóng</button>}
            <button
              type="button"
              disabled={updateChapterMutation.isPending || (contentChanged && story?.status !== "PUBLISHED")}
              onClick={() => handleSubmit("SUBMIT")}
              className="px-5 py-2 text-xs sm:text-sm font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-md transition shadow-xs disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {updateChapterMutation.isPending ? "Đang lưu..." : contentChanged ? "Gửi duyệt nội dung" : "Cập nhật"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
