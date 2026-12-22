"use client";

import { useId, useRef, useState, useSyncExternalStore } from "react";
import type { CategoryItem } from "@/features/categories";
import type { TagItem } from "@/features/tags";
import type { StorySortOption } from "@/features/stories";
import { toSlug } from "@/lib/utils/slug";
import { BookmarkIcon, ChevronDownIcon, GridIcon, SearchIcon, SortIcon } from "./StoryIcons";

type Option = { label: string; value: string };
type Filters = { genre: string; tag: string; progressState: string; sortBy: StorySortOption };
type Group = keyof Filters;

interface Props extends Filters {
  genres: CategoryItem[];
  tags: TagItem[];
  loadingTags: boolean;
  progressOptions: Option[];
  sortOptions: (Option & { value: StorySortOption })[];
  onApply: (filters: Filters) => void;
}

const split = (value: string) => [...new Set(value.split(",").filter(Boolean))];
const subscribe = () => () => {};

export function StoryFilterDialog({
  genres: availableGenres, tags: availableTags, loadingTags, progressOptions, sortOptions, genre, tag, progressState, sortBy, onApply,
}: Props) {
  // The header can fill the shared category cache before this Suspense boundary hydrates.
  const hydrated = useSyncExternalStore(subscribe, () => true, () => false);
  const genres = hydrated ? availableGenres : [];
  const tags = hydrated ? availableTags : [];
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [active, setActive] = useState<Group>("genre");
  const [search, setSearch] = useState("");
  const applied = {
    genre: split(genre).map((item) => genres.find((g) => g._id === item)?.slug || item),
    tag: split(tag),
    progressState: split(progressState),
    sortBy,
  };
  const [draft, setDraft] = useState(applied);
  const groups = {
    genre: { label: "Thể loại", icon: <GridIcon />, options: genres.map((g) => ({ label: g.name, value: g.slug || g._id })) },
    tag: {
      label: "Thẻ",
      icon: <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.7">
        <path strokeLinejoin="round" d="M3 3h9l9 9-9 9-9-9z" /><circle cx="8" cy="8" r="1.3" />
      </svg>,
      options: tags.map((t) => ({ label: t.name, value: t.slug })),
    },
    progressState: { label: "Trạng thái", icon: <BookmarkIcon />, options: progressOptions },
    sortBy: { label: "Sắp xếp", icon: <SortIcon />, options: sortOptions },
  };
  const keys = (Object.keys(groups) as Group[]).filter((key) => key !== "sortBy" || sortOptions.length > 0);
  const group = groups[active];
  const query = toSlug(search);
  const options = group.options.filter((option) => toSlug(option.label).includes(query));
  const count = draft.genre.length + draft.tag.length + draft.progressState.length;

  function switchGroup(key: Group) {
    setActive(key);
    setSearch("");
  }

  function toggle(value: string) {
    if (active === "sortBy") {
      const sort = sortOptions.find((option) => option.value === value);
      if (sort) setDraft({ ...draft, sortBy: sort.value });
      return;
    }
    const selected = draft[active];
    setDraft({
      ...draft,
      [active]: selected.includes(value) ? selected.filter((item) => item !== value) : [...selected, value],
    });
  }

  function apply() {
    dialog.current?.close();
    onApply({
      genre: draft.genre.join(","),
      tag: draft.tag.join(","),
      progressState: draft.progressState.join(","),
      sortBy: draft.sortBy,
    });
  }

  return (
    <>
      <div className={`grid gap-2 ${sortOptions.length ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3"}`}>
        {keys.map((key) => {
          const { label, icon, options } = groups[key];
          const values = key === "sortBy" ? [sortBy] : applied[key];
          const text = values.length > 1 ? `${label} (${values.length})`
            : options.find((o) => o.value === values[0])?.label || values[0] || label;
          return (
            <button
              key={key}
              type="button"
              aria-haspopup="dialog"
              aria-label={values.length ? `${label}: ${text}` : label}
              onClick={() => {
                setDraft(applied);
                switchGroup(key);
                dialog.current?.showModal();
              }}
              className={`flex min-w-0 items-center gap-1 rounded-xl border px-1.5 py-2.5 text-xs sm:gap-2 sm:text-sm font-medium sm:px-3 xl:w-44 [&>svg]:shrink-0 max-sm:[&>svg:first-child]:hidden ${sortOptions.length ? "" : "max-sm:justify-center"} ${key !== "sortBy" && values.length
                ? "border-emerald-600 bg-emerald-50 text-emerald-800"
                : "border-zinc-200 bg-white text-zinc-700 hover:border-emerald-600"}`}
            >
              {icon}
              <span className="truncate" title={text}>{text}</span>
              <ChevronDownIcon className={`ml-auto size-4 ${sortOptions.length ? "" : "max-sm:hidden"}`} />
            </button>
          );
        })}
      </div>

      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }}
        className="m-auto w-[calc(100%-1.5rem)] max-w-3xl max-h-none rounded-2xl bg-white p-0 text-stone-800 shadow-xl backdrop:bg-black/45"
      >
        <div className="flex h-[min(38rem,90dvh)] flex-col [@media(max-height:480px)]:overflow-y-auto">
          <header className="flex items-center justify-between px-4 pt-4 sm:px-6 sm:pt-6">
            <h2 id={titleId} className="font-serif text-xl font-bold text-[#0f3d33] sm:text-2xl">Bộ lọc truyện</h2>
            <button type="button" aria-label="Đóng" onClick={() => dialog.current?.close()} className="size-10 rounded-full text-2xl hover:bg-stone-100">×</button>
          </header>
          <div className={`grid gap-1 border-b border-stone-200 p-3 sm:px-6 ${sortOptions.length ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3"}`}>
            {keys.map((key) => (
              <button key={key} type="button" aria-pressed={key === active} onClick={() => switchGroup(key)}
                className="rounded-lg py-2 text-sm font-semibold hover:bg-stone-100 aria-pressed:bg-[#0d5c46] aria-pressed:text-white">
                {groups[key].label}
                {key !== "sortBy" && draft[key].length > 0 && ` (${draft[key].length})`}
              </button>
            ))}
          </div>
          <section key={active} className="min-h-0 flex-1 overflow-y-auto [@media(max-height:480px)]:flex-none [@media(max-height:480px)]:overflow-visible overscroll-contain px-4 pb-4 sm:px-6">
            <div className="[@media(min-height:560px)]:sticky top-0 z-10 space-y-3 bg-white py-4">
              <p className="text-sm text-stone-600">
                {active === "sortBy" ? "Chọn một cách sắp xếp." : "Truyện cần khớp ít nhất một lựa chọn trong mỗi nhóm đã chọn."}
              </p>
              {(active === "genre" || active === "tag") && (
                <label className="relative block">
                  <SearchIcon className="absolute left-3 top-1/2 size-4 -translate-y-1/2" />
                  <input type="search" value={search} onChange={(event) => setSearch(event.target.value)}
                    placeholder={`Tìm ${group.label.toLowerCase()}...`} aria-label={`Tìm ${group.label.toLowerCase()}`}
                    className="w-full rounded-xl border border-stone-300 py-2.5 pl-10 pr-3 outline-emerald-700" />
                </label>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {options.map(({ value, label }) => {
                const checked = active === "sortBy" ? draft.sortBy === value : draft[active].includes(value);
                return (
                  <label key={value} className={`flex min-h-12 cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm hover:border-emerald-600 ${checked
                    ? "border-emerald-600 bg-emerald-50 font-semibold text-emerald-900" : "border-stone-200"}`}>
                    <input type={active === "sortBy" ? "radio" : "checkbox"} name={active} checked={checked}
                      onChange={() => toggle(value)} className="size-4 shrink-0 accent-[#0d5c46]" />
                    <span className="wrap-anywhere">{label}</span>
                  </label>
                );
              })}
            </div>
            {!options.length && <p role="status" className="py-6 text-center text-sm">{active === "tag" && loadingTags ? "Đang tải thẻ…" : "Không tìm thấy lựa chọn phù hợp."}</p>}
          </section>
          <footer className="flex items-center justify-between gap-2 border-t border-stone-200 p-4 sm:px-6">
            <button type="button" onClick={() => {
              setDraft({ genre: [], tag: [], progressState: [], sortBy: "published" });
              setSearch("");
            }} className="py-2 text-sm font-medium text-stone-600 underline underline-offset-4">Đặt lại</button>
            <button type="button" onClick={apply} className="rounded-xl bg-[#0d5c46] px-6 py-3 text-sm font-semibold text-white hover:bg-[#084232]">
              Áp dụng{count > 0 && ` (${count})`}
            </button>
          </footer>
        </div>
      </dialog>
    </>
  );
}
