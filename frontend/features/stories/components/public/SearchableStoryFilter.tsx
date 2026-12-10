"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { toSlug } from "@/lib/utils/slug";
import { ChevronDownIcon, SearchIcon } from "./StoryIcons";

interface FilterOption {
  value: string;
  label: string;
}

interface SearchableStoryFilterProps {
  label: string;
  allLabel: string;
  value: string;
  options: FilterOption[];
  open: boolean;
  loading?: boolean;
  icon?: ReactNode;
  onOpenChange: (open: boolean) => void;
  onChange: (value: string) => void;
}

export function SearchableStoryFilter({ label, allLabel, value, options, open, loading, icon, onOpenChange, onChange }: SearchableStoryFilterProps) {
  const id = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const activeRef = useRef<HTMLButtonElement>(null);
  const [search, setSearch] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const query = toSlug(search);
  const filtered = options.filter((option) => toSlug(option.label).includes(query));
  const choices = [{ value: "", label: allLabel }, ...filtered];
  const active = Math.min(activeIndex, choices.length - 1);
  const selectedLabel = options.find((option) => option.value === value)?.label || value || label;

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (open) activeRef.current?.scrollIntoView({ block: "nearest" });
  }, [open, active, search]);

  function close() {
    onOpenChange(false);
    triggerRef.current?.focus();
  }

  function choose(nextValue: string) {
    onChange(nextValue);
    close();
  }

  function toggle(nextOpen: boolean) {
    if (nextOpen) {
      setSearch("");
      setActiveIndex(Math.max(0, options.findIndex((option) => option.value === value) + 1));
    }
    onOpenChange(nextOpen);
  }

  return (
    <div className="relative w-full min-w-0 lg:w-48 lg:shrink-0" onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) onOpenChange(false);
    }}>
      <button ref={triggerRef} type="button" aria-label={`Lọc ${label.toLowerCase()}: ${selectedLabel}`} aria-expanded={open} aria-controls={`${id}-panel`} aria-haspopup="dialog"
        onClick={() => toggle(!open)} onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); toggle(true); }
        }}
        className={`flex w-full min-h-11 items-center justify-between gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 ${value ? "border-emerald-600 bg-emerald-50/40 text-emerald-800" : "border-zinc-200 bg-white text-zinc-700 hover:border-zinc-300"}`}>
        <span className="flex min-w-0 items-center gap-2">{icon}<span className="truncate">{loading && !value ? "Đang tải…" : selectedLabel}</span></span>
        <ChevronDownIcon className="h-4 w-4 shrink-0 text-zinc-400" />
      </button>
      {open && (
        <div id={`${id}-panel`} role="dialog" aria-label={`Chọn ${label.toLowerCase()}`} className="absolute left-0 top-full z-50 mt-1.5 w-full overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-lg lg:w-80">
          <div className="border-b border-zinc-100 p-3">
            <div className="relative">
              <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
              <input ref={inputRef} role="combobox" aria-label={`Tìm ${label.toLowerCase()}`} aria-expanded={true} aria-controls={`${id}-options`} aria-autocomplete="list" aria-activedescendant={`${id}-option-${active}`} value={search}
                onChange={(event) => { setSearch(event.target.value); setActiveIndex(1); }}
                onKeyDown={(event) => {
                  if (event.key === "ArrowDown") { event.preventDefault(); setActiveIndex((active + 1) % choices.length); }
                  else if (event.key === "ArrowUp") { event.preventDefault(); setActiveIndex((active - 1 + choices.length) % choices.length); }
                  else if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); if (!query || filtered.length) choose(choices[active].value); }
                  else if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); }
                }}
                placeholder={`Tìm ${label.toLowerCase()}…`} className="min-h-11 w-full rounded-lg border border-zinc-200 bg-white py-2 pl-9 pr-3 text-sm text-zinc-800 outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600" />
            </div>
            <p role="status" className="mt-2 text-xs text-zinc-500">{loading ? "Đang tải danh sách…" : `${filtered.length} ${query ? "kết quả" : label.toLowerCase()}`}</p>
          </div>
          <div id={`${id}-options`} role="listbox" aria-label={`Danh sách ${label.toLowerCase()}`} className="max-h-60 overflow-y-auto overscroll-contain py-1.5">
            {choices.map((option, index) => (
              <button key={option.value} ref={index === active ? activeRef : undefined} id={`${id}-option-${index}`} role="option" aria-selected={value === option.value} tabIndex={-1} type="button" onClick={() => choose(option.value)}
                className={`flex min-h-11 w-full items-center justify-between gap-3 px-3.5 py-2 text-left text-sm ${index === active ? "bg-emerald-50 text-emerald-900" : "text-zinc-700 hover:bg-zinc-50"} ${value === option.value ? "font-semibold" : ""}`}>
                <span>{option.label}</span>{value === option.value && <span aria-hidden="true" className="shrink-0 text-emerald-700">✓</span>}
              </button>
            ))}
            {!loading && filtered.length === 0 && <p className="px-3.5 py-3 text-sm text-zinc-500">Không tìm thấy {label.toLowerCase()}. Thử từ khóa khác.</p>}
          </div>
        </div>
      )}
    </div>
  );
}
