"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useAuth } from "@/lib/context/AuthContext";
import { toast } from "@/lib/toast";
import { useForumPosts, useLikePost } from "../queries/useForumQueries";
import { ForumAuthor, ForumError, ForumPagination, forumStaff, staffRoles } from "./ForumShared";
import { ForumContent } from "./ForumContent";
import { ForumShareModal } from "./ForumShareModal";
import { ReportContentModal } from "@/features/reports";
import type { ForumFeedFilters, ForumPost } from "../types";
import {
  PublicDateFilter,
  periodLabel,
  type PublicPeriod,
} from "@/components/statistics/PublicDateFilter";
import forumTeahouse from "@/public/image/banners/forum-teahouse.webp";

const AUTHOR_OPTIONS = [
  { role: undefined, label: "Tất cả" },
  { role: "ADMIN", label: staffRoles.ADMIN.label },
  { role: "MANAGER", label: staffRoles.MANAGER.label },
] as const;

const SORT_OPTIONS = [
  { value: "newest", label: "Mới nhất" },
  { value: "views", label: "Nhiều lượt xem" },
  { value: "likes", label: "Nhiều lượt thích" },
  { value: "comments", label: "Nhiều bình luận" },
] as const;

function ForumCard({
  post,
  onSharePost,
  onReportPost,
}: {
  post: ForumPost;
  onSharePost: (post: ForumPost, onUpdated: (count?: number) => void) => void;
  onReportPost: (post: ForumPost) => void;
}) {
  const { user, isAuthenticated } = useAuth();
  const likeMutation = useLikePost();
  const staff = forumStaff(post);
  const [localLike, setLocalLike] = useState({
    liked: !!post.likedByMe,
    count: post.likeCount ?? 0,
  });
  const [localShareCount, setLocalShareCount] = useState(post.shareCount ?? 0);

  const isOwner = Boolean(user?._id && post.userId?._id === user._id);

  const handleLike = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isAuthenticated) {
      toast.error("Vui lòng đăng nhập để thích bài viết.");
      return;
    }
    const nextLiked = !localLike.liked;
    const nextCount = nextLiked
      ? localLike.count + 1
      : Math.max(0, localLike.count - 1);
    setLocalLike({ liked: nextLiked, count: nextCount });
    likeMutation.mutate({ id: post._id, isLiked: localLike.liked });
  };

  const handleShare = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    onSharePost(post, (newCount) => {
      if (typeof newCount === "number") {
        setLocalShareCount(newCount);
      } else {
        setLocalShareCount((prev) => prev + 1);
      }
    });
  };

  return (
    <article className={`group min-w-0 space-y-4 rounded-2xl border bg-white p-4 transition-colors sm:p-5 ${staff?.border ?? "border-stone-200 hover:border-emerald-700/40"}`}>
      <div className="flex items-center justify-between gap-2 min-w-0">
        <div className="min-w-0 flex-1">
          <ForumAuthor post={post} />
        </div>
        <div className="flex shrink-0 items-center gap-2 sm:gap-3 text-xs text-slate-400">
          <div className="flex items-center gap-1" title="Lượt xem bài viết">
            <svg
              className="h-4 w-4 shrink-0"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.8}
                d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
              />
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.8}
                d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"
              />
            </svg>
            <span className="whitespace-nowrap">
              {(post.viewCount ?? 0).toLocaleString("vi-VN")}{" "}
              <span className="hidden sm:inline">lượt xem</span>
            </span>
          </div>

          {!isOwner && (
            <button
              type="button"
              onClick={() => onReportPost(post)}
              className="rounded-lg p-1 text-stone-600 hover:bg-rose-50 hover:text-rose-500 transition cursor-pointer"
              title="Báo cáo bài viết vi phạm"
              aria-label="Báo cáo bài viết"
            >
              <svg
                className="h-4 w-4"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={1.8}
                  d="M3 21v-4m0 0V5a2 2 0 012-2h6.5l1 1H21l-3 6 3 6h-8.5l-1-1H5a2 2 0 00-2 2zm9-13.5V9"
                />
              </svg>
            </button>
          )}
        </div>
      </div>

      <Link
        href={`/dien-dan/${post.slug || post._id}`}
        className="block min-w-0"
      >
        <h2 className="text-lg font-bold leading-snug text-stone-900 transition group-hover:text-emerald-800 [overflow-wrap:anywhere] sm:text-xl">
          {post.title}
        </h2>
        <div className="mt-2.5 max-w-[68ch]">
          <ForumContent post={post} preview={280} />
        </div>
      </Link>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3.5">
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2.5 text-xs font-medium text-slate-600">
          <button
            type="button"
            onClick={handleLike}
            className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 transition cursor-pointer ${
              localLike.liked
                ? "bg-emerald-50 text-emerald-700 font-bold border border-emerald-200/70"
                : "hover:bg-slate-100 hover:text-slate-900 border border-transparent"
            }`}
            title={localLike.liked ? "Bỏ thích" : "Thích bài viết"}
          >
            <svg
              className={`h-4 w-4 ${localLike.liked ? "fill-current text-emerald-600" : ""}`}
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.8}
                d="M14 10h4.764a2 2 0 011.789 2.894l-3.5 7A2 2 0 0115.263 21h-4.017c-.163 0-.326-.02-.485-.06L7 20m7-10V5a2 2 0 00-2-2h-.095c-.5 0-.905.405-.905.905 0 .714-.211 1.412-.608 2.006L7 11v9m7-10h-2M7 20H5a2 2 0 01-2-2v-6a2 2 0 012-2h2.5"
              />
            </svg>
            <span>{localLike.count.toLocaleString("vi-VN")} Thích</span>
          </button>

          <Link
            href={`/dien-dan/${post.slug || post._id}#forum-comments`}
            className="flex items-center gap-1.5 rounded-xl px-3 py-1.5 transition hover:bg-slate-100 hover:text-slate-900"
            title="Xem và viết bình luận"
          >
            <svg
              className="h-4 w-4"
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
            <span>
              {(post.commentCount ?? 0).toLocaleString("vi-VN")} Bình luận
            </span>
          </Link>

          <button
            type="button"
            onClick={handleShare}
            className="flex items-center gap-1.5 rounded-xl px-3 py-1.5 transition hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
            title="Chia sẻ bài viết"
          >
            <svg
              className="h-4 w-4"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.8}
                d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z"
              />
            </svg>
            <span>{localShareCount.toLocaleString("vi-VN")} Chia sẻ</span>
          </button>
        </div>

        <Link
          href={`/dien-dan/${post.slug || post._id}`}
          className="text-xs font-bold text-emerald-600 hover:text-emerald-700 flex items-center gap-1"
        >
          Đọc chi tiết →
        </Link>
      </div>
    </article>
  );
}

function hasForumFilters(filters: ForumFeedFilters, period: PublicPeriod) {
  return Boolean(
    filters.authorRole ||
    filters.search ||
    filters.sortBy !== "newest" ||
    period.startDate ||
    period.endDate,
  );
}

function ForumResultsSummary({
  posts,
  filters,
  period,
  clearFilters,
}: {
  posts: ReturnType<typeof useForumPosts>;
  filters: ForumFeedFilters;
  period: PublicPeriod;
  clearFilters: () => void;
}) {
  const hasFilters = hasForumFilters(filters, period);
  return (
    <div
      className="flex flex-wrap items-center justify-between gap-2 text-sm text-stone-600"
      aria-live="polite"
    >
      <p>
        {posts.isPending ? (
          "Đang tìm bài viết…"
        ) : posts.isError ? (
          "Chưa tải được kết quả"
        ) : (
          <>
            <strong className="text-stone-900">
              {(posts.data?.pagination.total ?? 0).toLocaleString("vi-VN")} bài
              viết
            </strong>{" "}
            ·{" "}
            {
              SORT_OPTIONS.find((option) => option.value === filters.sortBy)
                ?.label
            }
          </>
        )}
      </p>
      {hasFilters && (
        <button
          type="button"
          onClick={clearFilters}
          className="min-h-10 font-semibold text-emerald-800 hover:underline"
        >
          Xóa bộ lọc
        </button>
      )}
      {(filters.search || period.startDate) && (
        <p className="w-full break-words">
          {filters.search && `Tìm: “${filters.search}”`}
          {filters.search && period.startDate && " · "}
          {period.startDate && `Ngày đăng: ${periodLabel(period)}`}
        </p>
      )}
    </div>
  );
}

export function ForumView() {
  const { isAuthenticated } = useAuth();
  const createPostHref = isAuthenticated
    ? "/tai-khoan/bai-viet/them-moi"
    : "/dang-nhap?returnUrl=/tai-khoan/bai-viet/them-moi";
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState("");
  const [filters, setFilters] = useState<ForumFeedFilters>({
    sortBy: "newest",
  });
  const [period, setPeriod] = useState<PublicPeriod>({});
  const hasFilters = hasForumFilters(filters, period);
  const clearFilters = () => {
    setSearchInput("");
    setFilters({ sortBy: "newest" });
    setPeriod({});
    setPage(1);
  };
  const [sharingState, setSharingState] = useState<{
    post: ForumPost;
    onUpdated: (count?: number) => void;
  } | null>(null);
  const [reportingPost, setReportingPost] = useState<ForumPost | null>(null);

  const posts = useForumPosts("feed", page, undefined, period, filters);
  const displayedPosts = posts.data?.items ?? [];

  return (
    <div className="mx-auto max-w-6xl space-y-7 px-4 py-8 sm:px-6">
      <header
        className="story-banner story-banner-illustrated"
        aria-labelledby="forum-heading"
      >
        <div className="story-banner-art">
          <Image
            src={forumTeahouse}
            alt=""
            fill
            preload
            placeholder="blur"
            sizes="(max-width: 1152px) 100vw, 1104px"
            className="object-cover object-right"
          />
        </div>
        <div className="story-banner-wash" />
        <div className="story-banner-content">
          <p className="story-banner-signature">Diễn đàn StoryVN</p>
          <h1 id="forum-heading">Câu chuyện ngoài trang sách</h1>
          <p className="story-banner-description">
            Chia sẻ cảm nhận, giới thiệu truyện hay và trò chuyện cùng những
            người mê đọc.
          </p>
          <div className="story-banner-actions">
            <Link href={createPostHref} className="story-cta">
              + Viết bài mới
            </Link>
          </div>
        </div>
      </header>

      <section
        aria-label="Lọc bài viết"
        className="rounded-2xl border border-[#e6dbca] bg-white p-3 sm:p-5"
      >
        <div className="flex flex-wrap items-center gap-3">
          <form
            role="search"
            className="flex min-w-0 flex-[1_1_16rem] items-center rounded-xl border border-stone-300 bg-[#faf7f2] p-1 focus-within:border-emerald-700"
            onSubmit={(event) => {
              event.preventDefault();
              setFilters({ ...filters, search: searchInput.trim() });
              setPage(1);
            }}
          >
            <svg
              aria-hidden="true"
              className="ml-2 size-4 shrink-0 text-stone-500"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={1.8}
            >
              <circle cx="10.5" cy="10.5" r="6.5" />
              <path strokeLinecap="round" d="m16 16 4 4" />
            </svg>
            <input
              type="search"
              value={searchInput}
              maxLength={200}
              onChange={(event) => setSearchInput(event.target.value)}
              aria-label="Tìm bài viết hoặc người đăng"
              placeholder="Bài viết, người đăng…"
              className="min-w-0 flex-1 bg-transparent px-2 py-1.5 text-base outline-none sm:text-sm"
            />
            <button
              type="submit"
              aria-label="Tìm kiếm"
              className="shrink-0 rounded-lg bg-[#0d5c46] px-4 py-2 text-sm font-semibold text-white hover:bg-[#084232]"
            >
              Tìm<span className="hidden sm:inline"> kiếm</span>
            </button>
          </form>
          <label className="relative flex min-w-0 flex-[1_1_11rem] items-center rounded-xl border border-stone-200 bg-white text-stone-700 sm:flex-[0_1_12rem]">
            <svg
              aria-hidden="true"
              className="pointer-events-none absolute left-3 size-4"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={1.7}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M4 7h16M7 12h10m-7 5h4"
              />
            </svg>
            <select
              aria-label="Sắp xếp bài viết"
              value={filters.sortBy}
              onChange={(event) => {
                setFilters({
                  ...filters,
                  sortBy: event.target.value as ForumFeedFilters["sortBy"],
                });
                setPage(1);
              }}
              className="min-h-11 w-full min-w-0 appearance-none rounded-xl bg-transparent py-2.5 pl-9 pr-8 text-sm font-medium outline-emerald-700"
            >
              {SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <svg
              aria-hidden="true"
              className="pointer-events-none absolute right-3 size-4"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={1.7}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="m6 9 6 6 6-6"
              />
            </svg>
          </label>
          <div className="contents [&>form]:contents">
            <PublicDateFilter
              label="Thời gian đăng"
              period={period}
              quickRanges
              onApply={(next) => {
                setPeriod(next);
                setPage(1);
              }}
            />
          </div>
        </div>
      </section>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_224px]">
        <section
          id="thao-luan"
          aria-label="Thảo luận diễn đàn"
          className="min-w-0 scroll-mt-24 space-y-5"
        >
          <ForumResultsSummary
            posts={posts}
            filters={filters}
            period={period}
            clearFilters={clearFilters}
          />
          {posts.isPending ? (
            <div className="space-y-4">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4 animate-pulse"
                >
                  <div className="flex items-center gap-3">
                    <div className="h-10 w-10 rounded-full bg-slate-200" />
                    <div className="space-y-2">
                      <div className="h-3.5 w-28 rounded bg-slate-200" />
                      <div className="h-2.5 w-20 rounded bg-slate-100" />
                    </div>
                  </div>
                  <div className="h-5 w-3/4 rounded bg-slate-200" />
                  <div className="h-16 w-full rounded-xl bg-slate-100" />
                </div>
              ))}
            </div>
          ) : posts.isError ? (
            <ForumError retry={() => void posts.refetch()} />
          ) : (
            <>
              {displayedPosts.length === 0 && (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center space-y-3">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
                    <svg
                      className="h-6 w-6"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={1.8}
                        d="M19 20H5a2 2 0 01-2-2V6a2 2 0 012-2h10a2 2 0 012 2v1m2 13a2 2 0 01-2-2V7m2 13a2 2 0 002-2V9a2 2 0 00-2-2h-2m-4-3H9M7 16h6M7 8h6v4H7V8z"
                      />
                    </svg>
                  </div>
                  <p className="text-base font-bold text-slate-900">
                    {filters.search
                      ? `Không tìm thấy bài viết nào khớp với "${filters.search}"`
                      : hasFilters
                        ? "Không tìm thấy bài viết phù hợp."
                        : "Chưa có bài viết nào được xuất bản."}
                  </p>
                  <p className="text-xs text-slate-500">
                    {hasFilters
                      ? "Thử thay đổi từ khóa hoặc bỏ bớt bộ lọc."
                      : "Hãy là người đầu tiên chia sẻ cảm nhận và câu chuyện của bạn!"}
                  </p>
                </div>
              )}
              <div className="space-y-4">
                {displayedPosts.map((post) => (
                  <ForumCard
                    key={post._id}
                    post={post}
                    onSharePost={(p, cb) =>
                      setSharingState({ post: p, onUpdated: cb })
                    }
                    onReportPost={(p) => setReportingPost(p)}
                  />
                ))}
              </div>
              <ForumPagination
                page={page}
                totalPages={posts.data.pagination.totalPages}
                disabled={posts.isFetching}
                onChange={setPage}
              />
            </>
          )}
        </section>

        <aside className="order-first min-w-0 rounded-2xl border border-[#e6dbca] bg-[#f6f1e8] p-3 text-stone-800 lg:sticky lg:top-24 lg:order-last lg:p-4">
          <h2 className="mb-2 text-sm font-bold text-[#0f3d33] lg:text-base">Lọc theo người đăng</h2>
          <div role="group" aria-label="Lọc theo người đăng" className="flex flex-wrap gap-1 lg:flex-col">
            {AUTHOR_OPTIONS.map(({ role, label }) => (
              <button key={label} type="button" aria-pressed={filters.authorRole === role}
                onClick={() => {
                  setFilters({ ...filters, authorRole: role });
                  setPage(1);
                }}
                className="flex min-h-10 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-2 text-xs font-semibold hover:bg-white/80 aria-pressed:bg-[#0d5c46] aria-pressed:text-white sm:text-sm lg:flex-auto lg:justify-start lg:px-3">
                {role && <span aria-hidden="true" className={`hidden size-2 rounded-full ring-1 ring-white/70 sm:block ${role === "ADMIN" ? "bg-emerald-500" : "bg-amber-500"}`} />}
                {label}
              </button>
            ))}
          </div>
          {isAuthenticated && (
            <Link
              href="/tai-khoan/bai-viet"
              className="mt-2 inline-flex min-h-10 w-full items-center border-t border-[#e6dbca] pt-2 text-sm font-semibold text-emerald-800 hover:underline"
            >
              Bài viết của tôi →
            </Link>
          )}
        </aside>
      </div>

      {sharingState && (
        <ForumShareModal
          isOpen={Boolean(sharingState)}
          onClose={() => setSharingState(null)}
          post={sharingState.post}
          onShareSuccess={(newCount) => {
            sharingState.onUpdated(newCount);
          }}
        />
      )}

      {reportingPost && (
        <ReportContentModal
          isOpen={Boolean(reportingPost)}
          onClose={() => setReportingPost(null)}
          targetType="FORUM_POST"
          targetId={reportingPost._id}
          targetTitle={reportingPost.title}
        />
      )}
    </div>
  );
}
