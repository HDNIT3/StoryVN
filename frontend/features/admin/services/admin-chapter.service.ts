import api from "@/lib/api";
import type { ApiResponse } from "@/features/chapters";
import type {
  AdminChapterCounts,
  AdminChapterItem,
  PaginatedAdminChapters,
  QueryAdminChaptersParams,
} from "@/features/chapters";

export const adminChapterService = {
  async findAll(
    params?: QueryAdminChaptersParams
  ): Promise<ApiResponse<PaginatedAdminChapters>> {
    const searchParams = new URLSearchParams();
    if (params?.storyId) searchParams.append("storyId", params.storyId);
    if (params?.status) searchParams.append("status", params.status);
    if (params?.search) searchParams.append("search", params.search);
    if (params?.page) searchParams.append("page", params.page.toString());
    if (params?.limit) searchParams.append("limit", params.limit.toString());
    if (params?.sortBy) searchParams.append("sortBy", params.sortBy);
    if (params?.sortOrder) searchParams.append("sortOrder", params.sortOrder);

    const queryString = searchParams.toString();
    const endpoint = queryString ? `/admin/chapters?${queryString}` : "/admin/chapters";
    return api.get<ApiResponse<PaginatedAdminChapters>>(endpoint);
  },

  async findPending(
    params?: Omit<QueryAdminChaptersParams, "status">
  ): Promise<ApiResponse<PaginatedAdminChapters>> {
    const searchParams = new URLSearchParams();
    if (params?.storyId) searchParams.append("storyId", params.storyId);
    if (params?.search) searchParams.append("search", params.search);
    if (params?.page) searchParams.append("page", params.page.toString());
    if (params?.limit) searchParams.append("limit", params.limit.toString());
    if (params?.sortBy) searchParams.append("sortBy", params.sortBy);
    if (params?.sortOrder) searchParams.append("sortOrder", params.sortOrder);

    const queryString = searchParams.toString();
    const endpoint = queryString
      ? `/admin/chapters/pending?${queryString}`
      : "/admin/chapters/pending";
    return api.get<ApiResponse<PaginatedAdminChapters>>(endpoint);
  },

  async getCounts(storyId?: string): Promise<ApiResponse<AdminChapterCounts>> {
    const qs = storyId ? `?storyId=${storyId}` : "";
    return api.get<ApiResponse<AdminChapterCounts>>(`/admin/chapters/counts${qs}`);
  },

  async findById(id: string): Promise<ApiResponse<AdminChapterItem>> {
    return api.get<ApiResponse<AdminChapterItem>>(`/admin/chapters/${id}`);
  },

  async approve(id: string): Promise<ApiResponse<AdminChapterItem>> {
    return api.patch<ApiResponse<AdminChapterItem>>(
      `/admin/chapters/${id}/approve`,
      {}
    );
  },

  async reject(
    id: string,
    reason: string
  ): Promise<ApiResponse<AdminChapterItem>> {
    return api.patch<ApiResponse<AdminChapterItem>>(
      `/admin/chapters/${id}/reject`,
      { reason }
    );
  },

  async unpublish(
    id: string,
    reason?: string
  ): Promise<ApiResponse<AdminChapterItem>> {
    return api.patch<ApiResponse<AdminChapterItem>>(
      `/admin/chapters/${id}/unpublish`,
      { reason: reason?.trim() || undefined }
    );
  },

  async hide(
    id: string,
    reason?: string
  ): Promise<ApiResponse<AdminChapterItem>> {
    return api.patch<ApiResponse<AdminChapterItem>>(
      `/admin/chapters/${id}/hide`,
      { reason: reason?.trim() || undefined }
    );
  },

  async unhide(id: string): Promise<ApiResponse<AdminChapterItem>> {
    return api.patch<ApiResponse<AdminChapterItem>>(
      `/admin/chapters/${id}/unhide`,
      {}
    );
  },

  async resetPending(id: string): Promise<ApiResponse<AdminChapterItem>> {
    return api.patch<ApiResponse<AdminChapterItem>>(
      `/admin/chapters/${id}/reset-pending`,
      {}
    );
  },
};

export default adminChapterService;

