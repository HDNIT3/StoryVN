import type { UserRole } from "@/features/user";

export type AuthorRequestStatus = "PENDING" | "APPROVED" | "REJECTED";

export type AuthorProfileStatus = "ACTIVE" | "INACTIVE";

export type ReviewAction = "APPROVED" | "REJECTED";

export interface CreateAuthorRequestPayload {
  penName: string;
  biography?: string;
  website?: string;
  socialLinks?: Record<string, string>;
  bankName?: string;
  bankAccountNumber?: string;
  bankAccountName?: string;
  reason?: string;
}

export interface UpdateAuthorRequestPayload {
  penName?: string;
  biography?: string;
  website?: string;
  socialLinks?: Record<string, string>;
  bankName?: string;
  bankAccountNumber?: string;
  bankAccountName?: string;
  reason?: string;
}

export interface UpdateAuthorProfilePayload {
  coverUrl?: string;
  biography?: string;
  website?: string;
  socialLinks?: Record<string, string>;
  bankName?: string;
  bankAccountNumber?: string;
  bankAccountName?: string;
}

export interface ReviewAuthorRequestPayload {
  status: ReviewAction;
  adminNote?: string;
}

export interface QueryAuthorRequestsParams {
  page?: number;
  limit?: number;
  status?: AuthorRequestStatus;
  search?: string;
}

export interface AuthorRequestItem {
  _id: string;
  userId:
  | string
  | {
    _id: string;
    email: string;
    displayName: string;
    avatarUrl?: string | null;
    role: UserRole;
    status: string;
  };
  penName: string;
  biography?: string | null;
  website?: string | null;
  socialLinks?: Record<string, string>;
  bankName?: string | null;
  bankAccountNumber?: string | null;
  bankAccountName?: string | null;
  reason?: string | null;
  status: AuthorRequestStatus;
  processedBy?:
  | string
  | {
    _id: string;
    email: string;
    displayName: string;
    role: UserRole;
  }
  | null;
  processedAt?: string | null;
  adminNote?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface AuthorProfileItem {
  _id: string;
  userId: string;
  slug?: string;
  penName: string;
  coverUrl?: string | null;
  biography?: string | null;
  website?: string | null;
  socialLinks?: Record<string, string>;
  bankName?: string | null;
  bankAccountNumber?: string | null;
  bankAccountName?: string | null;
  followerCount?: number;
  storyCount?: number;
  totalViews?: number;
  status: AuthorProfileStatus;
  createdAt?: string;
  updatedAt?: string;
}

export interface AuthorRequestStatusData {
  currentRole: UserRole;
  isAuthor: boolean;
  isProcessed: boolean;
  canEdit: boolean;
  request: AuthorRequestItem | null;
  authorProfile: AuthorProfileItem | null;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
}

export interface PaginatedAuthorRequests {
  items: AuthorRequestItem[];
  pagination: PaginationMeta;
  counts?: {
    all: number;
    pending: number;
    approved: number;
    rejected: number;
  };
}

export interface AuthorRequestApiResponse<T = unknown> {
  success: boolean;
  message: string;
  data: T;
}

export interface AuthorDonateInfo {
  bankName?: string | null;
  bankAccountNumber?: string | null;
  bankAccountName?: string | null;
}

export interface PublicAuthorProfile {
  _id: string;
  slug: string;
  displayName: string;
  penName: string;
  avatarUrl?: string | null;
  coverUrl?: string | null;
  biography?: string | null;
  website?: string | null;
  socialLinks?: Record<string, string>;
  followerCount: number;
  storyCount: number;
  totalViews: number;
  totalChapters: number;
  ratingAverage: number | null;
  counts: {
    all: number;
    ongoing: number;
    completed: number;
    onHold: number;
  };
  joinedAt: string;
  donateInfo?: AuthorDonateInfo;
}

export interface AuthorStoryItem {
  _id: string;
  title: string;
  slug: string;
  coverUrl?: string | null;
  description?: string;
  genres: Array<{ _id: string; name: string; slug: string }>;
  tags: Array<{ _id: string; name: string; slug: string }>;
  ageRating: string;
  progressState: string;
  stats: {
    viewCount: number;
    followCount: number;
    ratingAverage: number;
    ratingCount: number;
    chapterCount: number;
    wordCount: number;
  };
  updatedAt: string;
  publishedAt?: string;
}

export interface QueryAuthorPublicStoriesParams {
  page?: number;
  limit?: number;
  progressState?: string;
  sortBy?: "latest" | "views" | "rating" | "chapters";
  search?: string;
}

export interface PaginatedAuthorStories {
  items: AuthorStoryItem[];
  pagination: PaginationMeta;
}

export interface AuthorCommunityStats {
  totalAuthors: number;
  totalStories: number;
  totalChapters: number;
}

export interface AuthorListItem {
  _id: string;
  userId: string;
  slug: string;
  displayName: string;
  penName: string;
  avatarUrl?: string | null;
  biography?: string | null;
  genres: Array<{ _id: string; name: string; slug: string }>;
  followerCount: number;
  storyCount: number;
  totalViews: number;
  joinedAt?: string;
  latestStoryUpdatedAt?: string;
}

export interface QueryAuthorsParams {
  page?: number;
  limit?: number;
  search?: string;
  sortBy?: "featured" | "newest" | "updated" | "stories";
  genreId?: string;
  progressState?: string;
  hasBio?: "all" | "yes" | "no";
}

export interface PaginatedAuthorsList {
  items: AuthorListItem[];
  pagination: PaginationMeta;
}

export interface AuthorChartPoint {
  date: string;
  label: string;
  value: number;
}

export interface AuthorChartSeries {
  items: AuthorChartPoint[];
  total: number;
  growthPercent: number;
}

export interface AuthorRecentCommentItem {
  _id: string;
  user: {
    displayName: string;
    avatarUrl?: string | null;
  };
  story: {
    _id: string;
    title: string;
    slug: string;
  } | null;
  chapter: {
    _id: string;
    chapterNumber: number;
    title: string;
  } | null;
  content: string;
  likeCount: number;
  createdAt: string;
}

export interface AuthorRecentNotificationItem {
  _id: string;
  type: string;
  title: string;
  message: string;
  isRead: boolean;
  storySlug?: string | null;
  chapterNumber?: number | null;
  createdAt: string;
}

export interface AuthorOverviewData {
  range: { mode?: "all" | "range"; startDate: string | null; endDate: string | null; dayCount: number | null; timeZone: string };
  stats: {
    totalStories: number;
    publishedStories: number;
    storiesThisMonth: number;
    totalChapters: number;
    publishedChapters: number;
    chaptersThisMonth: number;
    totalViews: number;
    viewsToday?: number;
    viewsYesterday?: number;
    viewsTodayGrowthPercent?: number;
    viewsWeek?: number;
    viewsWeekGrowthPercent?: number;
    views30Days?: number;
    viewsThisMonth: number;
    viewsGrowthPercent: number;
    totalCoins: number;
    walletBalance: number;
    coinsThisMonth: number;
    coinsGrowthPercent: number;
    totalWords: number;
    totalFollowers: number;
    followersThisMonth: number;
    followersGrowthPercent: number;
    totalComments: number;
    commentsThisMonth: number;
    commentsGrowthPercent: number;
    totalRatings: number;
    ratingsThisMonth: number;
    ratingsGrowthPercent: number;
    ratingAverage: number;
  };
  charts: {
    reads: {
      selectedRange: AuthorChartSeries;
      "7days": AuthorChartSeries;
      "30days": AuthorChartSeries;
      "90days": AuthorChartSeries;
    };
    revenue: {
      selectedRange: AuthorChartSeries;
      "7days": AuthorChartSeries;
      "30days": AuthorChartSeries;
      "90days": AuthorChartSeries;
    };
  };
  recentComments: AuthorRecentCommentItem[];
  recentNotifications: AuthorRecentNotificationItem[];
}

export interface AuthorStoryRevenueBreakdown {
  storyId: string;
  title: string;
  slug: string;
  coverImage?: string;
  chapterCount: number;
  unlockCount: number;
  totalCoins: number;
  percentage: number;
}

export interface AuthorRevenueSummary {
  totalCoinsEarned: number;
  totalUnlocks: number;
  storyCount: number;
  storiesBreakdown: AuthorStoryRevenueBreakdown[];
}

export interface AuthorRevenueHistoryItem {
  _id: string;
  coinPrice: number;
  unlockedAt: string;
  reader: {
    _id: string;
    displayName: string;
    avatarUrl?: string | null;
  } | null;
  chapter: {
    _id: string;
    chapterNumber: number;
    title?: string;
  } | null;
  story: {
    _id: string;
    title: string;
    slug: string;
  coverImage?: string | null;
  } | null;
}

export interface AuthorRevenueHistoryResponse {
  items: AuthorRevenueHistoryItem[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNextPage: boolean;
    hasPreviousPage: boolean;
  };
  summary: AuthorRevenueSummary;
}

export interface QueryAuthorRevenueParams {
  page?: number;
  limit?: number;
  search?: string;
  storyId?: string;
}

