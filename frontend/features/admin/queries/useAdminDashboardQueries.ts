"use client";

import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { adminDashboardService, type AuthorSearchFilters } from "../services/admin-dashboard.service";

export function useAuthorSearch(filters: AuthorSearchFilters) {
  return useQuery({
    queryKey: ["admin", "author-search", filters],
    queryFn: async () => (await adminDashboardService.searchAuthors(filters)).data,
    staleTime: 60_000,
    retry: false,
  });
}

export function useAdminPendingCounts(role?: string) {
  const client = useQueryClient();
  const enabled = role === "ADMIN" || role === "MANAGER";
  const query = useQuery({
    queryKey: ["admin", "pending-counts", role],
    queryFn: async () => (await adminDashboardService.getPendingCounts()).data,
    enabled,
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  });

  // Moderation actions use separate query keys across the admin screens.
  const { refetch } = query;
  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setTimeout>;
    const unsubscribe = client.getMutationCache().subscribe(event => {
      if (event.type !== "updated" || event.action.type !== "success") return;
      clearTimeout(timer);
      timer = setTimeout(() => void refetch(), 300);
    });
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, [client, enabled, refetch]);

  return query;
}

export const adminFinancialSummaryQueryKey = ["admin", "financial-summary"] as const;

export function useAdminFinancialSummary(userId?: string, enabled = true) {
  return useQuery({
    queryKey: [...adminFinancialSummaryQueryKey, userId],
    queryFn: async () => (await adminDashboardService.getFinancialSummary()).data,
    enabled: !!userId && enabled,
    refetchInterval: 30000,
  });
}

export function useAdminContentStatistics(filters: { startDate?: string; endDate?: string; authorId?: string; days?: number }, enabled = true) {
  return useQuery({
    queryKey: ["admin", "content-statistics", filters],
    queryFn: async () => (await adminDashboardService.getContentStatistics(filters)).data,
    enabled,
    staleTime: 60 * 1000,
    refetchOnWindowFocus: true,
  });
}

export function useAdminDashboardOverview(daysOrRange: number | { startDate?: string; endDate?: string } = {}, enabled = true) {
  return useQuery({
    queryKey: ["admin", "dashboard-overview", daysOrRange],
    enabled,
    queryFn: async () => {
      const res = await adminDashboardService.getOverview(daysOrRange);
      return res.data;
    },
    staleTime: 60 * 1000,
    refetchOnWindowFocus: true,
  });
}

