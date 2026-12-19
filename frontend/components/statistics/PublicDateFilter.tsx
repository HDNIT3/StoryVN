"use client";

import { useDateRange, type DateRange, type DateRangeMode } from "./date-range";

export type PublicPeriod = DateRange & { mode?: DateRangeMode };

export function currentMonth(): PublicPeriod {
  const now = new Date(Date.now() + 7 * 3600000);
  const lastDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0));
  return { mode: "month", startDate: now.toISOString().slice(0, 7) + "-01", endDate: lastDay.toISOString().slice(0, 10) };
}

export function periodLabel({ startDate, endDate }: DateRange) {
  const display = (date: string) => date.split("-").reverse().join("/");
  if (!startDate || !endDate) return "Toàn bộ thời gian";
  return startDate === endDate ? display(startDate) : `${display(startDate)} – ${display(endDate)}`;
}

interface Props {
  label: string;
  period: PublicPeriod;
  onApply: (period: PublicPeriod) => void;
  quickRanges?: boolean;
}

const control = "min-h-10 min-w-0 max-w-full rounded-lg border border-stone-200 bg-white px-2.5 text-sm font-medium text-stone-800 focus:outline-emerald-700";

export function PublicDateFilter(props: Props) {
  const { mode, startDate, endDate } = props.period;
  return <DateFields key={`${mode}-${startDate}-${endDate}`} {...props} />;
}

function DateFields({ label, period, onApply, quickRanges }: Props) {
  const dates = useDateRange(period, period.mode);
  const { mode, range } = dates;
  const changed = range.startDate !== period.startDate || range.endDate !== period.endDate;
  const startLabel = { day: "Ngày", week: "Tuần", month: "Tháng", quarter: "Quý", year: "Năm", custom: "Từ ngày", all: "" }[mode];

  return (
    <form className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-sm" onSubmit={(event) => {
      event.preventDefault();
      if (dates.isValid) onApply({ ...range, mode });
    }}>
      <label className="flex max-w-full flex-wrap items-center gap-2 font-semibold text-stone-700">
        {label}
        <select aria-label={label} className={control} value={mode} onChange={(event) => {
          const next = event.target.value;
          if (next === "all") {
            dates.setMode("all");
            onApply({});
          } else if (next.startsWith("last-")) {
            const days = Number(next.slice(5));
            const now = Date.now() + 7 * 3600000;
            onApply({ mode: "custom", startDate: new Date(now - (days - 1) * 86400000).toISOString().slice(0, 10), endDate: new Date(now).toISOString().slice(0, 10) });
          } else dates.setMode(next as DateRangeMode);
        }}>
          <option value="all">Toàn bộ thời gian</option>
          <option value="custom">Tùy chọn</option>
          <option value="day">Ngày</option>
          <option value="week">Tuần</option>
          <option value="month">Tháng</option>
          <option value="year">Năm</option>
          {quickRanges && <optgroup label="Chọn nhanh">
            <option value="last-1">Hôm nay</option>
            {[7, 30, 365].map((days) => <option key={days} value={`last-${days}`}>{days} ngày qua</option>)}
          </optgroup>}
        </select>
      </label>
      {mode !== "all" && (
        <>
          <label className="flex max-w-full items-center gap-2">
            {mode === "custom" && startLabel}
            <input className={`${control} ${mode === "year" ? "w-24" : ""}`} aria-label={startLabel}
              type={mode === "year" ? "number" : mode === "custom" || mode === "day" ? "date" : mode}
              min={mode === "year" ? 1000 : undefined} max={mode === "year" ? 9999 : undefined}
              value={dates.value} onChange={(event) => dates.setValue(event.target.value)} />
          </label>
          {mode === "custom" && <label className="flex max-w-full items-center gap-2">
            Đến ngày
            <input className={control} type="date" value={dates.endValue} onChange={(event) => dates.setEndValue(event.target.value)} />
          </label>}
          <button type="submit" disabled={!dates.isValid} className="min-h-10 rounded-lg bg-[#0d5c46] px-4 font-semibold text-white disabled:opacity-50">Áp dụng</button>
          <button type="button" className="min-h-10 px-2 font-medium text-stone-600 hover:underline" onClick={() => { dates.setMode("all"); onApply({}); }}>Xóa ngày</button>
          {dates.error && <span role="alert" className="w-full text-xs text-rose-700">{dates.error}</span>}
          {(changed || mode === "week") && <span className="w-full text-xs text-stone-600">Đang áp dụng · {periodLabel(period)}</span>}
        </>
      )}
    </form>
  );
}
