"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { storyService, storyKeys } from "@/features/stories";
import { chapterService, chapterKeys } from "@/features/chapters";
import { useAuth } from "@/lib/context/AuthContext";
import { useFollowStatus, useToggleFollow } from "@/features/follows";
import { toast } from "@/lib/toast";
import type { SameGenreStoryItem, StoryDetailData } from "@/features/stories";
import { StoryDetailHeader } from "./StoryDetailHeader";
import { StoryDetailTabs } from "./StoryDetailTabs";
import { StoryChapterList } from "./StoryChapterList";
import { CommunityShareDialog, type SharedChapter } from "./CommunityShareDialog";
import { AuthorSidebarCard } from "./AuthorSidebarCard";
import { SameGenreStoriesWidget } from "./SameGenreStoriesWidget";
import { useRecommendations } from "../../queries/useRecommendations";

interface StoryDetailViewProps {
  slug?: string;
  initialStory?: StoryDetailData;
}

function initialStoryDetailTab(tabParam: string | null, commentIdParam: string | null): "about" | "chapters" | "ratings" | "comments" {
  return (    tabParam === "comments" || commentIdParam
      ? "comments"
      : tabParam === "ratings"
      ? "ratings"
      : tabParam === "chapters"
      ? "chapters"
      : "about");
}

export const StoryDetailView: React.FC<StoryDetailViewProps> = ({
  slug: initialSlug,
  initialStory,
}) => {
  const { isAuthenticated, user: currentUser } = useAuth();
  const params = useParams();
  const slugParam =
    initialSlug ||
    (Array.isArray(params?.slug) ? params.slug[0] : (params?.slug as string) || "");

  const searchParams = useSearchParams();
  const tabParam = searchParams.get("tab");
  const commentIdParam = searchParams.get("commentId");

  const [activeTab, setActiveTab] = useState<"about" | "chapters" | "ratings" | "comments">(
    initialStoryDetailTab(tabParam, commentIdParam)
  );

  const tabKey = JSON.stringify([tabParam, commentIdParam]);
  const [previousTabKey, setPreviousTabKey] = useState(tabKey);
  if (previousTabKey !== tabKey) {
    setPreviousTabKey(tabKey);
    if (tabParam === "comments" || commentIdParam) {
      setActiveTab("comments");
    } else if (tabParam === "ratings") {
      setActiveTab("ratings");
    } else if (tabParam === "chapters") {
      setActiveTab("chapters");
    }
  }
  const [chapterOrder, setChapterOrder] = useState<"asc" | "desc">("asc");
  const [chapterPage, setChapterPage] = useState(1);
  const [chapterSearch, setChapterSearch] = useState("");
  const chapterParams = { page: chapterPage, limit: 10, order: chapterOrder, search: chapterSearch.trim() || undefined };

  const {
    data: storyRes,
    isLoading,
    isError,
  } = useQuery({
    queryKey: storyKeys.bySlug(slugParam),
    queryFn: () => storyService.getStoryBySlug(slugParam),
    enabled: !!slugParam,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
    initialData: initialStory
      ? {
          success: true,
          message: "OK",
          data: initialStory,
        }
      : undefined,
  });

  const story = storyRes?.data;
  const { data: recommendations } = useRecommendations(story?._id, Boolean(story?._id));
  const sameGenreStories: SameGenreStoryItem[] = recommendations?.items.length ? recommendations.items : story?.sameGenreStories || [];

  const {
    data: chaptersRes,
    isLoading: isLoadingChapters,
    isError: isErrorChapters,
  } = useQuery({
    queryKey: [...chapterKeys.bySlug(slugParam, chapterParams), currentUser?._id],
    queryFn: () => chapterService.getChaptersBySlug(slugParam, chapterParams),
    enabled: !!slugParam,
  });

  const chapters = chaptersRes?.data?.items || [];
  // Giữ nút đọc từ đầu độc lập với trang và từ khóa của mục lục.
  const firstChapterQuery = { page: 1, limit: 1, order: "asc" as const };
  const { data: firstChapterRes } = useQuery({
    queryKey: chapterKeys.bySlug(slugParam, firstChapterQuery),
    queryFn: () => chapterService.getChaptersBySlug(slugParam, firstChapterQuery),
    enabled: !!slugParam,
    staleTime: 5 * 60 * 1000,
  });
  const firstChapter =
    firstChapterRes?.data?.items?.[0];
  const publicChapterCount = firstChapterRes?.data?.total ?? story?.stats?.chapterCount ?? 0;

  const handleShare = async () => {
    if (typeof window === "undefined" || !story) return;

    const authorName =
      story.author?.penName ||
      story.author?.displayName ||
      story.author?.name ||
      "Tác giả";
    const shareUrl = window.location.href;
    const shareData = {
      title: `${story.title} - ${authorName}`,
      text: `Đọc tác phẩm "${story.title}" của tác giả ${authorName} trên StoryVN nhé:`,
      url: shareUrl,
    };

    if (navigator.share && (!navigator.canShare || navigator.canShare(shareData))) {
      try {
        await navigator.share(shareData);
        return;
      } catch (err: unknown) {
        if (err instanceof Error && err.name === "AbortError") {
          return;
        }
      }
    }

    try {
      await navigator.clipboard.writeText(shareUrl);
      toast.success("Đã sao chép liên kết truyện vào bộ nhớ tạm!");
    } catch {
      toast.error("Không thể sao chép liên kết, vui lòng copy trên thanh địa chỉ.");
    }
  };

  const router = useRouter();
  const [shareTarget, setShareTarget] = useState<{ chapter?: SharedChapter } | null>(null);
  const shareToCommunity = (chapter?: SharedChapter) => {
    if (!isAuthenticated) {
      const target = window.location.pathname + (chapter ? "?tab=chapters" : "");
      router.push(`/dang-nhap?returnUrl=${encodeURIComponent(target)}`);
      return;
    }
    setShareTarget({ chapter });
  };

  const { data: followStoryStatus } = useFollowStatus(
    "STORY",
    story?._id || "",
    Boolean(isAuthenticated && story?._id)
  );
  const isFollowingStory = followStoryStatus?.isFollowing ?? false;

  const { mutate: toggleFollow, isPending: isPendingFollow } = useToggleFollow();

  const handleToggleFollowStory = () => {
    if (!isAuthenticated) {
      toast.info("Vui lòng đăng nhập để theo dõi truyện!");
      router.push(`/dang-nhap?returnUrl=${encodeURIComponent(window.location.pathname)}`);
      return;
    }
    if (!story?._id) return;
    toggleFollow({
      targetType: "STORY",
      targetId: story._id,
    });
  };

  const authorUserId = story?.author?._id;
  const { data: followAuthorStatus, isLoading: isLoadingFollowAuthor } = useFollowStatus(
    "AUTHOR",
    authorUserId || "",
    Boolean(isAuthenticated && authorUserId)
  );
  const isFollowingAuthor = followAuthorStatus?.isFollowing ?? false;

  const handleToggleFollowAuthor = () => {
    if (!isAuthenticated) {
      toast.info("Vui lòng đăng nhập để theo dõi tác giả!");
      router.push(`/dang-nhap?returnUrl=${encodeURIComponent(window.location.pathname)}`);
      return;
    }
    if (!authorUserId) return;
    if (authorUserId === currentUser?._id) {
      toast.warning("Bạn không thể tự theo dõi chính mình!");
      return;
    }
    toggleFollow({
      targetType: "AUTHOR",
      targetId: authorUserId,
    });
  };


  if (isLoading) {
    return (
      <div className="min-h-screen bg-paper py-8">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="h-4 bg-zinc-200 rounded w-48 mb-6 animate-pulse" />

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            <div className="lg:col-span-8 space-y-6">
              <div className="bg-white rounded-3xl p-6 sm:p-8 border border-zinc-200/80 shadow-xs animate-pulse">
                <div className="flex flex-col sm:flex-row gap-6">
                  <div className="w-48 h-64 bg-zinc-200 rounded-2xl shrink-0 mx-auto sm:mx-0" />
                  <div className="flex-1 space-y-4">
                    <div className="h-7 bg-zinc-200 rounded w-3/4" />
                    <div className="h-4 bg-zinc-200 rounded w-1/3" />
                    <div className="flex gap-2">
                      <div className="h-6 bg-zinc-200 rounded-full w-20" />
                      <div className="h-6 bg-zinc-200 rounded-full w-20" />
                    </div>
                    <div className="h-20 bg-zinc-100 rounded-xl" />
                    <div className="h-10 bg-zinc-200 rounded-xl w-40" />
                  </div>
                </div>
              </div>
            </div>

            <div className="lg:col-span-4">
              <div className="bg-white rounded-3xl p-6 border border-zinc-200/80 shadow-xs animate-pulse space-y-4">
                <div className="h-5 bg-zinc-200 rounded w-1/2 mb-4" />
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="flex gap-3">
                    <div className="w-14 h-20 bg-zinc-200 rounded-lg shrink-0" />
                    <div className="flex-1 space-y-2">
                      <div className="h-4 bg-zinc-200 rounded w-3/4" />
                      <div className="h-3 bg-zinc-200 rounded w-1/2" />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (isError || !story) {
    return (
      <div className="min-h-screen bg-paper py-16 flex items-center justify-center px-4">
        <div className="max-w-md w-full bg-white rounded-3xl p-8 border border-zinc-200/80 shadow-sm text-center">
          <div className="w-16 h-16 mx-auto mb-4 rounded-2xl bg-rose-50 text-rose-500 flex items-center justify-center">
            <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
          </div>
          <h2 className="text-xl font-bold text-zinc-900 mb-2">Không tìm thấy tác phẩm</h2>
          <p className="text-sm text-zinc-500 mb-6">
            Truyện với đường dẫn &quot;{slugParam}&quot; có thể chưa được xuất bản công khai hoặc đã bị thay đổi liên kết.
          </p>
          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <Link
              href="/truyen"
              className="px-5 py-2.5 rounded-xl text-sm font-semibold bg-emerald-700 text-white hover:bg-emerald-800 transition-colors shadow-sm"
            >
              Xem danh sách truyện
            </Link>
            <Link
              href="/"
              className="px-5 py-2.5 rounded-xl text-sm font-medium bg-zinc-100 text-zinc-700 hover:bg-zinc-200 transition-colors"
            >
              Về trang chủ
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-paper pb-16">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-5">
        {shareTarget && currentUser && (
          <CommunityShareDialog
            key={currentUser._id}
            story={story}
            chapter={shareTarget.chapter}
            onClose={() => setShareTarget(null)}
          />
        )}
        <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs sm:text-sm text-zinc-500 mb-6 overflow-hidden">
          <Link href="/" className="hover:text-emerald-700 transition-colors shrink-0">
            Trang chủ
          </Link>
          <span className="text-zinc-400">/</span>
          <Link href="/truyen" className="hover:text-emerald-700 transition-colors shrink-0">
            Truyện
          </Link>
          <span className="text-zinc-400">/</span>
          <span className="text-zinc-800 font-medium truncate">{story.title}</span>
        </nav>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-8 space-y-6">
            <StoryDetailHeader
              story={story}
              slugParam={slugParam}
              publicChapterCount={publicChapterCount}
              firstChapter={firstChapter}
              readingContext={recommendations?.readingContext}
              onShare={handleShare}
              onCommunityShare={() => shareToCommunity()}
              isFollowing={isFollowingStory}
              isFollowPending={isPendingFollow}
              onToggleFollow={handleToggleFollowStory}
              onOpenRatings={() => setActiveTab("ratings")}
            />

            <StoryDetailTabs
              story={story}
              activeTab={activeTab}
              onTabChange={setActiveTab}
              publicChapterCount={publicChapterCount}
            >
              <StoryChapterList
                onCommunityShare={shareToCommunity}
                chapters={chapters}
                publicChapterCount={publicChapterCount}
                chapterOrder={chapterOrder}
                onToggleOrder={() => { setChapterOrder((prev) => (prev === "asc" ? "desc" : "asc")); setChapterPage(1); }}
                search={chapterSearch}
                onSearchChange={(value) => { setChapterSearch(value); setChapterPage(1); }}
                page={chaptersRes?.data?.page ?? chapterPage}
                totalPages={chaptersRes?.data?.totalPages ?? 1}
                onPageChange={setChapterPage}
                isLoading={isLoadingChapters}
                isError={isErrorChapters}
                slugParam={slugParam}
              />
            </StoryDetailTabs>
          </div>

          <div className="lg:col-span-4 space-y-6">
            <AuthorSidebarCard
              author={story.author}
              isFollowingAuthor={isFollowingAuthor}
              isFollowAuthorPending={isLoadingFollowAuthor || isPendingFollow}
              onToggleFollowAuthor={handleToggleFollowAuthor}
            />
            <SameGenreStoriesWidget
              sameGenreStories={sameGenreStories}
              genres={story.genres}
              personalized={Boolean(recommendations?.personalized && recommendations.items.length)}
              recommended={Boolean(recommendations?.items.length)}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
