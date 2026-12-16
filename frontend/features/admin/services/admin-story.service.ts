import api from "@/lib/api";
import type {
  AdminStoryCounts,
  AdminStoryItem,
  PaginatedAdminStories,
  QueryAdminStoriesParams,
  StoryApiResponse,
} from "@/features/stories";

export const adminStoryService = {
  async findAll(
    params?: QueryAdminStoriesParams
  ): Promise<StoryApiResponse<PaginatedAdminStories>> {
    const searchParams = new URLSearchParams();
    if (params?.startDate) searchParams.set("startDate", params.startDate);
    if (params?.endDate) searchParams.set("endDate", params.endDate);
    if (params?.status) searchParams.append("status", params.status);
    if (params?.visibility) searchParams.append("visibility", params.visibility);
    if (params?.genreId) searchParams.append("genreId", params.genreId);
    if (params?.search) searchParams.append("search", params.search);
    if (params?.page) searchParams.append("page", params.page.toString());
    if (params?.limit) searchParams.append("limit", params.limit.toString());
    if (params?.sortBy) searchParams.append("sortBy", params.sortBy);
    if (params?.sortOrder) searchParams.append("sortOrder", params.sortOrder);

    const queryString = searchParams.toString();
    const endpoint = queryString ? `/admin/stories?${queryString}` : "/admin/stories";
    return api.get<StoryApiResponse<PaginatedAdminStories>>(endpoint);
  },

  async getCounts(params?: QueryAdminStoriesParams): Promise<StoryApiResponse<AdminStoryCounts>> {
    const query = new URLSearchParams();
    if (params?.startDate) query.set("startDate", params.startDate);
    if (params?.endDate) query.set("endDate", params.endDate);
    if (params?.search) query.set("search", params.search);
    if (params?.genreId) query.set("genreId", params.genreId);
    return api.get<StoryApiResponse<AdminStoryCounts>>(`/admin/stories/counts?${query}`);
  },

  async findById(id: string): Promise<StoryApiResponse<AdminStoryItem>> {
    return api.get<StoryApiResponse<AdminStoryItem>>(`/admin/stories/${id}`);
  },

  async approve(id: string): Promise<StoryApiResponse<AdminStoryItem>> {
    return api.patch<StoryApiResponse<AdminStoryItem>>(
      `/admin/stories/${id}/approve`,
      {}
    );
  },

  async reject(
    id: string,
    reason: string
  ): Promise<StoryApiResponse<AdminStoryItem>> {
    return api.patch<StoryApiResponse<AdminStoryItem>>(
      `/admin/stories/${id}/reject`,
      { reason }
    );
  },

  async unpublish(
    id: string,
    reason?: string
  ): Promise<StoryApiResponse<AdminStoryItem>> {
    return api.patch<StoryApiResponse<AdminStoryItem>>(
      `/admin/stories/${id}/unpublish`,
      { reason: reason?.trim() || undefined }
    );
  },

  async hide(
    id: string,
    reason?: string
  ): Promise<StoryApiResponse<AdminStoryItem>> {
    return api.patch<StoryApiResponse<AdminStoryItem>>(
      `/admin/stories/${id}/hide`,
      { reason: reason?.trim() || undefined }
    );
  },

  async unhide(id: string): Promise<StoryApiResponse<AdminStoryItem>> {
    return api.patch<StoryApiResponse<AdminStoryItem>>(
      `/admin/stories/${id}/unhide`,
      {}
    );
  },
};

export default adminStoryService;

