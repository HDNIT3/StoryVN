"use client";

import React from "react";

export type VisibilityFilterTab = "ALL" | "VISIBLE" | "HIDDEN" | "DELETED";
interface Props {
  currentTab: VisibilityFilterTab;
  onTabChange: (tab: VisibilityFilterTab) => void;
  counts?: { total?: number; visible?: number; hidden?: number; deleted?: number };
  onRefresh: () => void;
  isRefreshing?: boolean;
}

export function ModerationFilterTabs({ currentTab, onTabChange, counts, onRefresh, isRefreshing }: Props) {
  const tabs: { key: VisibilityFilterTab; label: string; count?: number }[] = [
    { key: "ALL", label: "Tất cả", count: counts?.total },
    { key: "VISIBLE", label: "Đang hiển thị", count: counts?.visible },
    { key: "HIDDEN", label: "Đang bị ẩn", count: counts?.hidden },
    { key: "DELETED", label: "Đã xóa", count: counts?.deleted },
  ];

  return (
      <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0 scrollbar-none">
        {tabs.map((tab) => {
          const isActive = currentTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => onTabChange(tab.key)}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm sm:text-sm font-medium transition-all shrink-0 cursor-pointer ${
                isActive
                  ? "bg-admin-brand-600 text-white shadow-admin-card"
                  : "bg-gray-100/80 text-gray-600 hover:bg-gray-200/70 hover:text-gray-900"
              }`}
            >
              <span>{tab.label}</span>
              {tab.count !== undefined && (
                <span
                  className={`text-xs px-1.5 py-0.2 rounded-full font-semibold ${
                    isActive
                      ? "bg-white/20 text-white"
                      : "bg-gray-200/90 text-gray-700"
                  }`}
                >
                  {tab.count > 999 ? "999+" : tab.count}
                </span>
              )}
            </button>
          );
        })}

        <button
          type="button"
          onClick={onRefresh}
          disabled={isRefreshing}
          className="ml-auto p-2 text-gray-500 hover:text-gray-900 hover:bg-gray-100 rounded-lg transition-colors cursor-pointer shrink-0 disabled:opacity-50"
          title="Làm mới dữ liệu"
        >
          <svg
            className={`w-4 h-4 ${isRefreshing ? "animate-spin" : ""}`}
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
        </button>
      </div>
  );
}
