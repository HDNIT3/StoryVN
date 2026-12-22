import api, { type ApiResponse } from "@/lib/api";

export type ReportTargetType = "FORUM_POST" | "STORY" | "CHAPTER" | "COMMENT";
export type ReportStatus = "PENDING" | "IN_REVIEW" | "ACTION_TAKEN" | "REJECTED";

export interface SubmitReportPayload {
  targetType: ReportTargetType;
  targetId?: string;
  targetUrl?: string;
  reason: string;
}

export interface ContentReportItem {
  _id: string;
  targetType: ReportTargetType;
  targetId: string;
  targetMeta?: {
    title: string;
    subtitle?: string;
    url?: string;
  };
  userId: {
    _id: string;
    displayName?: string;
    avatarUrl?: string;
  } | null;
  reason: string;
  status: ReportStatus;
  resolutionNote?: string | null;
  reviewedAt?: string | null;
  reviewedBy?: { _id: string; displayName?: string } | null;
  history?: Array<{ status: ReportStatus; note?: string | null; publicReply?: string; actorId: { _id: string; displayName?: string }; createdAt: string }>;
  createdAt: string;
  updatedAt: string;
}

export interface PaginatedReportsResponse {
  items: ContentReportItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface AdminReportFilters {
  page?: number;
  limit?: number;
  targetType?: ReportTargetType;
  status?: ReportStatus;
  targetId?: string;
  startDate?: string;
  endDate?: string;
  search?: string;
}

export const reportService = {
  submit(payload: SubmitReportPayload) {
    return api.post<ApiResponse<{ reported: boolean }>>("/reports", payload);
  },

  updateStatus(id: string, payload: { status: ReportStatus; resolutionNote?: string; publicReply?: string }) {
    return api.patch<ApiResponse<ContentReportItem>>(`/admin/reports/${id}/status`, payload);
  },

  adminList(params?: AdminReportFilters) {
    const sp = new URLSearchParams();
    if (params?.search) sp.set("search", params.search);
    if (params?.page) sp.set("page", String(params.page));
    if (params?.limit) sp.set("limit", String(params.limit));
    if (params?.targetType) sp.set("targetType", params.targetType);
    if (params?.status) sp.set("status", params.status);
    if (params?.targetId) sp.set("targetId", params.targetId);
    if (params?.startDate) sp.set("startDate", params.startDate);
    if (params?.endDate) sp.set("endDate", params.endDate);
    const qs = sp.toString();
    return api.get<ApiResponse<PaginatedReportsResponse>>(
      qs ? `/admin/reports?${qs}` : "/admin/reports"
    );
  },
};
