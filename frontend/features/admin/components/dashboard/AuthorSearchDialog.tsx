import { useEffect, useRef, useState } from "react";
import type { DateRange } from "@/components/statistics/date-range";
import { useAuthorSearch } from "../../queries/useAdminDashboardQueries";
import type { AuthorSearchFilters } from "../../services/admin-dashboard.service";

const METRICS = [
  ["stories", "Tác phẩm", "minStories", "maxStories"],
  ["chapters", "Chương mới", "minChapters", "maxChapters"],
  ["views", "Lượt đọc", "minViews", "maxViews"],
] as const;
const field = "min-w-0 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-800";
const action = "rounded-lg border border-gray-200 px-3 py-2 font-semibold disabled:opacity-50";
const defaults: AuthorSearchFilters = { page: 1, sort: "views", direction: "desc" };

interface Props {
  initialQuery: string;
  range: DateRange;
  onSelect: (item: { _id: string; name: string }) => void;
  onClose: () => void;
}

export function AuthorSearchDialog({ initialQuery, range, onSelect, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [filters, setFilters] = useState({ ...defaults, q: initialQuery });
  const [query, setQuery] = useState(initialQuery);
  const [error, setError] = useState("");
  const [dirty, setDirty] = useState(false);
  const { data, isError, isFetching, refetch } = useAuthorSearch({ ...filters, ...range });
  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  function submit(form: HTMLFormElement) {
    const values = new FormData(form);
    const next = { ...defaults, q: String(values.get("q")).trim() };
    for (const [metric, label, min, max] of METRICS) {
      if (values.get("sort") === metric) next.sort = metric;
      const lower = values.get(min);
      const upper = values.get(max);
      if (lower && upper && Number(lower) > Number(upper)) {
        setError(`${label}: giá trị từ không được lớn hơn giá trị đến.`);
        return;
      }
      if (lower) next[min] = Number(lower);
      if (upper) next[max] = Number(upper);
    }
    if (values.get("direction") === "asc") next.direction = "asc";
    setError("");
    setDirty(false);
    setFilters(next);
  }

  return (
    <dialog ref={dialog} aria-labelledby="author-search-title" onClose={onClose}
      className="m-auto max-h-[90dvh] w-[min(94vw,48rem)] overflow-y-auto rounded-2xl bg-white p-4 text-sm text-gray-800 shadow-xl backdrop:bg-gray-900/40 sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <h2 id="author-search-title" className="text-lg font-semibold">Tìm tác giả</h2>
        <button type="button" aria-label="Đóng" className="px-3 py-2" onClick={() => dialog.current?.close()}>✕</button>
      </div>
      <p className="mb-4 text-xs text-gray-500">
        Tác phẩm tính toàn bộ truyện đã xuất bản. Chương mới và lượt đọc tính theo kỳ
        {range.startDate ? ` ${range.startDate} – ${range.endDate}` : " đã chọn (tất cả thời gian)"}.
      </p>
      <form className="space-y-3" onChange={() => { setDirty(true); setError(""); }}
        onSubmit={event => { event.preventDefault(); submit(event.currentTarget); }}
        onReset={() => {
          setQuery("");
          setError(""); setDirty(false); setFilters({ ...defaults, q: "" });
        }}>
        <input type="search" name="q" maxLength={100} value={query} onChange={event => setQuery(event.target.value)} aria-label="Tên hoặc bút danh"
          className={`${field} w-full`} placeholder="Tên hoặc bút danh…" />
        <div className="grid gap-3 sm:grid-cols-3">
          {METRICS.map(([metric, label, min, max]) => (
            <fieldset key={metric} className="min-w-0">
              <legend className="mb-1 text-xs font-semibold">{label}</legend>
              <div className="grid grid-cols-2 gap-1">
                {[min, max].map(key => <input key={key} type="number" inputMode="numeric" name={key}
                  className={field} min={0} max={Number.MAX_SAFE_INTEGER} step={1}
                  placeholder={key === min ? "Từ" : "Đến"} aria-label={`${label} ${key === min ? "từ" : "đến"}`} />)}
              </div>
            </fieldset>
          ))}
        </div>
        {error && <p role="alert" className="text-rose-700">{error}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <select name="sort" aria-label="Sắp xếp theo" className={field}>
            <option value="views">Lượt đọc</option>
            <option value="stories">Tác phẩm</option>
            <option value="chapters">Chương mới</option>
          </select>
          <select name="direction" aria-label="Thứ tự" className={field}>
            <option value="desc">Giảm dần</option>
            <option value="asc">Tăng dần</option>
          </select>
          <button type="reset" className={`${action} sm:ml-auto`}>Đặt lại</button>
          <button className="rounded-lg bg-admin-brand-600 px-4 py-2 font-semibold text-white">Tìm tác giả</button>
        </div>
      </form>
      <div aria-live="polite" className="mt-4 border-t border-gray-100 pt-3">
        {dirty && !error && <p>Nhấn “Tìm tác giả” để áp dụng điều kiện mới.</p>}
        {!dirty && isFetching && <p>Đang tìm tác giả…</p>}
        {!dirty && !isFetching && isError && <p role="alert">Không thể tải tác giả. <button className="underline" onClick={() => void refetch()}>Thử lại</button></p>}
        {!dirty && !isFetching && !isError && data && (
          <>
            <p className="text-xs text-gray-500">{data.total ? `${data.total} tác giả` : "Không tìm thấy tác giả phù hợp."}</p>
            {data.items.map(item => (
              <div key={item._id} className="flex items-center justify-between gap-2 border-b border-gray-100 py-3">
                <div className="min-w-0">
                  <p className="font-semibold break-words">{item.name}</p>
                  <p className="mt-1 text-xs text-gray-600">
                    {METRICS.map(([key, label]) => `${item[key].toLocaleString("vi-VN")} ${label.toLowerCase()}`).join(" · ")}
                  </p>
                </div>
                <button type="button" aria-label={`Chọn ${item.name}`} className={`${action} text-admin-brand-600`}
                  onClick={() => { dialog.current?.close(); onSelect(item); }}>Chọn</button>
              </div>
            ))}
            {data.totalPages > 1 && (
              <div className="mt-3 flex items-center justify-end gap-3">
                <button className={action} disabled={data.page <= 1} onClick={() => setFilters({ ...filters, page: data.page - 1 })}>Trước</button>
                {data.page} / {data.totalPages}
                <button className={action} disabled={data.page >= data.totalPages} onClick={() => setFilters({ ...filters, page: data.page + 1 })}>Sau</button>
              </div>
            )}
          </>
        )}
      </div>
    </dialog>
  );
}
