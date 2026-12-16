"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { chapterService } from "../services/chapter.service";
import { chapterKeys } from "./chapter.keys";
import { storyKeys } from "@/features/stories";
import { walletKeys } from "@/features/wallet";
import { toast } from "@/lib/toast";
import { getApiErrorMessage } from "@/lib/api";
import { useAuth } from "@/lib/context/AuthContext";
import type {
  CreateChapterPayload,
  QueryChaptersParams,
  ReorderChaptersPayload,
  UpdateChapterPayload,
} from "../types";

export function useStoryChapters(params: QueryChaptersParams, enabled = true) {
  const { user } = useAuth();
  return useQuery({
    queryKey: [...chapterKeys.byStory(params), user?._id],
    queryFn: async () => {
      const res = await chapterService.getChapters(params);
      return res.data;
    },
    enabled: Boolean(params.storyId && user?._id) && enabled,
    refetchOnMount: "always",
  });
}

export function useChapterDetail(id: string, enabled = true) {
  const { user } = useAuth();
  return useQuery({
    queryKey: [...chapterKeys.detail(id), user?._id],
    queryFn: async () => {
      const res = await chapterService.getChapterDetail(id);
      return res.data;
    },
    enabled: Boolean(id && user?._id) && enabled,
    refetchOnMount: "always",
  });
}

export function useChapterHistory(id: string, enabled = true) {
  return useQuery({
    queryKey: chapterKeys.history(id),
    queryFn: async () => {
      const res = await chapterService.getChapterHistory(id);
      return res.data;
    },
    enabled: Boolean(id) && enabled,
  });
}

export function useAllChapterHistory(
  params?: {
    storyId?: string;
    chapterId?: string;
    status?: string;
    search?: string;
    page?: number;
    limit?: number;
  },
  enabled = true
) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["chapters", "allHistory", params, user?._id],
    queryFn: async () => {
      const res = await chapterService.getAllChapterHistory(params);
      return res.data;
    },
    enabled: enabled && Boolean(user?._id),
    refetchOnMount: "always",
  });
}

export function useStoryChaptersStats(storyId: string, enabled = true) {
  return useQuery({
    queryKey: chapterKeys.stats(storyId),
    queryFn: async () => {
      const res = await chapterService.getStoryChaptersStats(storyId);
      return res.data;
    },
    enabled: Boolean(storyId) && enabled,
  });
}

export function useCreateChapter() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (payload: CreateChapterPayload) => {
      const res = await chapterService.createChapter(payload);
      return res;
    },
    onSuccess: (res) => {
      toast.success(res.message || "Tạo chương thành công!");
      queryClient.invalidateQueries({ queryKey: chapterKeys.all });
      queryClient.invalidateQueries({ queryKey: storyKeys.all });
      queryClient.invalidateQueries({ queryKey: ["author"] });
    },
    onError: (err: unknown) => {
      const msg = getApiErrorMessage(err, "Tạo chương thất bại!");
      toast.error(msg);
    },
  });
}

export function useUpdateChapter() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      id,
      payload,
    }: {
      id: string;
      payload: UpdateChapterPayload;
    }) => {
      const res = await chapterService.updateChapter(id, payload);
      return res;
    },
    onSuccess: (res, variables) => {
      toast.success(res.message || "Cập nhật chương thành công!");
      queryClient.invalidateQueries({ queryKey: chapterKeys.all });
      queryClient.invalidateQueries({
        queryKey: chapterKeys.detail(variables.id),
      });
      queryClient.invalidateQueries({ queryKey: storyKeys.all });
      queryClient.invalidateQueries({ queryKey: ["author"] });
    },
    onError: (err: unknown) => {
      const msg = getApiErrorMessage(err, "Cập nhật chương thất bại!");
      if (typeof err === "object" && err !== null && "statusCode" in err && err.statusCode === 409) {
        toast.warning(msg, { duration: 8000 });
      } else {
        toast.error(msg);
      }
    },
  });
}

export function useRestoreChapterRevision() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      id,
      revisionId,
    }: {
      id: string;
      revisionId: string;
    }) => {
      const res = await chapterService.restoreChapterRevision(id, revisionId);
      return res;
    },
    onSuccess: (res, variables) => {
      toast.success(res.message || "Đã khôi phục bản sửa thành bản nháp mới!");
      queryClient.invalidateQueries({ queryKey: chapterKeys.all });
      queryClient.invalidateQueries({
        queryKey: chapterKeys.detail(variables.id),
      });
      queryClient.invalidateQueries({ queryKey: storyKeys.all });
      queryClient.invalidateQueries({ queryKey: ["author"] });
    },
    onError: (err: unknown) => {
      const msg = getApiErrorMessage(err, "Khôi phục bản sửa thất bại!");
      toast.error(msg);
    },
  });
}

export function useDeleteChapter() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      const res = await chapterService.deleteChapter(id);
      return res;
    },
    onSuccess: (res) => {
      toast.success(res.message || "Xóa chương thành công!");
      queryClient.invalidateQueries({ queryKey: chapterKeys.all });
      queryClient.invalidateQueries({ queryKey: storyKeys.all });
      queryClient.invalidateQueries({ queryKey: ["author"] });
    },
    onError: (err: unknown) => {
      const msg = getApiErrorMessage(err, "Xóa chương thất bại!");
      toast.error(msg);
    },
  });
}

export function useReorderChapters() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      storyId,
      payload,
    }: {
      storyId: string;
      payload: ReorderChaptersPayload;
    }) => {
      const res = await chapterService.reorderChapters(storyId, payload);
      return res;
    },
    onSuccess: (res) => {
      toast.success(res.message || "Cập nhật thứ tự chương thành công!");
      queryClient.invalidateQueries({ queryKey: chapterKeys.all });
    },
    onError: (err: unknown) => {
      const msg = getApiErrorMessage(err, "Sắp xếp thứ tự chương thất bại!");
      toast.error(msg);
    },
  });
}

export function useBulkSubmitChapters() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (chapterIds: string[]) => {
      const res = await chapterService.bulkSubmitChapters(chapterIds);
      return res;
    },
    onSuccess: (res) => {
      toast.success(res.message || "Gửi phê duyệt hàng loạt thành công!");
      queryClient.invalidateQueries({ queryKey: chapterKeys.all });
      queryClient.invalidateQueries({ queryKey: storyKeys.all });
      queryClient.invalidateQueries({ queryKey: ["author"] });
    },
    onError: (err: unknown) => {
      const msg = getApiErrorMessage(err, "Không thể gửi duyệt các chương đã chọn. Vui lòng tải lại danh sách và thử lại.");
      toast.error(msg, { duration: 8000 });
    },
  });
}

export function useUnlockChapter() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (chapterId: string) => {
      return chapterService.unlockChapter(chapterId);
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: walletKeys.all });
      queryClient.invalidateQueries({ queryKey: ['stories', 'recommendations'] });
      queryClient.invalidateQueries({ queryKey: ['stories', 'rankings'] });
      queryClient.invalidateQueries({ queryKey: chapterKeys.all });
      toast.success(res.message || "Mở khóa chương truyện thành công!");
    },
    onError: (err: unknown) => {
      const msg = getApiErrorMessage(err, "Mở khóa chương thất bại!");
      toast.error(msg);
    },
  });
}

export function usePurchasedChapters(storyId?: string, enabled = true) {
  return useQuery({
    queryKey: chapterKeys.purchased(storyId),
    queryFn: async () => {
      const res = await chapterService.getPurchasedChapters(storyId);
      return res.data;
    },
    enabled,
    staleTime: 60 * 1000,
  });
}

export function useChapterPurchaseHistory(
  params?: {
    page?: number;
    limit?: number;
    search?: string;
    storyId?: string;
  },
  enabled = true
) {
  return useQuery({
    queryKey: chapterKeys.purchaseHistory(params),
    queryFn: async () => {
      const res = await chapterService.getChapterPurchaseHistory(params);
      return res.data;
    },
    enabled,
    staleTime: 30 * 1000,
  });
}

export function useChapterUnlockStatus(chapterId: string, enabled = true) {
  return useQuery({
    queryKey: chapterKeys.unlockStatus(chapterId),
    queryFn: async () => {
      const res = await chapterService.checkChapterUnlockStatus(chapterId);
      return res.data;
    },
    enabled: Boolean(chapterId) && enabled,
    staleTime: 30 * 1000,
  });
}

export function useBulkWithdrawChapters() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (chapterIds: string[]) => chapterService.bulkWithdrawChapters(chapterIds),
    onSuccess: (res) => {
      toast.success(res.message || "Đã rút yêu cầu duyệt");
      queryClient.invalidateQueries({ queryKey: chapterKeys.all });
      queryClient.invalidateQueries({ queryKey: storyKeys.all });
    },
    onError: (err: unknown) => toast.error(getApiErrorMessage(err, "Không thể rút yêu cầu duyệt")),
  });
}
