"use client";

import { useEffect, useRef, useState } from "react";
import { useMyNotifications, type Notification } from "@/features/notifications";
import { hasNotificationTarget } from "@/features/notifications/hooks/useNotificationNavigation";

interface Props {
  initial?: Notification;
  onClose: () => void;
  onMarkRead: (id: string) => void;
  onNavigate: (item: Notification) => void;
}

const timestamp = new Intl.DateTimeFormat("vi-VN", {
  dateStyle: "short", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh",
});
const action = "rounded-lg px-3 py-2 text-sm font-semibold text-sky-700 hover:bg-sky-50 disabled:text-zinc-400 disabled:hover:bg-transparent";

export function NotificationInbox({ initial, onClose, onMarkRead, onNavigate }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState(initial);
  const [page, setPage] = useState(1);
  const [startDate, setStart] = useState("");
  const [endDate, setEnd] = useState("");
  const invalid = Boolean(startDate && endDate && startDate > endDate);
  const query = useMyNotifications({
    page, limit: 20, startDate: startDate || undefined, endDate: endDate || undefined,
  }, !invalid);
  const data = invalid || query.isPlaceholderData ? undefined : query.data;

  useEffect(() => {
    const element = dialog.current!;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    element.showModal();
    return () => {
      element.close();
      document.body.style.overflow = overflow;
    };
  }, []);

  function changePage(next: number) {
    setPage(next);
    setSelected(undefined);
  }

  function filter(from: string, to: string) {
    setStart(from);
    setEnd(to);
    changePage(1);
  }

  return (
    <dialog ref={dialog} aria-labelledby="inbox-title" onCancel={onClose}
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}
      className="m-auto h-[min(82dvh,720px)] w-[min(96vw,1000px)] max-w-none overflow-hidden rounded-2xl bg-white p-0 text-zinc-900 shadow-2xl backdrop:bg-zinc-950/45 max-md:h-[94dvh]">
      <div className="flex h-full flex-col text-left">
        <header className="flex items-center justify-between border-b border-zinc-200 px-4 py-3 md:px-6">
          <h2 id="inbox-title" className="text-lg font-bold">Hộp thư thông báo</h2>
          <button type="button" aria-label="Đóng hộp thư" onClick={onClose}
            className="size-10 rounded-full text-2xl text-zinc-600 hover:bg-zinc-100">×</button>
        </header>
        <div className={`${selected ? "hidden md:flex" : "flex"} flex-wrap items-end gap-2 border-b border-zinc-200 px-4 py-3 md:px-6`}>
          {(["Từ ngày", "Đến ngày"] as const).map((label, index) => (
            <label key={label} className="min-w-0 flex-1 text-xs font-semibold text-zinc-600 md:flex-none">
              {label}
              <input type="date" value={index ? endDate : startDate}
                onChange={event => index ? filter(startDate, event.target.value) : filter(event.target.value, endDate)}
                className="mt-1 block h-10 w-full min-w-0 rounded-lg border border-zinc-300 bg-white px-2 text-sm font-normal text-zinc-900 md:w-44" />
            </label>
          ))}
          <button type="button" className={action} disabled={!startDate && !endDate} onClick={() => filter("", "")}>Xóa lọc</button>
          {invalid && <p role="alert" className="w-full text-sm text-red-700">Ngày kết thúc không được trước ngày bắt đầu.</p>}
        </div>
        <div className="flex min-h-0 flex-1">
          <section aria-label="Danh sách thông báo" className={`${selected ? "hidden md:flex" : "flex"} w-full flex-col md:w-[38%] md:border-r md:border-zinc-200`}>
            <div key={JSON.stringify([page, startDate, endDate])} className="min-h-0 flex-1 divide-y divide-zinc-100 overflow-y-auto overscroll-contain">
              {invalid ? null : query.isError ? (
                <div className="p-5 text-sm">Không thể tải thông báo.
                  <button type="button" className={action} onClick={() => void query.refetch()}>Thử lại</button>
                </div>
              ) : !data ? <p role="status" className="p-5 text-sm">Đang tải thư…</p>
                : !data.items.length ? <p role="status" className="p-5 text-sm text-zinc-600">
                  {startDate || endDate ? "Không có thông báo trong khoảng ngày này." : "Chưa có thông báo."}
                </p> : data.items.map(item => (
                  <button key={item._id} type="button" aria-pressed={selected?._id === item._id}
                    onClick={() => {
                      setSelected(item);
                      if (!item.isRead) onMarkRead(item._id);
                    }}
                    className="block w-full border-l-4 border-transparent px-4 py-4 text-left hover:bg-zinc-50 aria-pressed:border-sky-600 aria-pressed:bg-sky-50">
                    <span className="flex items-center gap-2 text-xs text-zinc-500">
                      {!item.isRead && <span className="font-bold text-sky-700">● Chưa đọc</span>}
                      {timestamp.format(new Date(item.createdAt))}
                    </span>
                    <span className={`mt-1 block truncate text-sm ${item.isRead ? "font-medium" : "font-bold"}`}>{item.title}</span>
                    <span className="block truncate text-sm text-zinc-600">{item.message}</span>
                  </button>
                ))}
            </div>
            {data && data.pagination.totalPages > 1 && (
              <footer className="flex items-center justify-between border-t border-zinc-200 p-2 text-xs">
                <button type="button" className={action} disabled={page <= 1} onClick={() => changePage(page - 1)}>Trước</button>
                Trang {page} / {data.pagination.totalPages}
                <button type="button" className={action} disabled={!data.pagination.hasNextPage} onClick={() => changePage(page + 1)}>Sau</button>
              </footer>
            )}
          </section>
          {selected ? (
            <article key={selected._id} aria-label="Chi tiết thông báo" className="min-w-0 flex-1 overflow-y-auto overscroll-contain p-5 [overflow-wrap:anywhere] md:p-8">
              <button type="button" className={action + " mb-4 md:hidden"} onClick={() => setSelected(undefined)}>← Danh sách</button>
              <h3 className="text-xl font-bold leading-snug">{selected.title}</h3>
              <time dateTime={selected.createdAt} className="mt-2 block text-sm text-zinc-500">{timestamp.format(new Date(selected.createdAt))} (giờ Việt Nam)</time>
              <p className="mt-6 whitespace-pre-wrap text-base leading-7 text-zinc-800">{selected.message}</p>
              {hasNotificationTarget(selected) && (
                <button type="button" onClick={() => onNavigate(selected)} className="mt-6 rounded-lg bg-sky-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-800">
                  Xem nội dung liên quan →
                </button>
              )}
            </article>
          ) : (
            <p className="hidden flex-1 place-items-center bg-zinc-50 p-6 text-sm text-zinc-500 md:grid">Chọn một thông báo để đọc toàn bộ nội dung.</p>
          )}
        </div>
      </div>
    </dialog>
  );
}
