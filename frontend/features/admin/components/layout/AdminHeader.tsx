"use client";

import React, { useMemo } from "react";
import Link from "next/link";
import Image from "next/image";
import { NotificationBell } from "@/components/layout/header/NotificationBell";
import { useAuth } from "@/lib/context/AuthContext";

interface AdminHeaderProps {
  onMobileOpen: () => void;
}

export function AdminHeader({ onMobileOpen }: AdminHeaderProps) {
  const { user } = useAuth();
  const todayStr = useMemo(() => {
    return new Date().toLocaleDateString("vi-VN", {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
    });
  }, []);

  if (!user) return null;

  return (
    <header className="sticky top-0 z-40 admin-crm-header min-h-20 px-4 sm:px-6 py-3 sm:py-4 flex items-center justify-between gap-3 border-b border-gray-200">
      {/* Mobile navigation */}
      <div className="flex items-center gap-2.5 sm:gap-3.5 min-w-0">
        <button
          onClick={onMobileOpen}
          className="lg:hidden p-2 rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
          aria-label="Mở menu điều hướng"
        >
          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>

        {/* Mobile Logo Link to Client */}
        <Link
          href="/"
          className="lg:hidden flex items-center shrink-0 active:scale-95 transition-transform"
          title="StoryVN - Về trang chủ"
        >
          <div className="relative w-7 h-7 rounded-lg overflow-hidden border border-slate-200 shadow-2xs shrink-0">
            <Image
              src="/image/story-book.svg"
              alt="StoryVN"
              width={28}
              height={28}
              className="w-full h-full object-cover"
            />
          </div>
        </Link>

      </div>

      {/* Right actions */}
      <div className="flex items-center gap-2 sm:gap-3 shrink-0">
        {/* Live Date Badge (Desktop) */}
        <div className="hidden xl:flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-gray-500 bg-gray-50 border border-gray-200 capitalize">
          <svg className="w-3.5 h-3.5 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
          </svg>
          <span>{todayStr}</span>
        </div>

        {/* Return to public site */}
        <Link
          href="/"
          className="text-sm font-medium text-gray-600 hover:text-[#52775b] flex items-center gap-2 px-3 py-2.5 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 transition-colors"
        >
          <svg className="w-3.5 h-3.5 text-slate-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6"
            />
          </svg>
          <span className="hidden sm:inline">Xem trang chủ</span>
        </Link>

        {/* Notification Bell */}
        <NotificationBell size="lg" className="rounded-full border border-gray-200 bg-gray-50 text-gray-500 hover:bg-gray-100" />

        {/* User Avatar Chip */}
        <Link
          href="/ho-so"
          className="flex items-center gap-3 px-1 py-1 rounded-lg bg-white transition-colors cursor-pointer group"
          title={`Đang đăng nhập: ${user.displayName}`}
        >
          <div className="w-10 h-10 rounded-full bg-[#edf2e9] flex items-center justify-center text-sm font-semibold text-[#52775b] shrink-0 overflow-hidden">
            {user.avatarUrl ? (
              <Image
                src={user.avatarUrl}
                alt={user.displayName}
                width={40}
                height={40}
                className="rounded-full object-cover w-full h-full"
              />
            ) : (
              (user.displayName || "A").charAt(0).toUpperCase()
            )}
          </div>
          <span className="text-sm font-medium text-gray-700 max-w-[120px] truncate hidden sm:inline group-hover:text-[#52775b]">
            {user.displayName}
          </span>
        </Link>
      </div>
    </header>
  );
}
