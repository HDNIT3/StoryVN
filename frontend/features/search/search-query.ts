export const MIN_SEARCH_WORDS = 2;
export const MIN_SEARCH_CHARACTERS = 10;

const RECENT_SEARCH_KEY = "storyvn:recent-smart-searches";
const RECENT_SEARCH_LIMIT = 5;

export function normalizeSearchQuery(query: string): string {
  return query.normalize("NFC").replace(/\s+/g, " ").trim();
}

export function getSearchProgress(query: string) {
  const normalized = normalizeSearchQuery(query);
  const characters = [...normalized].length;
  const words = normalized.split(" ").filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
  return { words, characters, valid: words >= MIN_SEARCH_WORDS && characters >= MIN_SEARCH_CHARACTERS };
}

export function isSearchQueryValid(query: string): boolean {
  return getSearchProgress(query).valid;
}

export function readRecentSearches(): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(RECENT_SEARCH_KEY) ?? "[]");
    return Array.isArray(stored)
      ? stored.filter((query): query is string => typeof query === "string" && isSearchQueryValid(query)).slice(0, RECENT_SEARCH_LIMIT)
      : [];
  } catch {
    return [];
  }
}

export function rememberSearch(query: string, fallback: string[]): string[] {
  const key = query.toLocaleLowerCase("vi-VN");
  const searches = readRecentSearches();
  const recent = [query, ...(searches.length ? searches : fallback).filter((item) => item.toLocaleLowerCase("vi-VN") !== key)]
    .slice(0, RECENT_SEARCH_LIMIT);
  try {
    localStorage.setItem(RECENT_SEARCH_KEY, JSON.stringify(recent));
  } catch {
    // The current modal can still show its recent searches when storage is blocked.
  }
  return recent;
}
