export type StoryStatus = "DRAFT" | "PENDING_REVIEW" | "PUBLISHED" | "REJECTED";
export type StoryVisibility = "PUBLIC" | "PRIVATE";
export type StoryAgeRating = "ALL" | "13+" | "16+" | "18+";
export type StoryProgressState = "ONGOING" | "COMPLETED" | "ON_HOLD";
export type StoryAction = "DRAFT" | "SUBMIT" | "WITHDRAW" | "DISCARD";

export interface StoryRevisionItem {
  _id: string;
  status: "DRAFT" | "PENDING_REVIEW" | "APPROVED" | "REJECTED";
  title: string;
  description: string;
  coverUrl?: string | null;
  authorNote?: string;
  genreIds?: (string | PopulatedRef)[];
  tagIds?: (string | PopulatedRef)[];
  ageRating?: StoryAgeRating;
  rejectReason?: string | null;
  isActive?: boolean;
  isOfficial?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface PopulatedRef {
  _id: string;
  name: string;
  slug: string;
}

export interface StoryStats {
  viewsInRange?: number;
  viewCount: number;
  viewsToday?: number;
  viewsWeek?: number;
  viewsMonth?: number;
  viewsYear?: number;
  followCount: number;
  ratingCount: number;
  ratingAverage: number;
  chapterCount: number;
  wordCount?: number;
  commentCount?: number;
}

export interface StoryItem {
  _id: string;
  id?: string;
  authorId?: string;
  title: string;
  slug: string;
  description: string;
  coverUrl?: string | null;
  genreIds?: (string | PopulatedRef)[];
  tagIds?: (string | PopulatedRef)[];
  genres?: string[];
  tags?: string[];
  status: StoryStatus;
  visibility: StoryVisibility;
  hiddenByModerator?: boolean;
  hasBeenPublished?: boolean;
  ageRating?: StoryAgeRating;
  progressState?: StoryProgressState;
  authorNote?: string;
  stats: StoryStats;
  authorPenName?: string;
  rejectReason?: string | null;
  publishedAt?: string | null;
  pendingRevision?: StoryRevisionItem | null;
  updatedAt: string;
  createdAt: string;
}

export interface CreateStoryPayload {
  title: string;
  slug?: string;
  description?: string;
  coverImage?: string;
  coverUrl?: string;
  genreIds?: string[];
  tagIds?: string[];
  ageRating?: StoryAgeRating;
  progressState?: StoryProgressState;
  visibility?: StoryVisibility;
  authorNote?: string;
  action?: StoryAction;
}

export type UpdateStoryPayload = Partial<CreateStoryPayload>;

export type MyStorySortOption =
  | "updatedAt"
  | "createdAt"
  | "title"
  | "viewCount"
  | "viewsToday"
  | "viewsWeek"
  | "viewsMonth"
  | "viewsYear"
  | "chapterCount";

export interface QueryMyStoriesParams {
  startDate?: string;
  endDate?: string;
  visibility?: StoryVisibility;
  status?: StoryStatus;
  search?: string;
  page?: number;
  limit?: number;
  sortBy?: MyStorySortOption;
  sortOrder?: "asc" | "desc";
}

export interface StoryDailyViewsData {
  story: {
    _id: string;
    title: string;
    slug: string;
    coverUrl?: string | null;
    totalViews: number;
    viewsToday: number;
    viewsWeek: number;
    viewsMonth: number;
    viewsYear: number;
  };
  mode?: "all" | "range";
  days: number | null;
  startDate?: string | null;
  endDate?: string | null;
  series: Array<{
    date: string;
    label: string;
    views: number;
  }>;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
}

export interface PaginatedStories {
  items: StoryItem[];
  pagination: PaginationMeta;
}

export interface RecentUpdatedStoryItem {
  _id: string;
  title: string;
  slug: string;
  genres: PopulatedRef[];
  genre: string;
  latestChapter: string;
  latestChapterNumber?: number | null;
  author: string;
  updatedAt: string;
}

export interface QueryRecentStoriesParams {
  genreId?: string;
  search?: string;
  page?: number;
  limit?: number;
}

export interface PaginatedRecentStories {
  items: RecentUpdatedStoryItem[];
  pagination: PaginationMeta;
}

export interface StoryApiResponse<T = unknown> {
  success: boolean;
  message: string;
  data: T;
}

export interface AdminStoryAuthor {
  _id: string;
  displayName: string;
  email: string;
  avatarUrl?: string | null;
  role: string;
  createdAt?: string;
}

export interface AdminStoryItem extends Omit<StoryItem, "authorId"> {
  authorId?: AdminStoryAuthor | string | null;
  authorProfile?: {
    penName?: string;
    biography?: string | null;
    storyCount?: number;
    level?: number;
  } | null;
  isPendingReview?: boolean;
}

export interface AdminStoryCounts {
  all: number;
  pending: number;
  published: number;
  rejected: number;
  draft: number;
  hidden: number;
}

export interface MyStoryCounts extends Omit<AdminStoryCounts, "hidden"> {
  totalViews: number;
  totalChapters: number;
  selectedPeriodViews: number | null;
  viewsToday: number;
  viewsWeek: number;
  viewsMonth: number;
  viewsYear: number;
}

export interface QueryAdminStoriesParams {
  startDate?: string;
  endDate?: string;
  status?: StoryStatus;
  visibility?: StoryVisibility;
  genreId?: string;
  search?: string;
  page?: number;
  limit?: number;
  sortBy?: string;
  sortOrder?: "asc" | "desc";
}

export interface PaginatedAdminStories {
  items: AdminStoryItem[];
  pagination: PaginationMeta;
}

export interface TopViewStoryItem {
  _id: string;
  title: string;
  slug: string;
  coverUrl?: string | null;
  author: string;
  viewCount: number;
  totalViewCount?: number;
  periodViews?: number;
  timeFrame?: StoryViewTimeFrame;
}

export interface TopWordCountStoryItem {
  _id: string;
  title: string;
  slug: string;
  coverUrl?: string | null;
  author: string;
  wordCount: number;
  chapterCount: number;
  viewCount: number;
}

export type StorySortOption =
  | "published"
  | "updated"
  | "views"
  | "viewsToday"
  | "viewsWeek"
  | "viewsMonth"
  | "viewsYear"
  | "chapters"
  | "rating";

export type StoryViewTimeFrame = "all" | "today" | "week" | "month" | "year";

export interface FilterStoriesParams {
  startDate?: string;
  endDate?: string;
  search?: string;
  genre?: string;
  tag?: string;
  progressState?: StoryProgressState | StoryProgressState[];
  sortBy?: StorySortOption;
  timeFrame?: StoryViewTimeFrame;
  page?: number;
  limit?: number;
}

export interface FilteredStoryAuthor {
  _id: string | null;
  name: string;
  avatar?: string | null;
}

export interface FilteredStoryItem {
  latestChapterAt?: string | null;
  _id: string;
  title: string;
  slug: string;
  coverUrl?: string | null;
  description: string;
  progressState: StoryProgressState;
  stats: StoryStats;
  author: FilteredStoryAuthor;
  genres: PopulatedRef[];
  tags?: PopulatedRef[];
  publishedAt?: string | null;
  updatedAt: string;
}

export interface PaginatedFilteredStories {
  personalized?: boolean;
  items: FilteredStoryItem[];
  pagination: PaginationMeta;
}

export interface StoryDetailAuthor {
  _id: string | null;
  slug: string;
  displayName: string;
  penName: string;
  name: string;
  avatar?: string | null;
  bio?: string;
  storyCount?: number;
}

export interface SameGenreStoryItem {
  _id: string;
  title: string;
  slug: string;
  coverUrl?: string | null;
  author: {
    _id: string | null;
    name: string;
    slug?: string | null;
  };
  stats: {
    chapterCount: number;
    viewCount: number;
    ratingAverage: number;
  };
  genres: PopulatedRef[];
  progressState?: StoryProgressState;
  updatedAt: string;
}

export interface StoryDetailData {
  _id: string;
  title: string;
  slug: string;
  coverUrl?: string | null;
  description: string;
  authorNote?: string;
  ageRating?: StoryAgeRating;
  progressState?: StoryProgressState;
  status: StoryStatus;
  visibility: StoryVisibility;
  stats: StoryStats;
  genres: PopulatedRef[];
  tags: PopulatedRef[];
  author: StoryDetailAuthor;
  publishedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  sameGenreStories?: SameGenreStoryItem[];
}
