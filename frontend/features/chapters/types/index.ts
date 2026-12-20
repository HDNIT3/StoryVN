export type ChapterStatus =
  | 'DRAFT'
  | 'PENDING_REVIEW'
  | 'SCHEDULED'
  | 'PUBLISHED'
  | 'HIDDEN'
  | 'REJECTED';

export type ChapterAction = 'DRAFT' | 'SUBMIT' | 'WITHDRAW' | 'DISCARD_UPDATE';

export interface ChapterRevisionItem {
  _id: string;
  chapterId: string | { _id: string; chapterNumber?: number; title?: string; status?: ChapterStatus };
  storyId: string | { _id: string; title?: string; slug?: string; coverUrl?: string };
  authorId: string | { _id: string; displayName?: string; avatarUrl?: string };
  title: string;
  content: string;
  isFree: boolean;
  coinPrice: number;
  requirePreviousChapter: boolean;
  status: 'DRAFT' | 'PENDING_REVIEW' | 'APPROVED' | 'SCHEDULED' | 'REJECTED';
  isActive?: boolean;
  wordCount?: number;
  rejectReason?: string | null;
  reviewerId?: string | { _id: string; displayName?: string; avatarUrl?: string } | null;
  reviewedAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface ChapterItem {
  _id: string;
  id?: string;
  storyId: string;
  chapterNumber: number;
  title: string;
  content?: string;
  status: ChapterStatus;
  isFree: boolean;
  coinPrice: number;
  requirePreviousChapter: boolean;
  isUnlocked?: boolean;
  viewCount: number;
  wordCount?: number;
  publishAt?: string | null;
  releasedAt?: string | null;
  waitingForChapter?: number | null;
  rejectReason?: string | null;
  pendingRevision?: ChapterRevisionItem | null;
  createdAt: string;
  updatedAt: string;
}

export interface UnlockChapterResponse {
  unlock: {
    _id: string;
    userId: string;
    chapterId: string;
    coinPrice: number;
    unlockedAt: string;
  };
  wallet: {
    userId: string;
    balance: number;
    totalSpent: number;
    createdAt: string | null;
    updatedAt: string | null;
  };
  chapter: {
    _id: string;
    chapterNumber: number;
    title: string;
    content: string;
    wordCount: number;
    viewCount: number;
    isFree: boolean;
    coinPrice: number;
    requirePreviousChapter: boolean;
    isUnlocked: boolean;
  };
}

export interface PublicChapterItem {
  _id: string;
  chapterNumber: number;
  title: string;
  viewCount?: number;
  wordCount?: number;
  isFree?: boolean;
  coinPrice?: number;
  isUnlocked?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ChapterPurchaseHistoryItem {
  _id: string;
  coinPrice: number;
  unlockedAt: string;
  chapter: {
    _id: string;
    chapterNumber: number;
    title: string;
    coinPrice: number;
    isFree: boolean;
  } | null;
  story: {
    _id: string;
    title: string;
    slug: string;
    coverUrl?: string | null;
    authorName?: string;
  } | null;
}

export interface ChapterPurchaseHistoryResponse {
  items: ChapterPurchaseHistoryItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  summary: {
    totalUnlocked: number;
    totalCoinsSpent: number;
  };
}

export interface ChapterUnlockStatusResponse {
  chapterId: string;
  isUnlocked: boolean;
  isFree: boolean;
  coinPrice: number;
  requirePreviousChapter: boolean;
  unlockedAt?: string | null;
}

export interface PurchasedChaptersResponse {
  purchasedChapterIds: string[];
  total: number;
}

export interface CreateChapterPayload {
  publishAt?: string | null;
  storyId: string;
  chapterNumber?: number;
  title: string;
  content: string;
  isFree?: boolean;
  coinPrice?: number;
  requirePreviousChapter?: boolean;
  action?: ChapterAction;
}

export interface UpdateChapterPayload {
  publishAt?: string | null;
  expectedUpdatedAt?: string;
  scheduleAction?: 'RESCHEDULE' | 'PUBLISH_NOW' | 'CANCEL_TO_DRAFT';
  chapterNumber?: number;
  title?: string;
  content?: string;
  isFree?: boolean;
  coinPrice?: number;
  requirePreviousChapter?: boolean;
  action?: ChapterAction;
}

export interface BulkSubmitChaptersPayload {
  chapterIds: string[];
}

export interface BulkSubmitChaptersResponse {
  submittedCount: number;
  message: string;
}

export interface QueryChaptersParams {
  storyId: string;
  search?: string;
  status?: ChapterStatus;
  sortBy?: 'chapterNumber' | 'createdAt' | 'updatedAt' | 'viewCount';
  order?: 'asc' | 'desc';
  page?: number;
  limit?: number;
}

export interface ChapterOrderItem {
  chapterId: string;
  chapterNumber: number;
}

export interface ReorderChaptersPayload {
  orders: ChapterOrderItem[];
}

export interface ChapterStatsData {
  totalChapters: number;
  published: number;
  pending: number;
  draft: number;
  rejected: number;
  totalViews: number;
  totalWords: number;
  paidCount: number;
  freeCount: number;
  topViewed: ChapterItem[];
}

export interface StoryChaptersResponse {
  items: ChapterItem[];
  total: number;
  page: number;
  limit: number;
  story: {
    _id: string;
    title: string;
    slug: string;
    status: string;
  };
  stats?: {
    totalChapters: number;
    published: number;
    pending: number;
    draft: number;
    rejected: number;
    totalViews: number;
    totalWords?: number;
  } | null;
}

export interface AdminChapterItem extends Omit<ChapterItem, 'storyId'> {
  storyId: string | { _id: string; title: string; slug?: string; coverUrl?: string; authorId?: string | { _id: string; displayName?: string; email?: string; avatarUrl?: string | null } };
  isPendingRevisionReview?: boolean;
}

export interface AdminChapterCounts {
  all: number;
  pending: number;
  published: number;
  rejected: number;
  draft: number;
  hidden: number;
}

export interface QueryAdminChaptersParams {
  storyId?: string;
  status?: ChapterStatus;
  search?: string;
  page?: number;
  limit?: number;
  sortBy?: 'createdAt' | 'updatedAt' | 'chapterNumber' | 'title' | 'viewCount';
  sortOrder?: 'asc' | 'desc';
}

export interface PaginatedAdminChapters {
  items: AdminChapterItem[];
  pagination: {
    totalItems: number;
    itemCount: number;
    itemsPerPage: number;
    totalPages: number;
    currentPage: number;
  };
}
