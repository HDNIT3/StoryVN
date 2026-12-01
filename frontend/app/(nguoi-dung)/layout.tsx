"use client";

import React, { useEffect } from "react";
import { useRouter, usePathname } from "next/navigation";
import { useAuth } from "@/lib/context/AuthContext";
import { SmartHeader } from "@/components/layout/header";
import { Footer } from "@/components/layout/Footer";
import { PageBanner } from "@/components/layout/PageBanner";

export default function NguoiDungLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { isLoading, isAuthenticated } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  const isPublicGuestAllowed =
    pathname === "/dien-dan" || pathname?.startsWith("/dien-dan/");

  useEffect(() => {
    if (!isLoading && !isAuthenticated && !isPublicGuestAllowed) {
      router.replace(
        `/dang-nhap?returnUrl=${encodeURIComponent(window.location.pathname)}`
      );
    }
  }, [isLoading, isAuthenticated, isPublicGuestAllowed, router]);

  if (isLoading && !isPublicGuestAllowed) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-50">
        <div className="flex flex-col items-center gap-4">
          <div className="w-10 h-10 border-4 border-sky-500 border-t-transparent rounded-full animate-spin" />
          <p className="text-sm text-zinc-400">Đang tải...</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated && !isPublicGuestAllowed) return null;

  // Khu vực dashboard sáng tác tác giả có sidebar riêng, các trang tài khoản người dùng (hồ sơ, lịch sử đọc, đăng ký tác giả...) hiển thị Footer
  const isAuthorDashboard =
    pathname?.startsWith("/tac-gia") && !pathname?.startsWith("/tac-gia/dang-ky");

  return (
    <div className="story-shell min-h-screen flex flex-col overflow-x-clip">
      <SmartHeader />
      {!isAuthorDashboard && <PageBanner />}
      <main className="flex-1 w-full min-w-0 overflow-x-clip">{children}</main>
      {!isAuthorDashboard && <Footer />}
    </div>
  );
}
