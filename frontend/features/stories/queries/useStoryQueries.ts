"use client";

import { getApiErrorMessage } from "@/lib/api";
import {
  useQuery,
  useMutation,
  useQueryClient,
  keepPreviousData,
} from "@tanstack/react-query";
import { storyService } from "../services/story.service";
import { storyKeys } from "./story.keys";
import { toast } from "@/lib/toast";
import { useAuth } from "@/lib/context/AuthContext";
import type { DateRange } from "@/components/statistics";
import type {
  CreateStoryPayload,
  FilterStoriesParams,
  QueryMyStoriesParams,
  QueryRecentStoriesParams,
  StoryAction,
  StoryItem,
  UpdateStoryPayload,
} from "../types";

export function useStories(params?: FilterStoriesParams) {
  return useQuery({
    queryKey: storyKeys.filtered(params as Record<string, unknown>),
    queryFn: async () => {
      const res = await storyService.getStories(params);
      return res.data;
    },
    placeholderData: keepPreviousData,
  });
}

export function useTopViews(limit = 10, timeFrame: "all" | "today" | "week" | "month" | "year" = "all") {
  return useQuery({
    queryKey: storyKeys.topViews(limit, timeFrame),
    queryFn: async () => {
      const res = await storyService.getTopViews(limit, timeFrame);
      return res.data;
    },
  });
}

export function useMyStoryDailyViews(slugOrId: string, days: number | DateRange = {}, enabled = true) {
  return useQuery({
    queryKey: [...storyKeys.all, "daily-views", slugOrId, days],
    queryFn: async () => {
      const res = await storyService.getMyStoryDailyViews(slugOrId, days);
      return res.data;
    },
    enabled: Boolean(slugOrId) && enabled,
  });
}

export function useTopWordCount(limit = 10) {
  return useQuery({
    queryKey: storyKeys.topWordCount(limit),
    queryFn: async () => {
      const res = await storyService.getTopWordCount(limit);
      return res.data;
    },
  });
}

export function useLatestUpdated(params?: QueryRecentStoriesParams) {
  return useQuery({
    queryKey: storyKeys.latestUpdated(params as Record<string, unknown>),
    queryFn: async () => {
      const res = await storyService.getLatestUpdated(params);
      return res.data;
    },
    placeholderData: keepPreviousData,
  });
}

export function useStoryBySlug(slug: string, enabled = true) {
  return useQuery({
    queryKey: storyKeys.bySlug(slug),
    queryFn: async () => {
      const res = await storyService.getStoryBySlug(slug);
      return res.data;
    },
    enabled: Boolean(slug) && enabled,
  });
}

export function useSameGenreStories(slug: string, limit = 6, enabled = true) {
  return useQuery({
    queryKey: storyKeys.sameGenre(slug, limit),
    queryFn: async () => {
      const res = await storyService.getSameGenreStories(slug, limit);
      return res.data;
    },
    enabled: Boolean(slug) && enabled,
  });
}

async function* myStoryPages(params?: QueryMyStoriesParams) {
  let page = 1;
  let totalPages = 1;
  do {
    const { data } = await storyService.getMyStories({ ...params, page });
    if (page === 1) totalPages = data.pagination?.totalPages ?? 1;
    yield data;
    page++;
  } while (page <= totalPages);
}

export function useMyStories(params?: QueryMyStoriesParams, { allPages = false } = {}) {
  const { user } = useAuth();
  const keyParams = allPages ? { ...params, allPages } : params && { ...params };
  return useQuery({
    queryKey: [...storyKeys.myList(keyParams), user?._id],
    queryFn: async () => {
      if (!allPages) return (await storyService.getMyStories(params)).data;

      // Selectors need the whole catalog. The management table stays paginated.
      const items: StoryItem[] = [];
      for await (const data of myStoryPages(params)) items.push(...data.items);
      return {
        items,
        pagination: {
          page: 1, limit: items.length, totalItems: items.length, totalPages: 1,
          hasNextPage: false, hasPrevPage: false,
        },
      };
    },
    enabled: Boolean(user?._id),
    refetchOnMount: "always",
  });
}

export function useMyStoryCounts(range: DateRange) {
  const { user } = useAuth();
  return useQuery({
    queryKey: [...storyKeys.all, "my-counts", range, user?._id],
    queryFn: async () => (await storyService.getMyCounts(range)).data,
    enabled: Boolean(user?._id),
    refetchOnMount: "always",
  });
}

export function useMyStoryDetail(slugOrId: string) {
  const { user } = useAuth();
  return useQuery({
    queryKey: [...storyKeys.detail(slugOrId), user?._id],
    queryFn: async () => {
      for await (const data of myStoryPages({ limit: 100 })) {
        const found = data.items.find(
          (s) => s.slug === slugOrId || s._id === slugOrId || s.id === slugOrId
        );
        if (found) return found;
      }
      throw new Error("Không tìm thấy tác phẩm trong danh sách của bạn");
    },
    enabled: Boolean(slugOrId && user?._id),
    refetchOnMount: "always",
  });
}

export function useMyStoryRevisions(slugOrId: string, enabled = true) {
  const { user } = useAuth();
  return useQuery({
    queryKey: [...storyKeys.revisions(slugOrId), user?._id],
    queryFn: async () => {
      const res = await storyService.getMyStoryRevisions(slugOrId);
      return res.data;
    },
    enabled: Boolean(slugOrId && user?._id) && enabled,
    refetchOnMount: "always",
  });
}

export function useRestoreStoryRevision() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      slugOrId,
      revisionId,
    }: {
      slugOrId: string;
      revisionId: string;
    }) => {
      const res = await storyService.restoreMyStoryRevision(slugOrId, revisionId);
      return res;
    },
    onSuccess: () => {
      toast.success("Đã khôi phục bản sửa thành bản nháp mới!");
      queryClient.invalidateQueries({ queryKey: storyKeys.all });
      queryClient.invalidateQueries({ queryKey: ["author"] });
    },
    onError: (err: unknown) => {
      const msg = getApiErrorMessage(err, "Không thể khôi phục bản sửa");
      toast.error(msg);
    },
  });
}

export function useCreateStory() {  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      payload,
      action,
    }: {
      payload: CreateStoryPayload;
      action?: StoryAction;
    }) => {
      const res = await storyService.createStory(payload, action);
      return res;
    },
    onSuccess: (_, variables) => {
      const isSubmit = variables.action === "SUBMIT";
      toast.success(
        isSubmit
          ? "Đã tạo và gửi duyệt tác phẩm thành công!"
          : "Đã lưu bản nháp tác phẩm thành công!"
      );
      queryClient.invalidateQueries({ queryKey: storyKeys.all });
      queryClient.invalidateQueries({ queryKey: ["author"] });
    },
    onError: (err: unknown) => {
      const msg = getApiErrorMessage(err, "Không thể tạo tác phẩm");
      toast.error(msg);
    },
  });
}

export function useUpdateStory() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      id,
      payload,
      action,
    }: {
      id: string;
      payload: UpdateStoryPayload;
      action?: StoryAction;
    }) => {
      const res = await storyService.updateMyStory(id, payload, action);
      return res;
    },
    onSuccess: (_, variables) => {
      const isSubmit = variables.action === "SUBMIT";
      toast.success(
        isSubmit
          ? "Đã cập nhật và gửi duyệt tác phẩm!"
          : "Đã cập nhật tác phẩm thành công!"
      );
      queryClient.invalidateQueries();
    },
    onError: (err: unknown) => {
      const msg = getApiErrorMessage(err, "Không thể cập nhật tác phẩm");
      toast.error(msg);
    },
  });
}

export function useDeleteStory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => storyService.deleteMyStory(id),
    onSuccess: () => {
      toast.success("Đã xóa vĩnh viễn tác phẩm");
      queryClient.invalidateQueries();
    },
    onError: (error: unknown) => toast.error(getApiErrorMessage(error, "Không thể xóa tác phẩm")),
  });
}
