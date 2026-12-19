import api from "@/lib/api";
import type { DateRange } from "@/components/statistics";
import { dateRangeParams } from "@/components/statistics/date-range";
import type {
  CreateStoryPayload,
  FilterStoriesParams,
  PaginatedFilteredStories,
  PaginatedRecentStories,
  PaginatedStories,
  QueryMyStoriesParams,
  MyStoryCounts,
  QueryRecentStoriesParams,
  SameGenreStoryItem,
  StoryAction,
  StoryApiResponse,
  StoryDailyViewsData,
  StoryDetailData,
  StoryItem,
  StoryRevisionItem,
  StoryViewTimeFrame,
  TopViewStoryItem,
  TopWordCountStoryItem,
  UpdateStoryPayload,
} from "../types";

export const storyService = {
  deleteMyStory(id: string) {
    return api.delete<StoryApiResponse<null>>(`/stories/my/${id}`);
  },
  getMyCounts(range?: DateRange) {
    return api.get<StoryApiResponse<MyStoryCounts>>(`/stories/my/counts?${dateRangeParams(range)}`);
  },
  async getStories(
    params?: FilterStoriesParams,
    forYou = false,
  ): Promise<StoryApiResponse<PaginatedFilteredStories>> {
    const searchParams = dateRangeParams(params);
    if (params?.search) searchParams.append("search", params.search);
    if (params?.genre) searchParams.append("genre", params.genre);
    if (params?.tag) searchParams.append("tag", params.tag);
    if (params?.progressState) searchParams.append("progressState", params.progressState.toString());
    if (params?.sortBy) searchParams.append("sortBy", params.sortBy);
    if (params?.timeFrame && params.timeFrame !== "all") {
      searchParams.append("timeFrame", params.timeFrame);
    }
    if (params?.page) searchParams.append("page", params.page.toString());
    if (params?.limit) searchParams.append("limit", params.limit.toString());

    const queryString = searchParams.toString();
    const path = forYou ? "/stories/for-you" : "/stories";
    const endpoint = queryString ? `${path}?${queryString}` : path;
    return api.get<StoryApiResponse<PaginatedFilteredStories>>(endpoint);
  },

  async getTopViews(
    limit = 10,
    timeFrame: StoryViewTimeFrame = "all"
  ): Promise<StoryApiResponse<TopViewStoryItem[]>> {
    const tfParam = timeFrame && timeFrame !== "all" ? `&timeFrame=${timeFrame}` : "";
    return api.get<StoryApiResponse<TopViewStoryItem[]>>(
      `/stories/top-views?limit=${limit}${tfParam}`
    );
  },

  async getTopWordCount(limit = 10): Promise<StoryApiResponse<TopWordCountStoryItem[]>> {
    return api.get<StoryApiResponse<TopWordCountStoryItem[]>>(
      `/stories/top-word-count?limit=${limit}`
    );
  },

  async getLatestUpdated(
    params?: QueryRecentStoriesParams
  ): Promise<StoryApiResponse<PaginatedRecentStories>> {
    const searchParams = new URLSearchParams();
    if (params?.genreId) searchParams.append("genreId", params.genreId);
    if (params?.search) searchParams.append("search", params.search);
    if (params?.page) searchParams.append("page", params.page.toString());
    if (params?.limit) searchParams.append("limit", params.limit.toString());

    const queryString = searchParams.toString();
    const endpoint = queryString
      ? `/stories/latest-updated?${queryString}`
      : "/stories/latest-updated";
    return api.get<StoryApiResponse<PaginatedRecentStories>>(endpoint);
  },

  async createStory(
    payload: CreateStoryPayload,
    action?: StoryAction
  ): Promise<StoryApiResponse<StoryItem>> {
    const act = action || payload.action;
    const query = act ? `?action=${act}` : "";
    return api.post<StoryApiResponse<StoryItem>>(`/stories${query}`, payload);
  },

  async getMyStories(
    params?: QueryMyStoriesParams
  ): Promise<StoryApiResponse<PaginatedStories>> {
    const searchParams = new URLSearchParams();
    if (params?.startDate) searchParams.set("startDate", params.startDate);
    if (params?.endDate) searchParams.set("endDate", params.endDate);
    if (params?.visibility) searchParams.set("visibility", params.visibility);
    if (params?.status) searchParams.append("status", params.status);
    if (params?.search) searchParams.append("search", params.search);
    if (params?.page) searchParams.append("page", params.page.toString());
    if (params?.limit) searchParams.append("limit", params.limit.toString());
    if (params?.sortBy) searchParams.append("sortBy", params.sortBy);
    if (params?.sortOrder) searchParams.append("sortOrder", params.sortOrder);

    const queryString = searchParams.toString();
    const endpoint = queryString ? `/stories/my?${queryString}` : "/stories/my";
    return api.get<StoryApiResponse<PaginatedStories>>(endpoint);
  },

  async getMyStoryDailyViews(
    slugOrId: string,
    days: number | DateRange = {}
  ): Promise<StoryApiResponse<StoryDailyViewsData>> {
    return api.get<StoryApiResponse<StoryDailyViewsData>>(
      `/stories/my/${slugOrId}/daily-views?${typeof days === "number" ? `days=${days}` : dateRangeParams(days)}`
    );
  },

  async updateMyStory(
    slugOrId: string,
    payload: UpdateStoryPayload,
    action?: StoryAction
  ): Promise<StoryApiResponse<StoryItem>> {
    const act = action || payload.action;
    const query = act ? `?action=${act}` : "";
    return api.patch<StoryApiResponse<StoryItem>>(
      `/stories/my/${slugOrId}${query}`,
      payload
    );
  },

  async getMyStoryRevisions(
    slugOrId: string
  ): Promise<StoryApiResponse<StoryRevisionItem[]>> {
    return api.get<StoryApiResponse<StoryRevisionItem[]>>(
      `/stories/my/${slugOrId}/revisions`
    );
  },

  async restoreMyStoryRevision(
    slugOrId: string,
    revisionId: string
  ): Promise<StoryApiResponse<StoryItem>> {
    return api.patch<StoryApiResponse<StoryItem>>(
      `/stories/my/${slugOrId}/revisions/${revisionId}/restore`,
      {}
    );
  },

  async getStoryBySlug(slug: string): Promise<StoryApiResponse<StoryDetailData>> {
    return api.get<StoryApiResponse<StoryDetailData>>(`/stories/${slug}`);
  },

  async getSameGenreStories(
    slug: string,
    limit = 6
  ): Promise<StoryApiResponse<SameGenreStoryItem[]>> {
    try {
      const res = await api.get<StoryApiResponse<SameGenreStoryItem[]>>(
        `/stories/${slug}/same-genre?limit=${limit}`
      );
      if (res && res.data) {
        return res;
      }
    } catch {
      // ignore
    }
    return {
      success: true,
      message: "Lấy danh sách truyện cùng thể loại thành công",
      data: [],
    };
  },
};

export default storyService;
