"use client";

import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { chapterService } from "../../services/chapter.service";
import { chapterKeys } from "../../queries/chapter.keys";
import { useAuth } from "@/lib/context/AuthContext";
import { ListPagination } from "@/components/ui/ListPagination";
import Link from "next/link";
import { READER_THEMES, CHAPTERS_PER_PAGE, type ReaderThemeMode } from "./ReaderThemes";

export interface ChapterModalItem {
  chapterNumber: number;
  title: string;
  isFree?: boolean;
  coinPrice?: number;
  isUnlocked?: boolean;
}

interface ReaderChapterModalProps {
  isOpen: boolean;
  onClose: () => void;
  slug: string;
  currentChapterNumber: number | string;
  theme: ReaderThemeMode;
}

export const ReaderChapterModal: React.FC<ReaderChapterModalProps> = ({
  isOpen,
  onClose,
  slug,
  currentChapterNumber,
  theme,
}) => {
  const { user } = useAuth();
  const [search, setSearch] = useState("");
  const [order, setOrder] = useState<"asc" | "desc">("asc");
  const [requestedPage, setPage] = useState<number | undefined>();
  const params = { page: requestedPage, limit: CHAPTERS_PER_PAGE, order, search: search.trim() || undefined, aroundChapter: requestedPage === undefined && !search.trim() ? Number(currentChapterNumber) : undefined, scope: "reader" as const };
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: [...chapterKeys.bySlug(slug, params), user?._id],
    queryFn: () => chapterService.getChaptersBySlug(slug, params),
    enabled: isOpen && Boolean(slug),
  });
  if (!isOpen) return null;
  const t = READER_THEMES[theme];
  const pagedChapters = data?.data?.items ?? [];
  const chapterPage = data?.data?.page ?? requestedPage ?? 1;
  const totalChapterPages = data?.data?.totalPages ?? 1;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Mục lục chương"
        className={`w-full max-w-lg rounded-3xl border p-5 sm:p-6 shadow-2xl flex flex-col max-h-[85vh] animate-in zoom-in-95 duration-150 ${
          theme === "dark"
            ? "bg-[#282a32] border-zinc-700 text-zinc-100"
            : theme === "vintage"
            ? "bg-[#fcfbf7] border-stone-300 text-stone-800"
            : "bg-white border-zinc-200 text-zinc-900"
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-3 border-b border-inherit/40">
          <div>
            <h3 className="text-base sm:text-lg font-bold">Mục lục chương</h3>
            <p className="text-xs opacity-80">
              {search.trim() ? "Tìm thấy" : "Tổng số"} {data?.data?.total ?? 0} chương
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-inherit/20 text-sm font-bold cursor-pointer opacity-70 hover:opacity-100"
            title="Đóng (Esc)"
            aria-label="Đóng (Esc)"
          >
            ✕
          </button>
        </div>

        <div className="flex flex-wrap gap-2 pt-3">
          <input type="search" aria-label="Tìm chương theo tên hoặc số chương" placeholder="Tìm tên hoặc số chương…" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} className={`min-w-0 flex-1 rounded-xl border px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600 ${theme === "dark" ? "bg-zinc-900 border-zinc-600 text-zinc-100 placeholder:text-zinc-400" : "bg-white border-stone-300 text-zinc-900 placeholder:text-zinc-500"}`} />
          <select aria-label="Thứ tự chương" value={order} onChange={(event) => { setOrder(event.target.value as "asc" | "desc"); setPage(1); }} className={`max-w-full rounded-xl border px-3 py-2 text-xs ${theme === "dark" ? "bg-zinc-900 border-zinc-600 text-zinc-100" : "bg-white border-stone-300 text-zinc-900"}`}>
            <option value="asc">Cũ nhất</option><option value="desc">Mới nhất</option>
          </select>
        </div>
        <div className="flex-1 overflow-y-auto py-3 space-y-1.5 min-h-0">
          {isLoading && <p role="status" className="py-6 text-center text-sm">Đang tải danh sách chương…</p>}
          {isError && <p role="alert" className="py-6 text-center text-sm">Không thể tải danh sách chương. <button type="button" onClick={() => void refetch()} className="underline">Thử lại</button></p>}
          {!isLoading && !isError && pagedChapters.length === 0 && <p className="py-6 text-center text-sm">Không tìm thấy chương phù hợp.</p>}

          {pagedChapters.map((ch) => {
            const isCurrent = Number(ch.chapterNumber) === Number(currentChapterNumber);
            const isFree = ch.isFree ?? (!ch.coinPrice || ch.coinPrice === 0);
            const isUnlocked = isFree || Boolean(ch.isUnlocked);

            return (
              <Link
                key={ch.chapterNumber}
                aria-current={isCurrent ? "page" : undefined}
                href={`/truyen/${slug}/chuong/${ch.chapterNumber}`}
                onClick={onClose}
                className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-xs sm:text-sm transition-all cursor-pointer ${
                  isCurrent ? t.menuItemActive : t.menuItemHover
                }`}
              >
                <div className="min-w-0 flex-1 truncate">
                  <span className="font-semibold truncate">
                    Chương {ch.chapterNumber}: {ch.title}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {isCurrent && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-600 text-white shrink-0">
                      Đang đọc
                    </span>
                  )}
                  {isFree ? (
                    <span className={`text-[10px] font-medium px-2 py-0.5 rounded-md bg-emerald-500/15 ${theme === "dark" ? "text-emerald-300" : "text-emerald-700"}`}>
                      Miễn phí
                    </span>
                  ) : isUnlocked ? (
                    <span className={`text-[10px] font-medium px-2 py-0.5 rounded-md bg-sky-500/15 ${theme === "dark" ? "text-sky-300" : "text-sky-700"}`}>
                      Đã mở
                    </span>
                  ) : (
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-500/15 flex items-center gap-0.5 ${theme === "dark" ? "text-amber-300" : "text-amber-800"}`}>
                      🔒 {(ch.coinPrice || 0).toLocaleString("vi-VN")} Xu
                    </span>
                  )}
                </div>
              </Link>
            );
          })}
        </div>

        {!isError && !isLoading && <ListPagination page={chapterPage} totalPages={totalChapterPages} onPageChange={setPage} label="Phân trang mục lục chương" />}
      </div>
    </div>
  );
};
