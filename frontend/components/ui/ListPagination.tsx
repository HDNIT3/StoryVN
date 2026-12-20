import React from "react";

interface ListPaginationProps {
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  disabled?: boolean;
  label?: string;
}

export function ListPagination({ page, totalPages, onPageChange, disabled, label = "Phân trang" }: ListPaginationProps) {
  if (totalPages <= 1) return null;
  const pages = [...new Set([1, page - 1, page, page + 1, totalPages])]
    .filter(value => value >= 1 && value <= totalPages).sort((a, b) => a - b);
  return (
    <nav aria-label={label} className="flex flex-wrap items-center justify-center gap-1.5 py-4 text-xs sm:text-sm">
      <button type="button" disabled={disabled || page <= 1} onClick={() => onPageChange(page - 1)} className="rounded-lg border border-current/20 px-3 py-2 font-semibold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer">Trước</button>
      {pages.map((value, index) => (
        <React.Fragment key={value}>
          {index > 0 && value > pages[index - 1] + 1 && <span aria-hidden="true">…</span>}
          <button type="button" disabled={disabled} aria-label={`Trang ${value}`} aria-current={page === value ? "page" : undefined} onClick={() => onPageChange(value)} className={`min-w-8 rounded-lg border px-2 py-2 font-semibold disabled:opacity-40 cursor-pointer ${page === value ? "border-emerald-700 bg-emerald-700 text-white" : "border-current/20"}`}>{value}</button>
        </React.Fragment>
      ))}
      <button type="button" disabled={disabled || page >= totalPages} onClick={() => onPageChange(page + 1)} className="rounded-lg border border-current/20 px-3 py-2 font-semibold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer">Sau</button>
    </nav>
  );
}
