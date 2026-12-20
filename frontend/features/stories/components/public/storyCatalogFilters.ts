import type { PublicPeriod } from "@/components/statistics/PublicDateFilter";
import type { StorySortOption, StoryViewTimeFrame } from "../../types";

export interface StoryCatalogSelection {
  forYou: boolean;
  search: string;
  genre: string;
  tag: string;
  progressState: string;
  sortBy: StorySortOption;
  timeFrame: StoryViewTimeFrame;
  period: PublicPeriod;
  page: number;
}

function readCatalogPeriod(params: Pick<URLSearchParams, "get">): PublicPeriod {
  const mode = params.get("dateMode");
  return {
    startDate: params.get("startDate") || undefined,
    endDate: params.get("endDate") || undefined,
    mode:
      mode === "day" || mode === "week" || mode === "month" || mode === "year"
        ? mode
        : undefined,
  };
}

export function readStoryCatalogFilters(
  params: Pick<URLSearchParams, "get">,
): StoryCatalogSelection {
  return {
    forYou: params.get("view") === "for-you",
    search: params.get("search") || "",
    genre: params.get("genre") || "",
    tag: params.get("tag") || "",
    progressState: params.get("progressState") || "",
    sortBy: (params.get("sortBy") as StorySortOption) || "published",
    timeFrame: (params.get("timeFrame") as StoryViewTimeFrame) || "all",
    page: parseInt(params.get("page") || "1", 10) || 1,
    period: readCatalogPeriod(params),
  };
}

export function storyCatalogHref(
  current: StoryCatalogSelection,
  overrides: Partial<StoryCatalogSelection> = {},
): string {
  const selected = {
    ...current,
    ...Object.fromEntries(
      Object.entries(overrides).filter(([, value]) => value !== undefined),
    ),
  };
  const params = new URLSearchParams();
  const dates = selected.period;
  if (dates.startDate && dates.endDate) {
    params.set("startDate", dates.startDate);
    params.set("endDate", dates.endDate);
    if (dates.mode) params.set("dateMode", dates.mode);
  }
  if (selected.forYou) params.set("view", "for-you");
  const textFilters = {
    search: selected.search.trim(),
    genre: selected.genre,
    tag: selected.tag,
    progressState: selected.progressState,
    sortBy: selected.sortBy,
  };
  for (const [key, value] of Object.entries(textFilters)) {
    if (value) params.set(key, value);
  }
  if (
    !dates.startDate &&
    selected.sortBy === "views" &&
    selected.timeFrame &&
    selected.timeFrame !== "all"
  ) {
    params.set("timeFrame", selected.timeFrame);
  }
  if (selected.page > 1) params.set("page", String(selected.page));
  const query = params.toString();
  return query ? `/truyen?${query}` : "/truyen";
}
