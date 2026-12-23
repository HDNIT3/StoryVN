import { useState } from "react";
import type { DateRange } from "@/components/statistics/date-range";
import type { AdminContentStatistics } from "../../types/dashboard.types";
import { AuthorSearchDialog } from "./AuthorSearchDialog";

interface Props {
  author: { id: string; name: string };
  options?: AdminContentStatistics["authors"];
  range: DateRange;
  disabled: boolean;
  onSelect: (author: Props["author"]) => void;
}

function normalize(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
    .replaceAll("đ", "d").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export function StatisticsAuthorPicker({ author, options, range, disabled, onSelect }: Props) {
  const [text, setText] = useState("");
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const keyword = normalize(text);
  const matches = keyword
    ? options?.filter(item => normalize(item.name).includes(keyword)) ?? []
    : [{ _id: "", name: "Tất cả tác giả" }, ...(options ?? [])];

  function choose(item: { _id: string; name: string }) {
    onSelect({ id: item._id, name: item.name });
    setOpen(false);
    setAdvanced(false);
    setText("");
  }

  function startSearch() {
    setOpen(true);
    setActive(0);
    setText("");
  }

  function move(delta: number) {
    if (!open) return startSearch();
    if (!matches.length) return;
    const index = (active + delta + matches.length) % matches.length;
    setActive(index);
    document.getElementById(`author-option-${index}`)?.scrollIntoView({ block: "nearest" });
  }

  return (
    <>
      <label htmlFor="statistics-author" className="text-xs font-semibold text-gray-600">Tác giả</label>
      <div className="relative w-full sm:max-w-sm">
        <input
          id="statistics-author" role="combobox" autoComplete="off" aria-autocomplete="list"
          aria-expanded={open} aria-controls="statistics-options"
          aria-activedescendant={open && matches[active] ? `author-option-${active}` : undefined}
          className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-800 focus:border-admin-brand-500"
          placeholder={open ? "Tìm tên hoặc bút danh…" : "Tất cả tác giả · Tìm tên hoặc bút danh…"} maxLength={100}
          disabled={disabled || !options}
          value={open ? text : author.id && author.name || ""}
          onFocus={startSearch}
          onClick={() => { if (!open) startSearch(); }}
          onBlur={() => setOpen(false)}
          onChange={event => { setOpen(true); setActive(0); setText(event.target.value); }}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Escape") setOpen(false);
            if (event.key === "Enter" && open && matches[active]) choose(matches[active]);
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              move(event.key === "ArrowDown" ? 1 : -1);
            }
          }}
        />
        {open && (
          <ul id="statistics-options" role="listbox" aria-label="Tác giả phù hợp"
            className="absolute z-30 mt-1 max-h-64 w-full overflow-auto rounded-xl border border-gray-200 bg-white p-1 text-sm shadow-lg">
            {matches.map((item, index) => (
              <li role="option" id={`author-option-${index}`} key={item._id}
                aria-selected={index === active}
                onMouseDown={event => event.preventDefault()}
                onClick={() => choose(item)}
                className="cursor-pointer rounded-lg px-3 py-2 break-words text-gray-700 hover:bg-gray-50 aria-selected:bg-admin-brand-50">
                {item.name}
              </li>
            ))}
            {!matches.length && <li className="p-3 text-gray-500">Không tìm thấy tác giả.</li>}
          </ul>
        )}
      </div>
      <button type="button" disabled={disabled} onClick={() => setAdvanced(true)}
        className="rounded-lg border border-admin-brand-100 bg-admin-brand-50 px-3 py-2 text-sm font-semibold text-admin-brand-700">
        Lọc nâng cao
      </button>
      {advanced && <AuthorSearchDialog initialQuery={text} range={range} onSelect={choose} onClose={() => setAdvanced(false)} />}
    </>
  );
}
