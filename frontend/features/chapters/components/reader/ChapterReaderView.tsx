"use client";

import { getApiErrorMessage } from "@/lib/api";

import React, { useState, useEffect, useRef, useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  chapterService,
  chapterKeys,
  useUnlockChapter,
  type UnlockChapterResponse,
} from "@/features/chapters";
import { useAuth } from "@/lib/context/AuthContext";
import { useMyWallet } from "@/features/wallet";
import { useRecordReading } from "@/features/reading-history";
import { READER_THEMES, CHAPTERS_PER_PAGE, type ReaderThemeMode } from "./ReaderThemes";
import { ReaderTopBar } from "./ReaderTopBar";
import { ReaderContent } from "./ReaderContent";
import { ReaderNavigation } from "./ReaderNavigation";
import { ReaderSideToolbar } from "./ReaderSideToolbar";
import { ReaderUnlockModal } from "./ReaderUnlockModal";
import { useSpeechReader } from "../../hooks/useSpeechReader";
import { useStoryComments, ChapterCommentSection } from "@/features/comments";
import { ReportContentModal } from "@/features/reports";

const ReaderSettingsModal = dynamic(() =>
  import("./ReaderSettingsModal").then((mod) => mod.ReaderSettingsModal)
);
const ReaderTtsBar = dynamic(() =>
  import("./ReaderTtsBar").then((mod) => mod.ReaderTtsBar)
);
const ReaderChapterModal = dynamic(() =>
  import("./ReaderChapterModal").then((mod) => mod.ReaderChapterModal)
);
const ReaderCommentDrawer = dynamic(() =>
  import("./ReaderCommentDrawer").then((mod) => mod.ReaderCommentDrawer)
);

type ChapterReadingData = Awaited<
  ReturnType<typeof chapterService.getChapterReadingBySlugAndNumber>
>["data"];

interface ChapterReaderViewProps {
  slug: string;
  chapterNumber: string;
  initialChapter?: ChapterReadingData;
}

function readerDisplaySettings(savedFontSize: string | null, savedLineHeight: string | null, savedTheme: string | null, fontSizeOverride: number | null, lineHeightOverride: number | null, themeOverride: ReaderThemeMode | null) {
  const fontSize = fontSizeOverride ?? (savedFontSize && Number(savedFontSize) >= 14 && Number(savedFontSize) <= 28 ? Number(savedFontSize) : 18);
  const lineHeight = lineHeightOverride ?? (savedLineHeight && [1.6, 1.8, 2.2].includes(Number(savedLineHeight)) ? Number(savedLineHeight) : 1.8);
  const theme: ReaderThemeMode = themeOverride ?? (savedTheme && ["vintage", "light", "dark"].includes(savedTheme) ? savedTheme as ReaderThemeMode : "vintage");
  return { fontSize, lineHeight, theme };
}

function paidReadingChapterLocked(chapter: ChapterReadingData | undefined): boolean {
  const isLocked = Boolean(
    chapter &&
      !chapter.isFree &&
      (chapter.coinPrice ?? 0) > 0 &&
      (chapter.isUnlocked === false || (!chapter.content && chapter.isUnlocked !== true))
  );

  return isLocked;
}

function readerCommentStyles(theme: ReaderThemeMode) {
return { commentToggle: theme === "dark"
                    ? "bg-zinc-900/60 border-zinc-800 hover:border-zinc-700 text-zinc-100 hover:bg-zinc-900"
                    : theme === "vintage"
                    ? "bg-[#f5f0e6]/60 border-[#ede7de] hover:border-[#ded5c7] text-[#2c2725] hover:bg-[#f5f0e6]"
                    : "bg-zinc-50 border-zinc-200 hover:border-zinc-300 text-zinc-800 hover:bg-zinc-100/80", icon: theme === "dark"
                        ? "bg-zinc-800 text-amber-400"
                        : theme === "vintage"
                        ? "bg-[#faedd9] text-[#8b1e17]"
                        : "bg-sky-50 text-sky-600", count: theme === "dark"
                              ? "bg-amber-500/20 text-amber-300"
                              : theme === "vintage"
                              ? "bg-[#8b1e17]/10 text-[#8b1e17]"
                              : "bg-sky-100 text-sky-700", report: theme === "dark"
                    ? "bg-zinc-900/60 border-zinc-800 text-rose-400 hover:bg-zinc-900 hover:border-rose-900/50"
                    : theme === "vintage"
                    ? "bg-[#f5f0e6]/60 border-[#ede7de] text-[#8b1e17] hover:bg-[#f5f0e6]"
                    : "bg-white border-zinc-200 text-rose-600 hover:bg-rose-50 hover:border-rose-200" };
}

export const ChapterReaderView: React.FC<ChapterReaderViewProps> = ({
  slug,
  chapterNumber,
  initialChapter,
}) => {
  const router = useRouter();
  const queryClient = useQueryClient();

  const storedSettings = useSyncExternalStore(
    () => () => {},
    () => {
      try {
        return JSON.stringify([localStorage.getItem("reader_theme"), localStorage.getItem("reader_fontSize"), localStorage.getItem("reader_lineHeight")]);
      } catch { return "[]"; }
    },
    () => "[]",
  );
  const [savedTheme, savedFontSize, savedLineHeight] = JSON.parse(storedSettings) as (string | null)[];
  const [fontSizeOverride, setFontSize] = useState<number | null>(null);
  const [lineHeightOverride, setLineHeight] = useState<number | null>(null);
  const [themeOverride, setTheme] = useState<ReaderThemeMode | null>(null);
  const { fontSize, lineHeight, theme } = readerDisplaySettings(savedFontSize, savedLineHeight, savedTheme, fontSizeOverride, lineHeightOverride, themeOverride);
  const commentStyles = readerCommentStyles(theme);
  const [showSettings, setShowSettings] = useState(false);
  const [showChapterModal, setShowChapterModal] = useState(false);
  const [chapterPage, setChapterPage] = useState(1);
  const [showTts, setShowTts] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const [showReportChapterModal, setShowReportChapterModal] = useState(false);
  const [showUnlockModal, setShowUnlockModal] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [unlockResult, setUnlockResult] = useState<UnlockChapterResponse | null>(null);

  const settingsRef = useRef<HTMLDivElement>(null);
  const ttsRef = useRef<HTMLDivElement>(null);


  const handleThemeChange = (newTheme: ReaderThemeMode) => {
    setTheme(newTheme);
    try {
      localStorage.setItem("reader_theme", newTheme);
    } catch {}
  };

  const handleFontSizeChange = (newSize: number) => {
    const clamped = Math.max(14, Math.min(28, newSize));
    setFontSize(clamped);
    try {
      localStorage.setItem("reader_fontSize", String(clamped));
    } catch {}
  };

  const handleLineHeightChange = (newLH: number) => {
    setLineHeight(newLH);
    try {
      localStorage.setItem("reader_lineHeight", String(newLH));
    } catch {}
  };

  // Close popup settings on outside click
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && target.closest?.('[data-reader-toolbar="true"]')) {
        return;
      }
      if (settingsRef.current && !settingsRef.current.contains(target as Node)) {
        setShowSettings(false);
      }
      if (ttsRef.current && !ttsRef.current.contains(target as Node)) {
        setShowTts(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const { user, isAuthenticated, isLoading: isAuthLoading } = useAuth();

  const {
    data: chapterRes,
    isLoading,
    isError,
  } = useQuery({
    queryKey: [...chapterKeys.reading(slug, chapterNumber), user?._id ?? "guest"],
    queryFn: () =>
      chapterService.getChapterReadingBySlugAndNumber(slug, chapterNumber),
    // Wait for the session so a token-authenticated response cannot enter the guest cache.
    enabled: Boolean(slug && chapterNumber) && !isAuthLoading,
    initialData:
      // SSR data was fetched without credentials, including chaptersList permissions.
      initialChapter && !isAuthenticated
        ? {
            success: true,
            data: initialChapter,
          }
        : undefined,
  });

  const chapter = chapterRes?.data;
  const story = chapter?.story;
  const chapterId = chapter?._id;

  // Đọc truyện bằng giọng nói tiếng Việt (Web Speech API, miễn phí)
  const tts = useSpeechReader(chapter?.content);

  // Record reading history (if authenticated)
  const { mutate: recordReading } = useRecordReading();
  const unlockChapterMutation = useUnlockChapter();

  // Trạng thái khóa chương được quyết định trực tiếp từ kết quả kiểm tra quyền sở hữu / mở khóa của Backend
  const isLocked = paidReadingChapterLocked(chapter);

  const { data: myWallet, isLoading: isLoadingWallet } = useMyWallet(
    Boolean(isAuthenticated && (isLocked || showUnlockModal))
  );

  const handleOpenUnlockModal = () => {
    setUnlockError(null);
    setUnlockResult(null);
    setShowUnlockModal(true);
  };

  const handleConfirmUnlock = async () => {
    if (!chapterId || unlockChapterMutation.isPending) return;
    setUnlockError(null);
    try {
      const res = await unlockChapterMutation.mutateAsync(chapterId);
      setUnlockResult(res.data);
      // Cập nhật tức thì nội dung chương vào bộ nhớ đệm để hiển thị ngay không cần tải lại trang
      queryClient.setQueryData(
        [...chapterKeys.reading(slug, chapterNumber), user?._id ?? "guest"],
        (old: Awaited<ReturnType<typeof chapterService.getChapterReadingBySlugAndNumber>> | undefined) => {
          if (!old?.data) return old;
          return {
            ...old,
            data: {
              ...old.data,
              content: res.data.chapter.content,
              viewCount: res.data.chapter.viewCount,
              isUnlocked: true,
            },
          };
        }
      );
    } catch (err: unknown) {
      const msg = getApiErrorMessage(err, "Không thể hoàn tất giao dịch mở khóa chương.");
      setUnlockError(msg);
    }
  };

  // Lấy số lượng bình luận của chương hiện tại
  const { data: commentsRes } = useStoryComments(story?._id || "", {
    page: 1,
    limit: 1,
    chapterId: chapterId,
  });
  const commentCount = commentsRes?.data?.pagination?.totalItems ?? 0;

  useEffect(() => {
    if (isAuthenticated && chapterId && !isLocked) {
      recordReading(chapterId);
    }
  }, [isAuthenticated, chapterId, isLocked, recordReading]);

  const chapterList = chapter?.chaptersList ?? [];

  const openChapterModal = () => {
    setShowSettings(false);
    setShowTts(false);
    const idx = chapterList.findIndex(
      (c) => c.chapterNumber === chapter?.chapterNumber
    );
    setChapterPage(Math.floor((idx >= 0 ? idx : 0) / CHAPTERS_PER_PAGE) + 1);
    setShowChapterModal(true);
  };

  useEffect(() => {
    if (!showChapterModal) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [showChapterModal]);

  // Keyboard navigation shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowChapterModal(false);
        return;
      }
      if (showChapterModal) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      if (e.key === "ArrowLeft" && chapter?.prevChapter) {
        router.push(`/truyen/${slug}/chuong/${chapter.prevChapter.chapterNumber}`);
      } else if (e.key === "ArrowRight" && chapter?.nextChapter) {
        router.push(`/truyen/${slug}/chuong/${chapter.nextChapter.chapterNumber}`);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [chapter, router, slug, showChapterModal]);

  const commentLink = useSyncExternalStore(
    () => () => {},
    () => new URLSearchParams(window.location.search).has("commentId") || window.location.hash.includes("comment-"),
    () => false,
  );
  const commentLinkKey = JSON.stringify([chapterNumber, commentLink]);
  const [previousCommentLink, setPreviousCommentLink] = useState<string | null>(null);
  if (previousCommentLink !== commentLinkKey) {
    setPreviousCommentLink(commentLinkKey);
    if (commentLink) setShowComments(true);
  }

  // Scroll to top on chapter change (nếu có commentId thì tự động mở khung bình luận)
  useEffect(() => {
    if (typeof window !== "undefined") {
      const urlParams = new URLSearchParams(window.location.search);
      if (urlParams.has("commentId") || window.location.hash.includes("comment-")) {
        return;
      }
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
    document.documentElement?.scrollTo?.({ top: 0, behavior: "smooth" });
    document.body?.scrollTo?.({ top: 0, behavior: "smooth" });
  }, [chapterNumber]);

  const t = READER_THEMES[theme];

  if (isLoading || (isAuthLoading && !chapter)) {
    return (
      <div className={`min-h-screen ${t.bg} transition-colors duration-200 py-20 px-4`}>
        <div className="max-w-3xl mx-auto space-y-6 animate-pulse">
          <div className="h-4 bg-zinc-200/60 rounded w-1/4 mb-4" />
          <div className="h-8 bg-zinc-200/60 rounded w-3/4 mb-6" />
          <div className="h-4 bg-zinc-200/60 rounded w-1/3 mb-10" />
          <div className="space-y-3">
            {[...Array(12)].map((_, i) => (
              <div key={i} className="h-4 bg-zinc-200/40 rounded w-full" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (isError || !chapter) {
    return (
      <div className={`min-h-screen ${t.bg} transition-colors duration-200 py-20 px-4 flex items-center justify-center`}>
        <div className="max-w-md w-full bg-white rounded-3xl p-8 border border-zinc-200 shadow-sm text-center">
          <div className="w-16 h-16 mx-auto mb-4 rounded-2xl bg-rose-50 text-rose-500 flex items-center justify-center">
            <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
          </div>
          <h2 className="text-xl font-bold text-zinc-900 mb-2">Chưa tìm thấy chương truyện</h2>
          <p className="text-sm text-zinc-500 mb-6">
            Chương này có thể chưa được tác giả xuất bản hoặc liên kết chương không tồn tại.
          </p>
          <div className="flex gap-3 justify-center">
            <Link
              href={`/truyen/${slug}`}
              className="px-5 py-2.5 rounded-xl text-sm font-semibold bg-emerald-700 text-white hover:bg-emerald-800 transition-colors"
            >
              Về mục lục truyện
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      data-reader-theme={theme}
      className={`min-h-screen ${t.bg} transition-all duration-300 ${
        showComments ? "lg:pr-[420px] xl:pr-[460px]" : ""
      }`}
    >
      {/* Top bar (Thanh điều hướng đầu trang gọn gàng, không lặp lại nút cài đặt/nghe) */}
      <ReaderTopBar
        slug={slug}
        storyTitle={story?.title}
        chapterNumber={chapter.chapterNumber}
        theme={theme}
      />

      {/* Bộ công cụ đọc truyện cố định bên trái (Desktop & Mobile) */}
      {chapterId && (
        <ReaderSideToolbar
          slug={slug}
          chapterNumber={chapter.chapterNumber}
          chapterId={chapterId}
          theme={theme}
          onOpenChapterModal={openChapterModal}
          onToggleTts={() => {
            setShowTts(!showTts);
            setShowSettings(false);
          }}
          ttsActive={
            tts.status === "playing" || tts.status === "paused" || tts.status === "loading"
          }
          showTts={showTts}
          ttsContent={
            <ReaderTtsBar
              theme={theme}
              reader={tts}
              className="w-full lg:w-80 rounded-2xl border p-4 shadow-2xl"
            />
          }
          ttsRef={ttsRef}
          onToggleSettings={() => {
            setShowSettings(!showSettings);
            setShowTts(false);
          }}
          showSettings={showSettings}
          settingsContent={
            <ReaderSettingsModal
              theme={theme}
              onThemeChange={handleThemeChange}
              fontSize={fontSize}
              onFontSizeChange={handleFontSizeChange}
              lineHeight={lineHeight}
              onLineHeightChange={handleLineHeightChange}
              className="w-full lg:w-72 rounded-2xl border p-4 shadow-2xl"
            />
          }
          settingsRef={settingsRef}
          commentCount={commentCount}
          onToggleComments={() => {
            setShowSettings(false);
            setShowTts(false);
            setShowComments((prev) => !prev);
          }}
          showComments={showComments}
        />
      )}

      {/* Main Reading Container */}
      <main className="max-w-3xl mx-auto px-4 sm:px-6">
        <ReaderContent
          slug={slug}
          storyTitle={story?.title}
          chapterNumber={chapter.chapterNumber}
          chapterTitle={chapter.title}
          wordCount={chapter.wordCount}
          viewCount={chapter.viewCount}
          createdAt={chapter.createdAt}
          content={chapter.content}
          theme={theme}
          fontSize={fontSize}
          lineHeight={lineHeight}
          isLocked={isLocked}
          coinPrice={chapter.coinPrice}
          requirePreviousChapter={chapter.requirePreviousChapter}
          isAuthenticated={isAuthenticated}
          onRequestUnlock={handleOpenUnlockModal}
          activeBlockIndex={tts.activeBlockIndex}
          activeText={tts.activeText}
          highlighting={tts.highlighting}
          onSelectBlock={tts.playFromBlock}
        />

        {/* Bottom Navigation */}
        <ReaderNavigation
          slug={slug}
          chapterNumber={chapter.chapterNumber}
          totalChapters={chapterList.length}
          prevChapter={chapter.prevChapter}
          nextChapter={chapter.nextChapter}
          theme={theme}
          onOpenChapterModal={openChapterModal}
          onScrollToTop={() => {
            window.scrollTo({ top: 0, behavior: "smooth" });
            document.documentElement?.scrollTo?.({ top: 0, behavior: "smooth" });
            document.body?.scrollTo?.({ top: 0, behavior: "smooth" });
          }}
        />

        {/* Nút mở khung bình luận cạnh phải + Khung bình luận trực tiếp cuối chương + Báo cáo chương */}
        {story?._id && chapter?._id && (
          <div className="mt-8 mb-16 space-y-6">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setShowComments(true)}
                className={`flex-1 p-4 sm:p-5 rounded-2xl border transition-all flex items-center justify-between group cursor-pointer ${
                  commentStyles.commentToggle
                }`}
              >
                <div className="flex items-center gap-3">
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center transition-transform group-hover:scale-105 ${
                      commentStyles.icon
                    }`}
                  >
                    <svg
                      className="w-5 h-5"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={1.8}
                        d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
                      />
                    </svg>
                  </div>
                  <div className="text-left">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold">Mở ngăn bình luận cạnh trang</span>
                      {commentCount > 0 && (
                        <span
                          className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                            commentStyles.count
                          }`}
                        >
                          {commentCount}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                      Vừa đọc truyện vừa theo dõi bình luận song song ở cột phải
                    </p>
                  </div>
                </div>
                <div className="hidden sm:flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-xl border border-current opacity-80 group-hover:opacity-100">
                  <span>Mở ngăn bên</span>
                  <svg
                    className="w-4 h-4 transition-transform group-hover:translate-x-0.5"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M9 5l7 7-7 7"
                    />
                  </svg>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setShowReportChapterModal(true)}
                className={`px-4 py-3.5 rounded-2xl border text-xs font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer shrink-0 ${
                  commentStyles.report
                }`}
                title="Báo cáo chương bị lỗi nội dung hoặc vi phạm"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                </svg>
                <span>Báo lỗi / Vi phạm chương</span>
              </button>
            </div>

            <ChapterCommentSection
              storyId={story._id}
              chapterId={chapter._id}
              chapterNumber={chapter.chapterNumber}
              storyAuthorId={story?.authorId}
              storySlug={slug}
              theme={theme}
            />
          </div>
        )}
      </main>

      {chapter?._id && (
        <ReportContentModal
          isOpen={showReportChapterModal}
          onClose={() => setShowReportChapterModal(false)}
          targetType="CHAPTER"
          targetId={chapter._id}
          targetTitle={`Chương ${chapter.chapterNumber}: ${chapter.title || ""}`}
        />
      )}

      {/* Khung bình luận cạnh phải (Kiểu YouTube Shorts) */}
      {story?._id && chapter?._id && (
        <ReaderCommentDrawer
          isOpen={showComments}
          onClose={() => setShowComments(false)}
          storyId={story._id}
          chapterId={chapter._id}
          chapterNumber={chapter.chapterNumber}
          storyAuthorId={story?.authorId}
          storySlug={slug}
          theme={theme}
        />
      )}

      {/* Modal mục lục */}
      <ReaderChapterModal
        isOpen={showChapterModal}
        onClose={() => setShowChapterModal(false)}
        slug={slug}
        currentChapterNumber={chapter.chapterNumber}
        chapterList={chapterList}
        chapterPage={chapterPage}
        onPageChange={setChapterPage}
        theme={theme}
      />

      {/* Modal xác nhận mua chương & kết quả giao dịch (Task 1) */}
      <ReaderUnlockModal
        isOpen={showUnlockModal}
        storyTitle={story?.title}
        chapterNumber={chapter.chapterNumber}
        chapterTitle={chapter.title}
        coinPrice={chapter.coinPrice || 0}
        walletBalance={myWallet?.balance ?? 0}
        isLoadingWallet={isLoadingWallet}
        isPending={unlockChapterMutation.isPending}
        errorMessage={unlockError}
        unlockResult={unlockResult}
        theme={theme}
        onConfirm={handleConfirmUnlock}
        onClose={() => setShowUnlockModal(false)}
      />
    </div>
  );
};
