import React from "react";
import Link from "next/link";
import { ListPagination } from "@/components/ui/ListPagination";
import type { PublicChapterItem } from "@/features/chapters";

interface StoryChapterListProps {
  chapters: PublicChapterItem[];
  publicChapterCount: number;
  chapterOrder: "asc" | "desc";
  onToggleOrder: () => void;
  onCommunityShare: (chapter: PublicChapterItem) => void;
  isLoading: boolean;
  isError: boolean;
  slugParam: string;
  search: string;
  onSearchChange: (value: string) => void;
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
}

function formatNumber(num?: number): string {
  if (!num || isNaN(num)) return "0";
  if (num >= 1_000_000) {
    return (num / 1_000_000).toFixed(1).replace(/\.0$/, "") + "M";
  }
  if (num >= 1_000) {
    return (num / 1_000).toFixed(1).replace(/\.0$/, "") + "K";
  }
  return num.toLocaleString("vi-VN");
}

function formatDate(dateStr?: string | null): string {
  if (!dateStr) return "Chưa cập nhật";
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    const day = String(d.getDate()).padStart(2, "0");
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const year = d.getFullYear();
    return `${day}/${month}/${year}`;
  } catch {
    return dateStr;
  }
}

export const StoryChapterList: React.FC<StoryChapterListProps> = ({
  chapters,
  publicChapterCount,
  chapterOrder,
  onToggleOrder,
  onCommunityShare,
  isLoading,
  isError,
  slugParam,
  search, onSearchChange, page, totalPages, onPageChange,
}) => {
  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-3 border-b border-slate-100">
        <div>
          <span className="text-[11px] font-extrabold tracking-widest text-emerald-700 uppercase block mb-1">
            MỤC LỤC
          </span>
          <h3 className="text-xl md:text-2xl font-black text-slate-900 tracking-tight">
            Danh sách chương
          </h3>
        </div>

        <div className="flex items-center gap-3 self-end sm:self-auto">
          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-700">
            {publicChapterCount} chương
          </span>

          <button
            type="button"
            onClick={onToggleOrder}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200/90 rounded-xl shadow-2xs transition-all active:scale-95 cursor-pointer"
            title="Đảo chiều sắp xếp danh sách chương"
          >
            <svg className="w-3.5 h-3.5 text-slate-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 4h13M3 8h9m-9 4h6m4 0l4-4m0 0l4 4m-4-4v12" />
            </svg>
            <span>{chapterOrder === "asc" ? "Chương cũ nhất" : "Chương mới nhất"}</span>
          </button>
        </div>
      </div>

      <input type="search" aria-label="Tìm chương theo tên hoặc số chương" placeholder="Tìm tên hoặc số chương…" value={search} onChange={(event) => onSearchChange(event.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-600" />

      {isLoading && (
        <div className="py-12 text-center text-zinc-500 text-sm">
          <div className="w-6 h-6 border-2 border-zinc-400 border-t-zinc-800 rounded-full animate-spin mx-auto mb-2" />
          Đang tải danh sách chương...
        </div>
      )}

      {isError && (
        <div className="py-8 text-center text-rose-600 text-sm">
          Không thể tải danh sách chương. Vui lòng thử lại sau.
        </div>
      )}

      {!isLoading && !isError && chapters.length === 0 && (
        <div className="py-10 text-center">
          <div className="w-14 h-14 mx-auto mb-3 rounded-2xl bg-zinc-100 text-zinc-400 flex items-center justify-center">
            <svg className="w-7 h-7" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
            </svg>
          </div>
          <h4 className="text-base font-bold text-zinc-900 mb-1">{search.trim() ? "Không tìm thấy chương phù hợp" : "Chưa có chương nào được xuất bản"}</h4>
          <p className="text-sm text-zinc-500 max-w-sm mx-auto">
            {search.trim() ? "Thử tên hoặc số chương khác." : "Theo dõi tác phẩm để nhận thông báo khi có chương mới."}
          </p>
        </div>
      )}

      {!isLoading && !isError && chapters.length > 0 && (
        <div className="border border-slate-200/90 rounded-2xl overflow-hidden divide-y divide-slate-100 bg-white shadow-2xs">
          {chapters.map((chapter) => {
            const isFree = chapter.isFree ?? (!chapter.coinPrice || chapter.coinPrice === 0);
            const isUnlocked = isFree || Boolean(chapter.isUnlocked);

            return (
              <div key={chapter._id} className="flex items-center pr-2 sm:pr-4">
              <Link
                href={`/truyen/${slugParam}/chuong/${chapter.chapterNumber}`}
                className="group flex min-w-0 flex-1 flex-col gap-2 px-3 py-3.5 hover:bg-emerald-50/40 border-l-2 border-l-transparent hover:border-l-emerald-600 transition-colors sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:pl-6"
              >
                <div className="min-w-0 flex-1 flex flex-wrap items-center gap-2.5">
                  <span className="shrink-0 text-sm sm:text-base font-bold text-slate-900 tabular-nums group-hover:text-emerald-700 transition-colors">
                    Chương {chapter.chapterNumber}
                  </span>
                  {chapter.title && (
                    <span className="min-w-0 truncate text-sm sm:text-base text-slate-600 group-hover:text-emerald-800 transition-colors">
                      {chapter.title}
                    </span>
                  )}
                  <span className="shrink-0">
                    {isFree ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200/80 shadow-2xs">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                        Miễn phí
                      </span>
                    ) : isUnlocked ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-sky-50 text-sky-700 border border-sky-200/80 shadow-2xs">
                        <svg className="w-3.5 h-3.5 text-sky-600 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M8 11V7a4 4 0 118 0m-4 8v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2z" />
                        </svg>
                        Đã mở khóa
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-amber-50 text-amber-700 border border-amber-200/80 shadow-2xs">
                        <svg className="w-3.5 h-3.5 text-amber-600 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                        </svg>
                        {(chapter.coinPrice || 0).toLocaleString("vi-VN")} Xu
                      </span>
                    )}
                  </span>
                </div>

                <div className="flex items-center gap-3.5 sm:gap-6 shrink-0">
                  <span
                    className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium text-slate-400 group-hover:text-emerald-700 transition-colors"
                    title={`${(chapter.viewCount || 0).toLocaleString("vi-VN")} lượt đọc`}
                  >
                    <svg className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 text-slate-400 group-hover:text-emerald-600 transition-colors" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                    </svg>
                    <span className="tabular-nums">
                      {formatNumber(chapter.viewCount || 0)}
                    </span>
                  </span>

                  <span
                    className="hidden sm:inline-flex items-center gap-1.5 text-sm font-medium text-slate-400 group-hover:text-emerald-700 transition-colors"
                    title={`${(chapter.wordCount || 0).toLocaleString("vi-VN")} từ`}
                  >
                    <svg className="w-4 h-4 shrink-0 text-slate-400 group-hover:text-emerald-600 transition-colors" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M4 6h16M4 12h10M4 18h13" />
                    </svg>
                    <span className="tabular-nums">
                      {formatNumber(chapter.wordCount || 0)}
                    </span>
                  </span>

                  <span className="text-xs sm:text-sm font-medium text-slate-400 group-hover:text-slate-600 tabular-nums">
                    {formatDate(chapter.createdAt)}
                  </span>
                </div>
              </Link>
              <button
                type="button"
                aria-label={`Chia sẻ chương ${chapter.chapterNumber} lên cộng đồng`}
                title="Chia sẻ lên cộng đồng"
                onClick={() => onCommunityShare(chapter)}
                className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl text-emerald-800 hover:bg-emerald-50 focus-visible:ring-2 focus-visible:ring-emerald-600"
              >
                <svg aria-hidden="true" className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <circle cx="6" cy="12" r="3" /><circle cx="18" cy="5" r="3" /><circle cx="18" cy="19" r="3" />
                  <path d="m8.6 10.5 6.8-4m-6.8 7 6.8 4" />
                </svg>
              </button>
              </div>
            );
          })}
        </div>
      )}
      {!isLoading && !isError && <ListPagination page={page} totalPages={totalPages} onPageChange={onPageChange} label="Phân trang mục lục truyện" />}
    </div>
  );
};
