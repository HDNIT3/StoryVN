"use client";

import { useState } from "react";
import type { ChapterItem } from "@/features/chapters";

function vietnamInput(iso?: string | null) {
  return iso ? new Date(Date.parse(iso) + 7 * 3600000).toISOString().slice(0, 16) : "";
}

export function useChapterSchedule(saved?: string | null) {
  const [choice, setChoice] = useState<string | null>();
  const value = choice === undefined ? (vietnamInput(saved) || null) : choice;
  const time = value ? Date.parse(value + ":00+07:00") : NaN;
  const publishAt = Number.isFinite(time) ? new Date(time).toISOString() : null;
  const changed = choice !== undefined && value !== (vietnamInput(saved) || null);
  function validate() {
    if (value !== null && (!Number.isFinite(time) || time <= Date.now())) return "Vui lòng chọn giờ đăng trong tương lai.";
  }
  return { value, setChoice, publishAt, changed, validate };
}

type Schedule = ReturnType<typeof useChapterSchedule>;

function latestPrior(chapters: ChapterItem[], number: number, selected: string) {
  let latest = Date.parse(selected);
  let result: ChapterItem | undefined;
  for (const chapter of chapters) {
    if (chapter.chapterNumber >= number || !chapter.publishAt) continue;
    const date = Date.parse(chapter.publishAt);
    if (date > latest) {
      latest = date;
      result = chapter;
    }
  }
  return result;
}

interface Props {
  schedule: Schedule;
  chapters?: ChapterItem[];
  number: number;
  error?: string;
  revision?: boolean;
  approved?: boolean;
  unavailable?: boolean;
}

export function ChapterScheduleFields({ schedule, chapters, number, error, revision, approved, unavailable }: Props) {
  const { value, publishAt, setChoice } = schedule;
  const prior = publishAt && chapters && latestPrior(chapters, number, publishAt);
  const enabled = value !== null;
  return (
    <section className="min-w-0 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-800">
      <label className="flex items-center gap-2 font-semibold">
        {!approved && <input type="checkbox" className="size-4 accent-sky-600" checked={enabled}
          onChange={event => setChoice(event.target.checked ? "" : null)} />}
        {revision ? "Hẹn giờ cập nhật nội dung" : "Hẹn giờ đăng"}
      </label>
      {(enabled || approved) && <>
        <label className="flex flex-wrap items-center gap-2">
          <span>Ngày giờ Việt Nam (UTC+7)</span>
          <input type="datetime-local" value={value ?? ""} onChange={event => setChoice(event.target.value)}
            className="min-w-0 max-w-full rounded-lg border border-slate-300 bg-white px-3 py-2 focus:outline-sky-600" />
        </label>
        <p className="text-xs leading-5 text-slate-600">{revision
          ? "Độc giả vẫn đọc bản cũ đến khi bản sửa được duyệt và đến giờ cập nhật. Giá xu thay đổi ngay khi lưu."
          : "Chương chỉ được đăng khi đã duyệt, đến giờ và các chương trước đã phát hành."}</p>
        {unavailable && <p role="status">Chưa kiểm tra được lịch các chương trước.</p>}
        {prior && <div role="alert" className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-950">
          <p>Chương {prior.chapterNumber}{prior.status === "DRAFT" ? " (bản nháp)" : ""} có lịch lúc <strong>{new Date(prior.publishAt!).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short", timeStyle: "short" })}</strong>, muộn hơn giờ bạn chọn. Bạn có thể giữ giờ hiện tại hoặc dùng cùng giờ với chương đó.</p>
          <button type="button" className="font-semibold underline underline-offset-2" onClick={() => setChoice(vietnamInput(prior.publishAt))}>Dùng giờ của chương {prior.chapterNumber}</button>
        </div>}
        {error && <p role="alert" className="text-rose-700">{error}</p>}
      </>}
    </section>
  );
}
