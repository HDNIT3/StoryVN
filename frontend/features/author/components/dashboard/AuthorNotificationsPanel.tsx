"use client";

import { getApiErrorMessage } from "@/lib/api";
import { useEffect, useRef, useState } from "react";
import {
  useMyNotifications,
  useUnreadNotificationsCount,
  useMarkNotificationAsRead,
  useMarkAllNotificationsAsRead,
  type Notification,
} from "@/features/notifications";
import {
  hasNotificationTarget,
  useNotificationNavigation,
} from "@/features/notifications/hooks/useNotificationNavigation";
import { toast } from "@/lib/toast";

const filters = [
  { value: "all", label: "Tất cả" },
  { value: "unread", label: "Chưa đọc" },
  { value: "read", label: "Đã đọc" },
] as const;

function useAuthorNotificationsPanelState() {
  const [filter, setFilter] =
    useState<(typeof filters)[number]["value"]>("all");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Notification | null>(null);
  const detailsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    detailsRef.current?.focus();
  }, [selected?._id]);
  const { data, isPending, isError, isFetching, isPlaceholderData, refetch } =
    useMyNotifications({
      page,
      limit: 5,
      ...(filter === "all" ? {} : { isRead: filter === "read" }),
    });
  const unread = useUnreadNotificationsCount();
  const markRead = useMarkNotificationAsRead();
  const markAll = useMarkAllNotificationsAsRead();
  const navigate = useNotificationNavigation();
  const busy = isFetching || markRead.isPending || markAll.isPending;
  const pagination = data?.pagination;

  async function openNotification(notification: Notification) {
    setSelected(notification);
    if (!notification.isRead) {
      try {
        await markRead.mutateAsync(notification._id);
        setSelected({ ...notification, isRead: true });
      } catch (err) {
        toast.error(getApiErrorMessage(err, "Không thể đánh dấu đã đọc. Vui lòng thử lại."));
      }
    }
  }

  // A mutation can remove the last item on a filtered page. Keep a way back
  // without displaying placeholder rows from the previous filter as new data.
  const items = isPlaceholderData ? [] : (data?.items ?? []);


 return { filter, setFilter, page, setPage, selected, setSelected, detailsRef, data, isPending, isError, isFetching, isPlaceholderData, refetch, unread, markRead, markAll, navigate, busy, pagination, openNotification, items };
}

function notificationDetails(view: ReturnType<typeof useAuthorNotificationsPanelState>) {
const { selected, detailsRef, setSelected, markRead, openNotification, navigate } = view;
return (selected && (
        <div
          ref={detailsRef}
          tabIndex={-1}
          role="region"
          className="space-y-3 border-t border-sky-100 bg-sky-50/40 p-4"
          aria-label="Nội dung thông báo"
        >
          <div className="flex items-start justify-between gap-3">
            <h4 className="break-words text-sm font-bold text-slate-900">
              {selected.title}
            </h4>
            <button
              type="button"
              onClick={() => setSelected(null)}
              className="shrink-0 rounded-lg px-2 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100"
            >
              Đóng nội dung
            </button>
          </div>
          <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-700">
            {selected.message}
          </p>
          {!selected.isRead && (
            <button
              type="button"
              disabled={markRead.isPending}
              onClick={() => void openNotification(selected)}
              className="mr-3 text-xs font-semibold text-sky-700 underline"
            >
              Đánh dấu đã đọc
            </button>
          )}
          {hasNotificationTarget(selected) && (
            <button
              type="button"
              onClick={() => void navigate(selected)}
              className="rounded-lg bg-sky-700 px-3 py-2 text-xs font-semibold text-white hover:bg-sky-800"
            >
              Mở chức năng liên quan
            </button>
          )}
        </div>
      ));
}

function notificationListResults(view: ReturnType<typeof useAuthorNotificationsPanelState>) {
const { items, filter, markRead, openNotification } = view;
return (items.length === 0 ? (
          <p role="status" className="p-8 text-center text-sm text-slate-500">
            {filter === "unread"
              ? "Không có thông báo chưa đọc."
              : filter === "read"
                ? "Không có thông báo đã đọc ở trang này."
                : "Chưa có thông báo ở trang này."}
          </p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {items.map((notification) => (
              <li key={notification._id}>
                <button
                  type="button"
                  disabled={markRead.isPending}
                  onClick={() => void openNotification(notification)}
                  className={`w-full p-4 text-left hover:bg-slate-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-sky-600 disabled:opacity-60 ${notification.isRead ? "" : "border-l-4 border-sky-500 bg-sky-50/50"}`}
                >
                  <span className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-sky-700">
                      {notification.isRead ? "Đã đọc" : "Chưa đọc"}
                    </span>
                    <time
                      dateTime={notification.createdAt}
                      className="text-[11px] text-slate-500"
                    >
                      {new Date(notification.createdAt).toLocaleString("vi-VN")}
                    </time>
                  </span>
                  <span
                    className={`mt-1 block break-words text-sm text-slate-800 ${notification.isRead ? "font-medium" : "font-bold"}`}
                  >
                    {notification.title}
                  </span>
                  <span className="mt-1 block line-clamp-2 break-words text-xs leading-relaxed text-slate-600">
                    {notification.message}
                  </span>
                  <span className="mt-2 block text-xs font-semibold text-sky-700">
                    Xem nội dung
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ));
}

function notificationListStatus(view: ReturnType<typeof useAuthorNotificationsPanelState>) {
const { isError, refetch, unread, isPending, isPlaceholderData } = view;
return (isError ? (
          <p role="alert" className="p-5 text-sm text-red-700">
            Không thể tải thông báo.{" "}
            <button
              type="button"
              onClick={() => {
                void refetch();
                void unread.refetch();
              }}
              className="font-semibold underline"
            >
              Thử lại
            </button>
          </p>
        ) : isPending || isPlaceholderData ? (
          <p role="status" className="p-8 text-center text-sm text-slate-500">
            Đang tải thông báo...
          </p>
        ) : notificationListResults(view));
}

export function AuthorNotificationsPanel() {
 const view = useAuthorNotificationsPanelState();
 const { filter, setFilter, page, setPage, setSelected, isError, isFetching, unread, markRead, markAll, busy, pagination } = view;
 return (
    <section
      aria-label="Thông báo của bạn"
      className="min-w-0 overflow-hidden rounded-md border border-slate-200/90 bg-white shadow-xs"
    >
      <div className="space-y-3 border-b border-slate-100 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-800 sm:text-base">
            Thông báo của bạn
          </h3>
          <span role="status" className="text-xs font-semibold text-amber-700">
            {unread.isError
              ? "Chưa tải được số chưa đọc"
              : unread.isPending
                ? "Đang tải..."
                : `${(unread.data ?? 0).toLocaleString("vi-VN")} chưa đọc`}
          </span>
        </div>
        <p className="text-xs text-slate-500">
          Thông báo mới nhất, không phụ thuộc khoảng thống kê.
        </p>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            role="group"
            aria-label="Lọc trạng thái thông báo"
            className="flex gap-1"
          >
            {filters.map((item) => (
              <button
                key={item.value}
                type="button"
                disabled={markRead.isPending || markAll.isPending}
                aria-pressed={filter === item.value}
                onClick={() => {
                  setFilter(item.value);
                  setPage(1);
                  setSelected(null);
                }}
                className={`rounded-lg px-3 py-2 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-sky-600 ${filter === item.value ? "bg-sky-50 text-sky-700" : "text-slate-600 hover:bg-slate-50"}`}
              >
                {item.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            disabled={busy || !unread.data}
            onClick={() =>
              markAll.mutate(undefined, {
                onSuccess: () => {
                  setPage(1);
                  setSelected(null);
                },
              })
            }
            className="rounded-lg px-2 py-2 text-xs font-semibold text-sky-700 hover:bg-sky-50 disabled:opacity-50"
          >
            {markAll.isPending ? "Đang đánh dấu..." : "Đánh dấu tất cả đã đọc"}
          </button>
        </div>
      </div>
      <div aria-busy={isFetching}>
        {notificationListStatus(view)}
      </div>
      {!isError && pagination && (
        <div className="flex items-center justify-between gap-2 border-t border-slate-100 p-4 text-xs text-slate-500">
          <button
            type="button"
            disabled={busy || page <= 1}
            onClick={() => setPage((value) => value - 1)}
            className="rounded-lg border border-slate-200 px-3 py-2 disabled:opacity-40"
          >
            Trang trước
          </button>
          <span>
            Trang {page} / {Math.max(page, pagination.totalPages, 1)}
          </span>
          <button
            type="button"
            disabled={busy || !pagination.hasNextPage}
            onClick={() => setPage((value) => value + 1)}
            className="rounded-lg border border-slate-200 px-3 py-2 disabled:opacity-40"
          >
            Trang sau
          </button>
        </div>
      )}
      {notificationDetails(view)}
    </section>
  );
}
