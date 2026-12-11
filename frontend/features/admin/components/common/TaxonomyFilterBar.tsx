"use client";

import React from "react";
import { Button } from "@/components/ui";

export type TaxonomyStatus = "ALL" | "ACTIVE" | "INACTIVE";

export interface TaxonomyFilterBarProps {
  search: string;
  onSearchChange: (value: string) => void;
  statusFilter: TaxonomyStatus;
  onStatusFilterChange: (status: TaxonomyStatus) => void;
  isLoading: boolean;
  totalItems: number;
  onRefresh: () => void;
}

interface Props extends TaxonomyFilterBarProps { searchPlaceholder: string; entityLabel: string }

export function TaxonomyFilterBar({
  searchPlaceholder,
  entityLabel,
  search,
  onSearchChange,
  statusFilter,
  onStatusFilterChange,
  isLoading,
  totalItems,
  onRefresh,
}: Props) {
  return (
    <div className="admin-filter-bar bg-white p-4 rounded-2xl border border-gray-200 shadow-admin-card flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
      {/* Ô tìm kiếm & Bộ lọc trạng thái */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 flex-1">
        <div className="relative flex-1 max-w-md">
          <svg
            className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
            />
          </svg>
          <input
            type="text"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder}
            className="w-full pl-10 pr-8 py-2 text-sm bg-gray-50 border border-gray-200 rounded-lg text-gray-800 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-admin-brand-500/20 focus:border-admin-brand-500 transition-colors"
          />
          {search && (
            <button
              onClick={() => onSearchChange("")}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 text-sm"
              title="Xóa tìm kiếm"
            >
              ✕
            </button>
          )}
        </div>

        {/* Lọc trạng thái */}
        <select
          value={statusFilter}
          onChange={(e) =>
            onStatusFilterChange(e.target.value as TaxonomyStatus)
          }
          className="py-2 px-3 text-sm bg-gray-50 border border-gray-200 rounded-lg text-gray-700 focus:outline-none focus:ring-2 focus:ring-admin-brand-500/20 focus:border-admin-brand-500 transition-colors cursor-pointer"
        >
          <option value="ALL">Tất cả trạng thái</option>
          <option value="ACTIVE">Đang hoạt động</option>
          <option value="INACTIVE">Tạm khóa / Ẩn</option>
        </select>
      </div>

      {/* Tổng số & Nút làm mới */}
      <div className="flex items-center justify-between md:justify-end gap-3 shrink-0">
        <span className="text-xs text-gray-500 font-medium">
          Tổng cộng: <strong className="text-gray-800 font-semibold">{totalItems}</strong> {entityLabel}
        </span>

        <Button
          variant="outline"
          size="sm"
          onClick={onRefresh}
          className="border-gray-200 text-gray-700 hover:bg-gray-50 hover:border-gray-300"
          leftIcon={
            <svg
              className={`w-4 h-4 text-gray-500 ${isLoading ? "animate-spin" : ""}`}
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
              />
            </svg>
          }
        >
          Làm mới
        </Button>
      </div>
    </div>
  );
}
