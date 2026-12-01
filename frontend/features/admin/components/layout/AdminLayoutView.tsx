"use client";

import React, { useState, useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/lib/context/AuthContext";
import { AdminSidebar } from "./AdminSidebar";
import { AdminHeader } from "./AdminHeader";
import { PageBanner } from "@/components/layout/PageBanner";

interface AdminLayoutViewProps {
  children: React.ReactNode;
}

const ADMIN_ONLY_ROUTES = [
  "/quan-ly/media",
  "/quan-ly/goi-nap",
  "/quan-ly/nguoi-dung",
  "/quan-ly/cau-hinh",
];

export function AdminLayoutView({ children }: AdminLayoutViewProps) {
  const { user, isLoading, isAuthenticated } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [redirecting, setRedirecting] = useState(false);
  const managerOnAdminOnlyRoute =
    user?.role === "MANAGER" &&
    ADMIN_ONLY_ROUTES.some((route) => pathname === route || pathname.startsWith(`${route}/`));

  useEffect(() => {
    if (!isLoading) {
      if (!isAuthenticated) {
        setRedirecting(true);
        router.replace(
          `/dang-nhap?returnUrl=${encodeURIComponent(window.location.pathname)}`
        );
      } else if (user && user.role !== "ADMIN" && user.role !== "MANAGER") {
        setRedirecting(true);
        router.replace("/ho-so");
      } else if (managerOnAdminOnlyRoute) {
        router.replace("/quan-ly");
      }
    }
  }, [isLoading, isAuthenticated, user, pathname, router, managerOnAdminOnlyRoute]);

  if (isLoading || redirecting || managerOnAdminOnlyRoute) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 p-4">
        <div className="flex flex-col items-center gap-4 bg-white p-8 rounded-2xl shadow-sm border border-slate-200/80 max-w-xs w-full text-center">
          <div className="w-10 h-10 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin" />
          <p className="text-sm font-semibold text-slate-700">
            {redirecting || managerOnAdminOnlyRoute ? "Đang chuyển hướng..." : "Đang tải dữ liệu quản trị..."}
          </p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated || !user) return null;
  if (user.role !== "ADMIN" && user.role !== "MANAGER") return null;

  return (
    <div className="story-shell min-h-screen admin-crm-bg flex text-slate-800 antialiased font-sans">
      {/* Sidebar */}
      <AdminSidebar
        collapsed={collapsed}
        onToggle={() => setCollapsed(!collapsed)}
        mobileOpen={mobileOpen}
        onMobileClose={() => setMobileOpen(false)}
      />

      {/* Main Content Area */}
      <div
        className={`flex-1 flex flex-col min-h-screen min-w-0 transition-all duration-300 ${
          collapsed ? "lg:ml-[90px]" : "lg:ml-[290px]"
        }`}
      >
        <AdminHeader onMobileOpen={() => setMobileOpen(true)} />

        {/* Main page content */}
        <main className="admin-page-content flex-1 p-4 sm:p-5 lg:p-6 w-full min-w-0 max-w-full overflow-x-hidden">
          <PageBanner embedded />
          {children}
        </main>
      </div>
    </div>
  );
}
