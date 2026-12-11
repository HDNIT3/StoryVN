import api from "@/lib/api";
import type {
  ChapterItem,
  ChapterStatsData,
  ChapterRevisionItem,
  CreateChapterPayload,
  QueryChaptersParams,
  ReorderChaptersPayload,
  StoryChaptersResponse,
  UnlockChapterResponse,
  UpdateChapterPayload,
  PublicChapterItem,
  ChapterPurchaseHistoryResponse,
  ChapterUnlockStatusResponse,
  PurchasedChaptersResponse,
} from "../types";

export interface ApiResponse<T> {
  success: boolean;
  message?: string;
  data: T;
}

export const chapterService = {
  async bulkWithdrawChapters(chapterIds: string[]) {
    return api.post<ApiResponse<{ withdrawnCount: number; message: string }>>("/chapters/bulk-withdraw", { chapterIds });
  },
  /**
   * Lấy danh sách chương của tác phẩm (UC-16)
   */
  async getChapters(
    params: QueryChaptersParams
  ): Promise<ApiResponse<StoryChaptersResponse>> {
    const searchParams = new URLSearchParams();
    searchParams.append("storyId", params.storyId);
    if (params.status) searchParams.append("status", params.status);
    if (params.sortBy) searchParams.append("sortBy", params.sortBy);
    if (params.order) searchParams.append("order", params.order);
    if (params.page) searchParams.append("page", params.page.toString());
    if (params.limit) searchParams.append("limit", params.limit.toString());

    return api.get<ApiResponse<StoryChaptersResponse>>(
      `/chapters?${searchParams.toString()}`
    );
  },

  /**
   * Lấy chi tiết một chương truyện (UC-16)
   */
  async getChapterDetail(id: string): Promise<ApiResponse<ChapterItem>> {
    return api.get<ApiResponse<ChapterItem>>(`/chapters/${id}`);
  },

  /**
   * Lấy lịch sử các bản sửa đổi của chương (UC-15 & UC-16)
   */
  async getChapterHistory(id: string): Promise<ApiResponse<ChapterRevisionItem[]>> {
    return api.get<ApiResponse<ChapterRevisionItem[]>>(`/chapters/${id}/history`);
  },

  /**
   * Khôi phục một bản sửa cũ thành bản nháp mới (phải duyệt lại)
   */
  async restoreChapterRevision(
    id: string,
    revisionId: string
  ): Promise<ApiResponse<ChapterItem>> {
    return api.patch<ApiResponse<ChapterItem>>(
      `/chapters/${id}/revisions/${revisionId}/restore`,
      {}
    );
  },

  /**
   * Lấy danh sách tất cả lịch sử chỉnh sửa chương của tác giả (UC-15 & UC-16)
   */
  async getAllChapterHistory(params?: {
    storyId?: string;
    chapterId?: string;
    status?: string;
    search?: string;
    page?: number;
    limit?: number;
  }): Promise<
    ApiResponse<{
      items: ChapterRevisionItem[];
      total: number;
      page: number;
      limit: number;
      totalPages: number;
    }>
  > {
    const searchParams = new URLSearchParams();
    if (params?.storyId) searchParams.append("storyId", params.storyId);
    if (params?.chapterId) searchParams.append("chapterId", params.chapterId);
    if (params?.status && params.status !== "ALL") searchParams.append("status", params.status);
    if (params?.search) searchParams.append("search", params.search);
    if (params?.page) searchParams.append("page", params.page.toString());
    if (params?.limit) searchParams.append("limit", params.limit.toString());

    return api.get<
      ApiResponse<{
        items: ChapterRevisionItem[];
        total: number;
        page: number;
        limit: number;
        totalPages: number;
      }>
    >(`/chapters/history?${searchParams.toString()}`);
  },

  /**
   * Tạo chương mới (UC-14 & UC-15)
   */
  async createChapter(
    payload: CreateChapterPayload
  ): Promise<ApiResponse<ChapterItem>> {
    return api.post<ApiResponse<ChapterItem>>("/chapters", payload);
  },

  /**
   * Chỉnh sửa chương truyện (UC-15 & UC-16)
   */
  async updateChapter(
    id: string,
    payload: UpdateChapterPayload
  ): Promise<ApiResponse<ChapterItem>> {
    return api.patch<ApiResponse<ChapterItem>>(`/chapters/${id}`, payload);
  },

  /**
   * Gửi duyệt hàng loạt các chương truyện
   */
  async bulkSubmitChapters(
    chapterIds: string[]
  ): Promise<ApiResponse<{ submittedCount: number; message: string }>> {
    return api.post<ApiResponse<{ submittedCount: number; message: string }>>(
      "/chapters/bulk-submit",
      { chapterIds }
    );
  },

  /**
   * Xóa chương truyện (UC-16)
   */
  async deleteChapter(
    id: string
  ): Promise<ApiResponse<{ success: boolean; message: string }>> {
    return api.delete<ApiResponse<{ success: boolean; message: string }>>(
      `/chapters/${id}`
    );
  },

  /**
   * Sắp xếp lại thứ tự các chương (UC-16)
   */
  async reorderChapters(
    storyId: string,
    payload: ReorderChaptersPayload
  ): Promise<ApiResponse<{ success: boolean; message: string }>> {
    return api.patch<ApiResponse<{ success: boolean; message: string }>>(
      `/chapters/stories/${storyId}/reorder`,
      payload
    );
  },

  /**
   * Xem thống kê chi tiết các chương trong truyện (UC-16)
   */
  async getStoryChaptersStats(
    storyId: string
  ): Promise<ApiResponse<ChapterStatsData>> {
    return api.get<ApiResponse<ChapterStatsData>>(
      `/chapters/stories/${storyId}/stats`
    );
  },

  /**
   * Lấy danh sách chương theo slug truyện (công khai, mọi role)
   */
  async getChaptersBySlug(
    slug: string,
    params?: { page?: number; limit?: number; order?: "asc" | "desc" }
  ): Promise<ApiResponse<{
    items: PublicChapterItem[];
    total: number;
    page: number;
    limit: number;
    story: { _id: string; title: string; slug: string };
  }>> {
    const searchParams = new URLSearchParams();
    if (params?.page) searchParams.append("page", params.page.toString());
    if (params?.limit) searchParams.append("limit", params.limit.toString());
    if (params?.order) searchParams.append("order", params.order);

    const qs = searchParams.toString();
    return api.get(`/chapters/story/${slug}${qs ? `?${qs}` : ""}`);
  },

  /**
   * Lấy danh sách ID các chương mà người dùng đã mua / mở khóa
   */
  async getPurchasedChapters(
    storyId?: string
  ): Promise<ApiResponse<PurchasedChaptersResponse>> {
    const qs = storyId ? `?storyId=${encodeURIComponent(storyId)}` : "";
    return api.get<ApiResponse<PurchasedChaptersResponse>>(`/chapters/purchased${qs}`);
  },

  /**
   * Lấy lịch sử mua / mở khóa chương truyện của người dùng (kèm phân trang, tìm kiếm)
   */
  async getChapterPurchaseHistory(
    params?: { page?: number; limit?: number; search?: string; storyId?: string }
  ): Promise<ApiResponse<ChapterPurchaseHistoryResponse>> {
    const searchParams = new URLSearchParams();
    if (params?.page) searchParams.append("page", params.page.toString());
    if (params?.limit) searchParams.append("limit", params.limit.toString());
    if (params?.search) searchParams.append("search", params.search);
    if (params?.storyId) searchParams.append("storyId", params.storyId);

    const qs = searchParams.toString();
    return api.get<ApiResponse<ChapterPurchaseHistoryResponse>>(
      `/chapters/purchase-history${qs ? `?${qs}` : ""}`
    );
  },

  /**
   * Kiểm tra trạng thái mở khóa của một chương truyện
   */
  async checkChapterUnlockStatus(
    id: string
  ): Promise<ApiResponse<ChapterUnlockStatusResponse>> {
    return api.get<ApiResponse<ChapterUnlockStatusResponse>>(
      `/chapters/${id}/unlock-status`
    );
  },

  /**
   * Mua / mở khóa chương trả phí bằng Xu (Task 1)
   */
  async unlockChapter(
    id: string
  ): Promise<ApiResponse<UnlockChapterResponse>> {
    return api.post<ApiResponse<UnlockChapterResponse>>(
      `/chapters/${id}/unlock`,
      {}
    );
  },

  /**
   * Lấy chi tiết nội dung chương để đọc theo slug truyện và số chương
   */
  async getChapterReadingBySlugAndNumber(
    slug: string,
    chapterNumber: number | string
  ): Promise<ApiResponse<{
    _id: string;
    chapterNumber: number;
    title: string;
    content: string;
    viewCount: number;
    wordCount: number;
    isFree: boolean;
    coinPrice: number;
    requirePreviousChapter?: boolean;
    isUnlocked?: boolean;
    createdAt: string;
    updatedAt: string;
    story: {
      _id: string;
      title: string;
      slug: string;
      coverUrl?: string;
      author: string;
      authorId?: string;
    };
    prevChapter?: { chapterNumber: number; title: string } | null;
    nextChapter?: { chapterNumber: number; title: string } | null;
    chaptersList: { chapterNumber: number; title: string }[];
  }>> {
    return api.get(`/chapters/story/${slug}/chapter/${chapterNumber}`);
  },
};

export default chapterService;
