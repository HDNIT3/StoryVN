"use client";

import { ModerationFilterTabs } from "../common/ModerationFilterTabs";

import React from "react";
import type { AdminRatingCounts } from "../../types/rating.types";

export type RatingFilterTab = "ALL" | "VISIBLE" | "HIDDEN" | "DELETED";

interface RatingFilterBarProps {
  currentTab: RatingFilterTab;
  onTabChange: (tab: RatingFilterTab) => void;
  counts?: AdminRatingCounts;
  selectedStar?: number;
  onStarChange: (star?: number) => void;
  search: string;
  onSearchChange: (search: string) => void;
  sort: "NEWEST" | "OLDEST" | "HIGHEST" | "LOWEST";
  onSortChange: (sort: "NEWEST" | "OLDEST" | "HIGHEST" | "LOWEST") => void;
  onRefresh: () => void;
  isRefreshing?: boolean;
}

export function RatingFilterBar({
  currentTab,
  onTabChange,
  counts,
  selectedStar,
  onStarChange,
  search,
  onSearchChange,
  sort,
  onSortChange,
  onRefresh,
  isRefreshing,
}: RatingFilterBarProps) {


  return (
    <div className="admin-filter-bar bg-white rounded-2xl border border-gray-200 p-4 space-y-4 shadow-admin-card">
      <ModerationFilterTabs currentTab={currentTab} onTabChange={onTabChange} counts={counts} onRefresh={onRefresh} isRefreshing={isRefreshing} />

      {/* Filter controls: Search, Star filter, and Sort */}
      <div className="flex flex-col sm:flex-row gap-3 items-center justify-between flex-wrap">
        {/* Search */}
        <div className="relative w-full sm:w-72">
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
            placeholder="Tìm theo nhận xét, người dùng..."
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            className="w-full pl-9 pr-3.5 py-2 text-sm sm:text-sm bg-gray-50 border border-gray-200 rounded-lg focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-admin-brand-500/20 focus:border-admin-brand-500 transition-all placeholder:text-gray-400"
          />
        </div>

        {/* Right filters: Star and Sort */}
        <div className="flex items-center gap-3 w-full sm:w-auto justify-between sm:justify-end">
          {/* Star filter */}
          <div className="flex items-center gap-1.5 text-xs">
            <span className="text-gray-500 font-medium">Số sao:</span>
            <select
              value={selectedStar ?? ""}
              onChange={(e) => onStarChange(e.target.value ? Number(e.target.value) : undefined)}
              className="px-2.5 py-1.5 bg-gray-50 border border-gray-200 rounded-lg font-semibold text-gray-700 focus:outline-hidden focus:ring-2 focus:ring-admin-brand-500/20 focus:border-admin-brand-500 cursor-pointer"
            >
              <option value="">Tất cả</option>
              <option value="5">5 ★ (Rất tốt)</option>
              <option value="4">4 ★ (Tốt)</option>
              <option value="3">3 ★ (Bình thường)</option>
              <option value="2">2 ★ (Kém)</option>
              <option value="1">1 ★ (Rất tệ)</option>
            </select>
          </div>

          {/* Sort */}
          <div className="flex items-center gap-1.5 text-xs">
            <span className="text-gray-500 font-medium">Sắp xếp:</span>
            <select
              value={sort}
              onChange={(e) => onSortChange(e.target.value as RatingFilterBarProps["sort"])}
              className="px-2.5 py-1.5 bg-gray-50 border border-gray-200 rounded-lg font-semibold text-gray-700 focus:outline-hidden focus:ring-2 focus:ring-admin-brand-500/20 focus:border-admin-brand-500 cursor-pointer"
            >
              <option value="NEWEST">Mới nhất</option>
              <option value="OLDEST">Cũ nhất</option>
              <option value="HIGHEST">Điểm cao nhất</option>
              <option value="LOWEST">Điểm thấp nhất</option>
            </select>
          </div>
        </div>
      </div>
    </div>
  );
}

