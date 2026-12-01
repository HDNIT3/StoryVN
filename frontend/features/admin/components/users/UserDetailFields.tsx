import type { ReactNode } from "react";
import type { AdminUserDetail, AdminUserItem } from "../../services/admin-user.service";
import { ROLE_LABEL, STATUS_LABEL } from "./UserTypes";

const EMPTY = "Chưa cập nhật";
const dateFormatter = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
});

export function detailText(value: unknown): string {
  return typeof value === "string" && value.trim() ? value.trim() : EMPTY;
}

function date(value?: string | null) {
  if (!value) return EMPTY;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? EMPTY : dateFormatter.format(parsed);
}

function count(value?: number | null) {
  return typeof value === "number" && Number.isFinite(value) ? value.toLocaleString("vi-VN") : EMPTY;
}

function bankNumber(value?: string | null) {
  const account = typeof value === "string" ? value.trim() : "";
  if (!account) return EMPTY;
  return `••••${account.length > 4 ? account.slice(-4).replace(/•/g, "") : ""}`;
}

function url(value?: string | null) {
  const text = detailText(value);
  if (text === EMPTY) return text;
  try {
    const parsed = new URL(text);
    if (["https:", "http:"].includes(parsed.protocol)) {
      return <a href={parsed.href} target="_blank" rel="noopener noreferrer" className="text-admin-brand-700 underline underline-offset-2">{text}</a>;
    }
  } catch { /* Invalid URLs remain plain text. */ }
  return text;
}

function Field({ label, children, wide = false }: { label: string; children: ReactNode; wide?: boolean }) {
  return <div className={`min-w-0 rounded-xl bg-gray-50 p-3.5 ${wide ? "sm:col-span-2" : ""}`}>
    <dt className="mb-1 text-xs font-medium text-gray-500">{label}</dt>
    <dd className="whitespace-pre-wrap text-sm font-medium text-gray-800 [overflow-wrap:anywhere]">{children}</dd>
  </div>;
}

export type UserDetailTab = "account" | "author" | "request";
const requestStatus: Record<string, string> = { PENDING: "Chờ duyệt", APPROVED: "Đã duyệt", REJECTED: "Đã từ chối" };

export function UserDetailFields({ tab, user, detail }: { tab: UserDetailTab; user: AdminUserItem; detail?: AdminUserDetail }) {
  const profile = detail?.authorProfile;
  const request = detail?.authorRequest;
  const manager = detail?.managerProfile;
  if (tab === "account") return <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
    <Field label="Tên hiển thị">{detailText(user.displayName)}</Field>
    <Field label="Địa chỉ email">{detailText(user.email)}</Field>
    <Field label="Mã người dùng">{detailText(user._id)}</Field>
    <Field label="Vai trò">{user.role === "ADMIN" ? "Quản trị viên" : ROLE_LABEL[user.role] ?? "Chưa xác định"}</Field>
    <Field label="Trạng thái tài khoản">{STATUS_LABEL[user.status] ?? "Chưa xác định"}</Field>
    <Field label="Ảnh đại diện">{url(user.avatarUrl)}</Field>
    <Field label="Ngày tạo">{date(user.createdAt)}</Field>
    <Field label="Cập nhật lần cuối">{date(user.updatedAt)}</Field>
    {manager && <>
      <Field label="Trạng thái hồ sơ quản lý">{manager.status === "ACTIVE" ? "Hoạt động" : manager.status === "INACTIVE" ? "Ngừng hoạt động" : "Chưa xác định"}</Field>
      <Field label="Thể loại phụ trách">{manager.genreIds?.map(genre => detailText(genre?.name)).join(", ") || EMPTY}</Field>
    </>}
  </dl>;

  const info = tab === "author" ? profile : request;
  if (!info) return <p role="status" className="rounded-xl border border-dashed border-gray-200 p-6 text-center text-sm text-gray-500">
    {tab === "author" ? "Chưa có hồ sơ tác giả." : "Chưa có yêu cầu tác giả."}
  </p>;

  return <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
    <Field label="Bút danh">{detailText(info.penName)}</Field>
    {tab === "author" ? <Field label="Trạng thái hồ sơ">{profile?.status === "ACTIVE" ? "Hoạt động" : profile?.status === "INACTIVE" ? "Ngừng hoạt động" : "Chưa xác định"}</Field>
      : <Field label="Trạng thái yêu cầu">{requestStatus[request?.status ?? ""] ?? "Chưa xác định"}</Field>}
    <Field label="Tiểu sử" wide>{detailText(info.biography)}</Field>
    <Field label="Trang web" wide>{url(info.website)}</Field>
    <Field label="Liên kết Facebook">{url(info.socialLinks?.facebook)}</Field>
    <Field label="Liên kết TikTok">{url(info.socialLinks?.tiktok)}</Field>
    {tab === "author" && <>
      <Field label="Đường dẫn tác giả">{detailText(profile?.slug)}</Field>
      <Field label="Ảnh bìa">{url(profile?.coverUrl)}</Field>
      <Field label="Số người theo dõi">{count(profile?.followerCount)}</Field>
      <Field label="Số truyện">{count(profile?.storyCount)}</Field>
      <Field label="Tổng lượt xem">{count(profile?.totalViews)}</Field>
    </>}
    {tab === "request" && <>
      <Field label="Lý do đăng ký" wide>{detailText(request?.reason)}</Field>
      <Field label="Ghi chú xét duyệt" wide>{detailText(request?.adminNote)}</Field>
      <Field label="Ngày xử lý">{date(request?.processedAt)}</Field>
    </>}
    <Field label="Ngân hàng">{detailText(info.bankName)}</Field>
    <Field label="Số tài khoản (đã che)">{bankNumber(info.bankAccountNumber)}</Field>
    <Field label="Chủ tài khoản (đã che)">{detailText(info.bankAccountName) === EMPTY ? EMPTY : "••••"}</Field>
    <Field label="Ngày tạo">{date(info.createdAt)}</Field>
    <Field label="Cập nhật lần cuối">{date(info.updatedAt)}</Field>
  </dl>;
}
