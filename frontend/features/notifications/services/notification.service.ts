import api from "@/lib/api";
import type {
  NotificationsListResponse,
  UnreadCountResponse,
  QueryNotificationsParams,
} from "../types";
import type { ApiResponse } from "@/lib/api";

export const notificationService = {
  getMyNotifications(params?: QueryNotificationsParams) {
    const searchParams = new URLSearchParams();
    if (params?.startDate) searchParams.set("startDate", params.startDate);
    if (params?.endDate) searchParams.set("endDate", params.endDate);
    if (params?.type) searchParams.set("type", params.type);
    if (params?.isRead !== undefined) searchParams.set("isRead", String(params.isRead));
    if (params?.page) searchParams.set("page", String(params.page));
    if (params?.limit) searchParams.set("limit", String(params.limit));
    const qs = searchParams.toString();
    return api.get<ApiResponse<NotificationsListResponse>>(
      `/notifications${qs ? `?${qs}` : ""}`
    );
  },

  getUnreadCount() {
    return api.get<ApiResponse<UnreadCountResponse>>("/notifications/unread-count");
  },

  markOneAsRead(id: string) {
    return api.patch<ApiResponse>(`/notifications/${id}/read`);
  },

  markAllAsRead() {
    return api.patch<ApiResponse<{ modifiedCount: number }>>("/notifications/read-all");
  },

  deleteOne(id: string) {
    return api.delete<ApiResponse>(`/notifications/${id}`);
  },

  deleteAllRead() {
    return api.delete<ApiResponse<{ deletedCount: number }>>("/notifications/clear-read");
  },
};

export default notificationService;
