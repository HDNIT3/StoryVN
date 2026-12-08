"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import Image from "next/image";
import type { AdminUserItem, AdminUserDetail } from "../../services/admin-user.service";
import type { UserRole } from "@/features/user";
import { ROLE_COLOR, ROLE_LABEL, STATUS_COLOR, STATUS_LABEL } from "./UserTypes";
import { detailText, UserDetailFields, type UserDetailTab } from "./UserDetailFields";
import styles from "./UserDetailModal.module.css";

interface UserDetailModalProps {
  user: AdminUserItem;
  detail?: AdminUserDetail;
  isLoadingDetail?: boolean;
  isDetailError?: boolean;
  onRetryDetail: () => void;
  currentUserRole: UserRole;
  onClose: () => void;
  onBan: (u: AdminUserItem) => void;
  onUnban: (u: AdminUserItem) => void;
  onChangeRole: (u: AdminUserItem, role: UserRole) => void;
}

const tabs: { id: UserDetailTab; label: string }[] = [
  { id: "account", label: "Tài khoản" },
  { id: "author", label: "Hồ sơ tác giả" },
  { id: "request", label: "Yêu cầu tác giả" },
];

export const UserDetailModal: React.FC<UserDetailModalProps> = ({
  user, detail, isLoadingDetail = false, isDetailError = false, onRetryDetail,
  currentUserRole, onClose, onBan, onUnban, onChangeRole,
}) => {
  const [tab, setTab] = useState<UserDetailTab>("account");
  const [closing, setClosing] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const id = useId();
  const roleOptions: UserRole[] = ["USER", "MANAGER"];

  useEffect(() => {
    const dialog = dialogRef.current;
    const previousFocus = document.activeElement;
    const overflow = document.body.style.overflow;
    dialog?.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      if (closeTimer.current) clearTimeout(closeTimer.current);
      dialog?.close();
      document.body.style.overflow = overflow;
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
    };
  }, []);

  const dismiss = (action = onClose) => {
    if (closeTimer.current) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { action(); return; }
    setClosing(true);
    closeTimer.current = setTimeout(action, 160);
  };

  return <dialog ref={dialogRef} aria-labelledby={`${id}-title`} aria-modal="true"
    className={`admin-dialog ${styles.dialog} ${closing ? styles.closing : ""}`}
    style={{ maxHeight: "90dvh", overflow: "hidden" }}
    onCancel={event => { event.preventDefault(); dismiss(); }}
    onKeyDown={event => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); dismiss(); }
    }}
    onClick={event => {
      if (event.target !== event.currentTarget) return;
      const rect = event.currentTarget.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dismiss();
    }}>
    <header className="admin-dialog-header">
      <div className="flex min-w-0 items-center gap-3">
        <div aria-hidden="true" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-admin-brand-500 text-xl font-semibold text-white shadow-admin-card">
          {user.avatarUrl && (/^https?:\/\//i.test(user.avatarUrl) || /^\/(?![\/\\])/.test(user.avatarUrl))
            ? <Image src={user.avatarUrl} alt="" width={48} height={48} className="h-full w-full rounded-2xl object-cover" />
            : (user.displayName || "?").charAt(0).toUpperCase()}
        </div>
        <div className="min-w-0">
          <h2 id={`${id}-title`} className="admin-dialog-title">Chi tiết người dùng</h2>
          <p className="truncate text-sm text-gray-600" title={detailText(user.displayName)}>{detailText(user.displayName)}</p>
          <div className="mt-1 flex flex-wrap gap-1.5">
            <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${ROLE_COLOR[user.role] ?? "bg-gray-100"}`}>{user.role === "ADMIN" ? "Quản trị viên" : ROLE_LABEL[user.role] ?? "Chưa xác định"}</span>
            <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_COLOR[user.status] ?? "bg-gray-100"}`}>{STATUS_LABEL[user.status] ?? "Chưa xác định"}</span>
          </div>
        </div>
      </div>
      <button type="button" autoFocus onClick={() => dismiss()} className="admin-dialog-close" aria-label="Đóng chi tiết người dùng">✕</button>
    </header>

    <div role="tablist" aria-label="Thông tin người dùng" className="grid shrink-0 grid-cols-3 gap-1 border-b border-gray-200 px-3 py-2 sm:px-6">
      {tabs.map((item, index) => <button type="button" key={item.id} role="tab"
        id={`${id}-${item.id}-tab`} aria-selected={tab === item.id} aria-controls={`${id}-panel`}
        tabIndex={tab === item.id ? 0 : -1}
        className={`min-w-0 rounded-lg px-1 py-2 text-xs font-medium sm:text-sm ${tab === item.id ? "bg-admin-brand-50 text-admin-brand-700" : "text-gray-500 hover:bg-gray-50"}`}
        onClick={() => setTab(item.id)}
        onKeyDown={event => {
          let next = index;
          if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
          else if (event.key === "ArrowLeft") next = (index + tabs.length - 1) % tabs.length;
          else if (event.key === "Home") next = 0;
          else if (event.key === "End") next = tabs.length - 1;
          else return;
          event.preventDefault();
          setTab(tabs[next].id);
          document.getElementById(`${id}-${tabs[next].id}-tab`)?.focus();
        }}>{item.label}</button>)}
    </div>

    <div className="admin-dialog-body min-h-0 flex-1" role="tabpanel" key={tab}
      id={`${id}-panel`} aria-labelledby={`${id}-${tab}-tab`} tabIndex={0} aria-busy={isLoadingDetail}>
      {isLoadingDetail ? <p role="status" className="py-8 text-center text-sm text-gray-500">Đang tải thông tin người dùng…</p>
        : isDetailError ? <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-700">
          <p>Không thể tải thông tin người dùng. Vui lòng thử lại.</p>
          <button type="button" onClick={onRetryDetail} className="mt-3 rounded-lg border border-red-200 px-3 py-2 font-medium">Thử lại</button>
        </div>
        : !detail ? <p role="status" className="py-8 text-center text-sm text-gray-500">Chưa có dữ liệu chi tiết người dùng.</p>
        : <UserDetailFields tab={tab} user={user} detail={detail} />}
    </div>

    <footer className="admin-dialog-footer">
      {currentUserRole === "ADMIN" && user.role !== "ADMIN" && user.role !== "AUTHOR" && <div className="flex flex-wrap gap-2" role="group" aria-label="Đổi vai trò">
        {roleOptions.filter(role => role !== user.role).map(role =>
          <button type="button" key={role} onClick={() => dismiss(() => onChangeRole(user, role))}
            className={`border border-current/20 transition-colors hover:opacity-80 ${ROLE_COLOR[role]}`}>
            → {ROLE_LABEL[role]}
          </button>)}
      </div>}
      <div className="flex flex-1 gap-2">
        <button type="button" disabled={user.role === "ADMIN"} onClick={() => dismiss(() => user.status === "BANNED" ? onUnban(user) : onBan(user))}
          className={`flex-1 border transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${user.status === "BANNED" ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100" : "border-red-200 bg-red-50 text-red-600 hover:bg-red-100"}`}>
          {user.status === "BANNED" ? "Mở khóa tài khoản" : "Cấm tài khoản"}
        </button>
        <button type="button" onClick={() => dismiss()} className="bg-gray-100 text-gray-600 transition-colors hover:bg-gray-200">Đóng</button>
      </div>
    </footer>
  </dialog>;
};
