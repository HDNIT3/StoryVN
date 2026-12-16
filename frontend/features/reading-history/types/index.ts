export type ReadingHistorySortOption = "lastReadAt" | "progress" | "title";

export type ReadingStatusFilter = "reading" | "completed";

export interface ReadingHistoryChapterInfo {
  _id: string;
  chapterNumber: number;
  title: string;
}

export interface ReadingHistoryStoryInfo {
  _id: string;
  title: string;
  slug: string;
  coverUrl?: string | null;
}

export interface ReadingHistoryChapterDetail {
  chapter: ReadingHistoryChapterInfo | null;
  firstReadAt: string;
  lastReadAt: string;
  readCount: number;
}

export interface ReadingHistoryStoryItem {
  story: ReadingHistoryStoryInfo;
  firstReadAt: string;
  lastReadAt: string;
  highestChapterNumber: number;
  chaptersReadCount: number;
  /** Tổng số chương đã phát hành của truyện (dùng để tính % tiến độ) */
  totalChapters: number;
  readCount: number;
  progressPercent: number;
  currentChapter: ReadingHistoryChapterInfo | null;
  recentChapters: ReadingHistoryChapterDetail[];
}

export interface ReadingHistoryStoryDetail {
  story: ReadingHistoryStoryInfo;
  firstReadAt: string;
  lastReadAt: string;
  highestChapterNumber: number;
  chaptersReadCount: number;
  totalChapters: number;
  readCount: number;
  progressPercent: number;
  currentChapter: ReadingHistoryChapterInfo | null;
  chapters: ReadingHistoryChapterDetail[];
}

export interface QueryReadingHistoryParams {
  search?: string;
  genre?: string;
  status?: ReadingStatusFilter;
  minChapterNumber?: number;
  from?: string;
  to?: string;
  sortBy?: ReadingHistorySortOption;
  page?: number;
  limit?: number;
}

export interface ReadingHistoryPagination {
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
}

export interface PaginatedReadingHistory {
  items: ReadingHistoryStoryItem[];
  pagination: ReadingHistoryPagination;
}

export interface RecordReadingHistoryResult {
  recorded: boolean;
  log: {
    _id: string;
    storyId: string;
    chapterId: string;
    readAt: string;
  };
}
