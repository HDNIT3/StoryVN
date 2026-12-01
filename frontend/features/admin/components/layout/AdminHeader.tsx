"use client";

import React, { useMemo } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { NotificationBell } from "@/components/layout/header/NotificationBell";
import { useAuth } from "@/lib/context/AuthContext";

interface AdminHeaderProps {
  onMobileOpen: () => void;
}

const ROUTE_TITLES: Record<string, { title: string; subtitle: string }> = {
  "/quan-ly/cau-hinh": { title: "Quản lý cấu hình hệ thống", subtitle: "Xem và cập nhật các tham số cấu hình" },
  "/quan-ly/thong-ke-truyen": { title: "Truyện & tác giả", subtitle: "Theo dõi tác phẩm, chương truyện và hoạt động sáng tác" },
  "/quan-ly": { title: "Tổng quan Quản trị", subtitle: "Thống kê thời gian thực, biểu đồ doanh thu và vận hành hệ thống StoryVN" },
  "/quan-ly/duyet-tac-gia": { title: "Duyệt hồ sơ tác giả", subtitle: "Xét duyệt yêu cầu trở thành tác giả" },
  "/quan-ly/truyen": { title: "Quản lý tác phẩm truyện", subtitle: "Kiểm duyệt, quản lý hiển thị và nội dung truyện" },
  "/quan-ly/chuong": { title: "Kiểm duyệt chương", subtitle: "Phê duyệt các chương mới gửi từ tác giả" },
  "/quan-ly/nguoi-dung": { title: "Quản lý người dùng", subtitle: "Danh sách tài khoản, phân quyền và khóa/mở khóa" },
  "/quan-ly/the-loai": { title: "Quản lý thể loại", subtitle: "Danh mục thể loại truyện trên nền tảng" },
  "/quan-ly/the-tag": { title: "Quản lý thẻ tag", subtitle: "Danh sách từ khóa & tag phân loại" },
  "/quan-ly/binh-luan": { title: "Kiểm duyệt bình luận", subtitle: "Xử lý báo cáo và lọc bình luận vi phạm" },
  "/quan-ly/danh-gia": { title: "Quản lý đánh giá", subtitle: "Theo dõi phản hồi và đánh giá truyện của độc giả" },
  "/quan-ly/dien-dan": { title: "Quản lý diễn đàn", subtitle: "Kiểm duyệt bài viết thảo luận và cộng đồng" },
  "/quan-ly/bao-cao": { title: "Báo cáo vi phạm", subtitle: "Xử lý các báo cáo vi phạm nội dung từ độc giả" },
  "/quan-ly/ho-tro": { title: "Tiếp nhận hỗ trợ", subtitle: "Giải đáp thắc mắc và gửi phản hồi qua Email cho người dùng" },
  "/quan-ly/goi-nap": { title: "Quản lý gói nạp xu", subtitle: "Cấu hình mệnh giá, ưu đãi và tỷ giá xu" },
  "/quan-ly/giao-dich": { title: "Lịch sử giao dịch", subtitle: "Nhật ký nạp tiền, mua chương và đổi thưởng" },
  "/quan-ly/media": { title: "Thư viện phương tiện", subtitle: "Quản lý file ảnh bìa, avatar đã tải lên" },
};

export function AdminHeader({ onMobileOpen }: AdminHeaderProps) {
  const { user } = useAuth();
  const pathname = usePathname();

  const currentRouteInfo = useMemo(() => {
    return ROUTE_TITLES[pathname] || {
      title: user?.role === "ADMIN" ? "Bảng Quản trị Hệ thống" : "Bảng Quản lý Nội dung",
      subtitle: "Hệ thống quản lý StoryVN CRM",
    };
  }, [pathname, user?.role]);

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
      {/* Mobile hamburger + Page Breadcrumbs */}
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

        {/* Breadcrumb & Section Name */}
        <div className="flex flex-col min-w-0">
          <div className="flex items-center gap-2 text-sm font-medium text-gray-500 truncate">
            <span className="hidden sm:inline">Quản trị</span>
            <span className="hidden sm:inline text-slate-300">/</span>
            <span className="text-slate-700 font-semibold truncate">{currentRouteInfo.title}</span>
          </div>
          <p className="mt-1 text-xs text-gray-500 hidden md:block truncate">
            {currentRouteInfo.subtitle}
          </p>
        </div>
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

        {/* Status indicator */}
        <div className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-100">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
          <span>Hệ thống ổn định</span>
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
