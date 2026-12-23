import api from "@/lib/api";
import { dateRangeParams } from "@/components/statistics/date-range";
import type { AdminDashboardOverviewData, AdminContentStatistics, AdminFinancialSummary } from "../types/dashboard.types";

export interface AdminDashboardApiResponse<T = unknown> {
  success: boolean;
  message: string;
  data: T;
}

export interface PendingCounts {
  forum: number;
  authors: number;
  stories: number;
  chapters: number;
  reports: number;
  support: number;
  withdrawals: number;
  transactions?: number;
}

export interface AuthorSearchFilters {
  startDate?: string;
  endDate?: string;
  q?: string;
  page: number;
  sort: "views" | "chapters" | "stories";
  direction: "asc" | "desc";
  minStories?: number;
  maxStories?: number;
  minChapters?: number;
  maxChapters?: number;
  minViews?: number;
  maxViews?: number;
}

interface AuthorSearchPage {
  items: Array<{ _id: string; name: string; stories: number; chapters: number; views: number }>;
  total: number;
  totalPages: number;
  page: number;
}

export const adminDashboardService = {
  searchAuthors(filters: AuthorSearchFilters) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) {
      if (value !== undefined && value !== "") params.set(key, String(value));
    }
    return api.get<AdminDashboardApiResponse<AuthorSearchPage>>(`/admin/dashboard/content/authors?${params}`);
  },

  getPendingCounts() {
    return api.get<AdminDashboardApiResponse<PendingCounts>>("/admin/dashboard/pending-counts");
  },

  getFinancialSummary() {
    return api.get<AdminDashboardApiResponse<AdminFinancialSummary>>("/admin/dashboard/financial-summary");
  },
  getContentStatistics(range: { startDate?: string; endDate?: string; authorId?: string; days?: number } = {}) {
    const query = dateRangeParams(range);
    if (range.days !== undefined) query.set("days", String(range.days));
    if (range.authorId) query.set("authorId", range.authorId);
    return api.get<AdminDashboardApiResponse<AdminContentStatistics>>(`/admin/dashboard/content${query.size ? `?${query}` : ""}`);
  },
  getOverview(daysOrRange: number | { startDate?: string; endDate?: string } = {}) {
    const query = typeof daysOrRange === "number"
      ? `days=${daysOrRange}`
      : dateRangeParams(daysOrRange).toString();
    return api.get<AdminDashboardApiResponse<AdminDashboardOverviewData>>(
      `/admin/dashboard/overview${query ? `?${query}` : ""}`
    );
  },
};

