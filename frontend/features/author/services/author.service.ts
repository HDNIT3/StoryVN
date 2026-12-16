import api from "@/lib/api";
import type { AuthorAnalyticsData } from '../types/analytics.types';
import type {
  PublicAuthorProfile,
  PaginatedAuthorStories,
  QueryAuthorPublicStoriesParams,
  AuthorCommunityStats,
  PaginatedAuthorsList,
  QueryAuthorsParams,
  AuthorOverviewData,
  AuthorRevenueHistoryResponse,
  QueryAuthorRevenueParams,
} from "../types";

export interface ApiResponse<T = unknown> {
  success: boolean;
  message: string;
  data: T;
}

export const authorService = {
  getAnalytics(range: { startDate?: string; endDate?: string } = {}, storyId?: string) {
    const params = new URLSearchParams();
    if (range.startDate) params.set('startDate', range.startDate);
    if (range.endDate) params.set('endDate', range.endDate);
    const path = storyId ? `/authors/me/stories/${encodeURIComponent(storyId)}/analytics` : '/authors/me/analytics';
    return api.get<ApiResponse<AuthorAnalyticsData>>(`${path}${params.size ? `?${params}` : ''}`);
  },
  getAuthorOverview(range?: { startDate?: string; endDate?: string }) {
    const params = new URLSearchParams();
    if (range?.startDate !== undefined) params.set("startDate", range.startDate);
    if (range?.endDate !== undefined) params.set("endDate", range.endDate);
    const query = params.size ? `?${params}` : "";
    return api.get<ApiResponse<AuthorOverviewData>>(`/authors/me/overview${query}`);
  },

  getCommunityStats() {
    return api.get<ApiResponse<AuthorCommunityStats>>("/authors/stats");
  },

  getAuthorsList(params?: QueryAuthorsParams) {
    const searchParams = new URLSearchParams();
    if (params?.page) searchParams.append("page", params.page.toString());
    if (params?.limit) searchParams.append("limit", params.limit.toString());
    if (params?.search) searchParams.append("search", params.search);
    if (params?.sortBy) searchParams.append("sortBy", params.sortBy);
    if (params?.genreId) searchParams.append("genreId", params.genreId);
    if (params?.progressState)
      searchParams.append("progressState", params.progressState);
    if (params?.hasBio) searchParams.append("hasBio", params.hasBio);

    const qs = searchParams.toString();
    const endpoint = qs ? `/authors?${qs}` : "/authors";

    return api.get<ApiResponse<PaginatedAuthorsList>>(endpoint);
  },

  getPublicProfile(slug: string) {
    return api.get<ApiResponse<{ author: PublicAuthorProfile }>>(
      `/authors/${encodeURIComponent(slug)}`
    );
  },

  getPublicStories(slug: string, params?: QueryAuthorPublicStoriesParams) {
    const searchParams = new URLSearchParams();
    if (params?.page) searchParams.append("page", params.page.toString());
    if (params?.limit) searchParams.append("limit", params.limit.toString());
    if (params?.progressState)
      searchParams.append("progressState", params.progressState);
    if (params?.sortBy) searchParams.append("sortBy", params.sortBy);
    if (params?.search) searchParams.append("search", params.search);

    const qs = searchParams.toString();
    const endpoint = qs
      ? `/authors/${encodeURIComponent(slug)}/stories?${qs}`
      : `/authors/${encodeURIComponent(slug)}/stories`;

    return api.get<ApiResponse<PaginatedAuthorStories>>(endpoint);
  },

  getAuthorRevenueHistory(params?: QueryAuthorRevenueParams) {
    const searchParams = new URLSearchParams();
    if (params?.page) searchParams.append("page", params.page.toString());
    if (params?.limit) searchParams.append("limit", params.limit.toString());
    if (params?.search) searchParams.append("search", params.search);
    if (params?.storyId) searchParams.append("storyId", params.storyId);

    const qs = searchParams.toString();
    const endpoint = qs
      ? `/authors/me/revenue-history?${qs}`
      : "/authors/me/revenue-history";

    return api.get<ApiResponse<AuthorRevenueHistoryResponse>>(endpoint);
  },
};

export default authorService;
