"use client";

import React, { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/context/AuthContext";
import { useConfirmDialog } from "@/components/ui/ConfirmDialog";
import { getApiErrorMessage } from "@/lib/api";
import { toast } from "@/lib/toast";
import { useUserAuthorStatus } from "../queries/useUserQueries";
import { ProfileUserCard } from "./ProfileUserCard";
import { ProfileRolePanels } from "./ProfileRolePanels";
import { ProfileForumPostsSection } from "./ProfileForumPostsSection";

export function ProfileView() {
  const { user, logout, logoutAllDevices, refreshUser } = useAuth();
  const router = useRouter();
  const confirm = useConfirmDialog();
  const [isLoggingOutAll, setIsLoggingOutAll] = useState(false);
  const logoutAllPending = useRef(false);

  const { data: authorData } = useUserAuthorStatus(
    !!user && (user.role === "USER" || user.role === "AUTHOR")
  );

  if (!user) return null;

  const handleLogout = async () => {
    await logout();
    router.push("/dang-nhap");
  };

  const handleLogoutAllDevices = async () => {
    if (logoutAllPending.current) return;
    const initiatingUserId = user._id;
    logoutAllPending.current = true;
    try {
      const accepted = await confirm({
        title: "Đăng xuất tất cả thiết bị?",
        description: "Tất cả phiên đăng nhập, bao gồm thiết bị hiện tại, sẽ kết thúc. Bạn cần đăng nhập lại để tiếp tục sử dụng tài khoản.",
        confirmLabel: "Đăng xuất tất cả thiết bị",
        variant: "default",
      });
      if (!accepted) return;
      setIsLoggingOutAll(true);
      if (await logoutAllDevices(initiatingUserId)) {
        toast.success("Đã đăng xuất tất cả thiết bị.");
        router.replace("/dang-nhap");
      } else {
        toast.warning("Tài khoản đăng nhập đã thay đổi. Vui lòng xác nhận lại trên tài khoản hiện tại.");
      }
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, "Không thể đăng xuất tất cả thiết bị. Vui lòng thử lại."));
    } finally {
      logoutAllPending.current = false;
      setIsLoggingOutAll(false);
    }
  };

  const authorRequest = authorData?.request;
  const authorProfile = authorData?.authorProfile;

  return (
    <div className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-10">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Cột trái: Thông tin tài khoản chính */}
        <div className="lg:col-span-5 xl:col-span-4 space-y-6">
          <ProfileUserCard
            user={user}
            onEditProfile={() => router.push("/ho-so/chinh-sua")}
            onChangePassword={() => router.push("/ho-so/chinh-sua#doi-mat-khau")}
            onLogout={handleLogout}
            onLogoutAllDevices={handleLogoutAllDevices}
            isLoggingOutAll={isLoggingOutAll}
            onRefreshUser={refreshUser}
          />
        </div>

        {/* Cột phải: Thông tin mở rộng & Quyền tác giả / Quản lý */}
        <div className="lg:col-span-7 xl:col-span-8">
          <ProfileRolePanels
            user={user}
            authorProfile={authorProfile}
            authorRequest={authorRequest}
          />
        </div>
      </div>

      {/* Section: Bài viết diễn đàn của tôi */}
      <ProfileForumPostsSection />
    </div>
  );
}
