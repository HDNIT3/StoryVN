import { ForumPost, ForumPostDocument, ForumPostStatus } from '../forum/schemas/forum-post.schema.js';
import { ContentReport, ContentReportDocument, ContentReportStatus } from '../reports/schemas/content-report.schema.js';
import { SupportTicket, SupportTicketDocument, SupportTicketStatus } from '../support/schemas/support-ticket.schema.js';
import { accumulateContentActivity, buildOverviewTimeline, contentStoryRow, dashboardGrowth, summarizeRatingDistribution, summarizeTransactionStatuses } from './dashboard-aggregation.js';
import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Transaction, TransactionDocument } from '../payments/schemas/transaction.schema.js';
import { TransactionStatus } from '../payments/enums/transaction-status.enum.js';
import { User, UserDocument, UserRole, UserStatus } from '../users/schemas/user.schema.js';
import { AuthorRequest, AuthorRequestDocument, AuthorRequestStatus } from '../users/schemas/author-request.schema.js';
import { Story, StoryDocument, StoryStatus } from '../stories/schemas/story.schema.js';
import { StoryDailyView, StoryDailyViewDocument } from '../stories/schemas/story-daily-view.schema.js';
import { Chapter, ChapterDocument, ChapterStatus } from '../chapters/schemas/chapter.schema.js';
import { Comment, CommentDocument, CommentStatus } from '../comments/schemas/comment.schema.js';
import { StoryRating, StoryRatingDocument, StoryRatingStatus } from '../story-ratings/schemas/story-rating.schema.js';
import { Genre, GenreDocument } from '../genres/schemas/genre.schema.js';
import { DateRangeQueryDto } from '../../common/dto/date-range.dto.js';
import { OPEN_STATUSES, WithdrawalStatus } from '../withdrawals/enums/withdrawal-status.enum.js';
import { WithdrawalDocument, WithdrawalRequest } from '../withdrawals/schemas/withdrawal-request.schema.js';
import { ContentStatisticsQueryDto } from './content-statistics-query.dto.js';
import { AuthorSearchQueryDto } from './author-search-query.dto.js';
import { addActivity, authorCandidates, authorPage, type AuthorMetrics } from './author-search.js';
import { RevisionStatus } from '../../common/enums/revision-status.enum.js';
import { AuthorProfile, AuthorProfileDocument } from '../users/schemas/author-profile.schema.js';
import { dateRangeKeys, dateRangeMatch, previousDateRange, resolveDateRange } from '../../common/utils/date-range.util.js';

@Injectable()
export class AdminDashboardService {
  constructor(
    @InjectModel(Transaction.name)
    private readonly transactionModel: Model<TransactionDocument>,
    @InjectModel(User.name)
    private readonly userModel: Model<UserDocument>,
    @InjectModel(AuthorRequest.name)
    private readonly authorRequestModel: Model<AuthorRequestDocument>,
    @InjectModel(Story.name)
    private readonly storyModel: Model<StoryDocument>,
    @InjectModel(StoryDailyView.name)
    private readonly storyDailyViewModel: Model<StoryDailyViewDocument>,
    @InjectModel(Chapter.name)
    private readonly chapterModel: Model<ChapterDocument>,
    @InjectModel(Comment.name)
    private readonly commentModel: Model<CommentDocument>,
    @InjectModel(StoryRating.name)
    private readonly ratingModel: Model<StoryRatingDocument>,
    @InjectModel(Genre.name)
    private readonly genreModel: Model<GenreDocument>,
    @InjectModel(AuthorProfile.name)
    private readonly authorProfileModel: Model<AuthorProfileDocument>,
    @InjectModel(WithdrawalRequest.name)
    private readonly withdrawalModel: Model<WithdrawalDocument>,
    @InjectModel(ForumPost.name) private readonly posts: Model<ForumPostDocument>,
    @InjectModel(ContentReport.name) private readonly reports: Model<ContentReportDocument>,
    @InjectModel(SupportTicket.name) private readonly tickets: Model<SupportTicketDocument>,
  ) {}

  async getPendingCounts(role: UserRole) {
    const [forum, authors, stories, chapters, reports, support, withdrawals, transactions] = await Promise.all([
      this.posts.countDocuments({ status: ForumPostStatus.PENDING }),
      this.authorRequestModel.countDocuments({ status: AuthorRequestStatus.PENDING }),
      this.storyModel.countDocuments({
        $or: [{ status: StoryStatus.PENDING_REVIEW }, { 'revisions.status': RevisionStatus.PENDING_REVIEW }],
      }),
      this.chapterModel.countDocuments({
        $or: [{ status: ChapterStatus.PENDING_REVIEW }, { 'revisions.status': RevisionStatus.PENDING_REVIEW }],
      }),
      this.reports.countDocuments({ status: ContentReportStatus.PENDING }),
      this.tickets.countDocuments({ status: SupportTicketStatus.OPEN }),
      this.withdrawalModel.countDocuments({ status: WithdrawalStatus.PENDING }),
      role === UserRole.ADMIN ? this.transactionModel.countDocuments({ status: TransactionStatus.PENDING }) : undefined,
    ]);
    return { forum, authors, stories, chapters, reports, support, withdrawals, transactions };
  }

  private async authorDirectory() {
    const [applications, profiles, storyAuthors] = await Promise.all([
      this.authorRequestModel.find({ status: AuthorRequestStatus.PENDING })
        .select('userId penName').sort({ createdAt: 1, _id: 1 }).lean(),
      this.authorProfileModel.find().select('userId penName').lean(),
      this.storyModel.distinct('authorId'),
    ]);
    const authors = await this.userModel.find({
      $or: [
        { role: UserRole.AUTHOR },
        { _id: { $in: applications.map(item => item.userId) } },
        { _id: { $in: storyAuthors } },
      ],
    }).select('_id displayName').sort({ displayName: 1, _id: 1 }).lean();
    const names = new Map([...applications, ...profiles].map(item => [item.userId.toString(), item.penName]));
    return authors.map(author => {
      const _id = author._id.toString();
      const penName = names.get(_id) || null;
      return { _id, displayName: author.displayName, penName, name: `${author.displayName} - ${penName || 'Chưa có bút danh'}` };
    });
  }

  async searchAuthors(query: AuthorSearchQueryDto) {
    const allTime = query.days === undefined && query.startDate === undefined && query.endDate === undefined;
    const range = allTime ? null : resolveDateRange(query);
    const authors = authorCandidates(await this.authorDirectory(), query);
    const metrics = new Map<string, AuthorMetrics>();
    for (const author of authors) {
      metrics.set(author._id, { ...author, stories: 0, chapters: 0, views: 0 });
    }
    if (!metrics.size) return authorPage([], query);
    const stories = await this.storyModel.find({ authorId: { $in: [...metrics.keys()] } })
      .select('_id authorId status').lean();
    const owners = new Map<string, AuthorMetrics>();
    for (const story of stories) {
      const owner = metrics.get(story.authorId.toString());
      if (!owner) continue;
      owners.set(story._id.toString(), owner);
      if (story.status === StoryStatus.PUBLISHED) owner.stories++;
    }
    const storyId = { $in: stories.map(story => story._id) };
    type Total = { _id: Types.ObjectId; count: number };
    const [chapters, views] = await Promise.all([
      this.chapterModel.aggregate<Total>([
        { $match: { storyId, ...(range && dateRangeMatch('createdAt', range)) } },
        { $group: { _id: '$storyId', count: { $sum: 1 } } },
      ]),
      this.storyDailyViewModel.aggregate<Total>([
        { $match: { storyId, ...(range && { date: { $gte: range.startDate, $lte: range.endDate } }) } },
        { $group: { _id: '$storyId', count: { $sum: '$views' } } },
      ]),
    ]);
    addActivity(owners, 'chapters', chapters);
    addActivity(owners, 'views', views);
    return authorPage([...metrics.values()], query);
  }

  async getContentStatistics(query: ContentStatisticsQueryDto = {}) {
    const allTime = query.days === undefined && query.startDate === undefined && query.endDate === undefined;
    const range = resolveDateRange(allTime ? { days: 1 } : query);
    const withinRange = (field: string) => allTime ? {} : dateRangeMatch(field, range);
    const authorId = query.authorId ? new Types.ObjectId(query.authorId) : undefined;
    // Scope chapters by their parent story, including stories created before the selected period.
    const requestFilter = { status: AuthorRequestStatus.PENDING, ...(authorId ? { userId: authorId } : {}), ...withinRange('createdAt') };
    const [stories, pendingRequests, authors] = await Promise.all([
      this.storyModel.find(authorId ? { authorId } : {})
        .select('_id title slug authorId genreIds status createdAt').lean(),
      this.authorRequestModel.find(requestFilter).sort({ createdAt: 1 }).limit(5).lean(),
      this.authorDirectory(),
    ]);
    const storyIds = stories.map((story) => story._id);
    const chapterFilter = { storyId: { $in: storyIds }, ...withinRange('createdAt') };
    const [ratingGroups, chapterGroups, viewGroups, genres, pendingStories, pendingChapters, requestCount] = await Promise.all([
      this.ratingModel.aggregate<{ _id: number; count: number }>([
        { $match: { ...withinRange('createdAt'), ...(authorId ? { storyId: { $in: storyIds } } : {}) } },
        { $group: { _id: '$rating', count: { $sum: 1 } } },
      ]),
      this.chapterModel.aggregate([
        { $match: chapterFilter },
        { $group: { _id: { storyId: '$storyId', status: '$status', pendingReview: { $or: [
          { $eq: ['$status', ChapterStatus.PENDING_REVIEW] },
          { $in: [RevisionStatus.PENDING_REVIEW, { $ifNull: ['$revisions.status', []] }] },
        ] }, date: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: '+07:00' } } }, count: { $sum: 1 } } },
      ]),
      this.storyDailyViewModel.aggregate([
        { $match: { storyId: { $in: storyIds }, ...(allTime ? {} : { date: { $gte: range.startDate, $lte: range.endDate } }) } },
        { $group: { _id: { storyId: '$storyId', date: '$date' }, views: { $sum: '$views' } } },
      ]),
      this.genreModel.find().select('_id name').lean(),
      this.storyModel.find({ ...(authorId ? { authorId } : {}), status: StoryStatus.PENDING_REVIEW, ...withinRange('createdAt') })
        .sort({ createdAt: 1 }).limit(5).lean(),
      this.chapterModel.find({ ...chapterFilter, $or: [
        { status: ChapterStatus.PENDING_REVIEW },
        { 'revisions.status': RevisionStatus.PENDING_REVIEW },
      ] }).sort({ createdAt: 1 }).limit(5).lean(),
      this.authorRequestModel.countDocuments(requestFilter),
    ]);
    const authorNames = new Map(authors.map(author => [author._id, author.displayName]));
    const genreNames = new Map(genres.map((genre) => [genre._id.toString(), genre.name]));
    const storyNames = new Map(stories.map((story) => [story._id.toString(), story.title]));
    const timeline = new Map<string, { date: string; label: string; stories: number; chapters: number; views: number }>();
    const day = (date: string) => {
      if (!timeline.has(date)) timeline.set(date, { date, label: allTime ? date : `${date.slice(8)}/${date.slice(5, 7)}`, stories: 0, chapters: 0, views: 0 });
      return timeline.get(date)!;
    };
    if (!allTime) dateRangeKeys(range).forEach(day);
    const counts = { stories: 0, chapters: 0, authors: 0, views: 0 };
    const storyStatuses: Record<string, number> = {};
    const chapterStatuses: Record<string, number> = {};
    const categories = new Map<string, number>();
    const rows = new Map(stories.map(story => contentStoryRow(story, {
      allTime, range, counts, storyStatuses, categories, day, authorNames,
    })));
    const pendingChapterCount = accumulateContentActivity({ rows, chapterGroups, viewGroups, counts, chapterStatuses, day });
    const activeRows = [...rows.values()].filter((row) => row.newStory || row.chapters > 0 || row.views > 0)
      .sort((a, b) => b.views - a.views || b.chapters - a.chapters || a._id.localeCompare(b._id));
    counts.authors = new Set(activeRows.map((row) => row.authorId).filter(Boolean)).size;
    const categoryTotal = [...categories.values()].reduce((sum, count) => sum + count, 0);
    const ratings: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    for (const group of ratingGroups) {
      if (group._id >= 1 && group._id <= 5) ratings[group._id] = group.count;
    }
    return {
      counts, storyStatuses, chapterStatuses, ratings,
      authors: authors.map(({ _id, name, penName }) => ({ _id, name, penName })),
      timeline: [...timeline.values()].sort((a, b) => a.date.localeCompare(b.date)),
      categories: [...categories].map(([id, count]) => ({ id, name: genreNames.get(id) || 'Khác', count, percentage: categoryTotal ? Math.round(count / categoryTotal * 100) : 0 })),
      stories: activeRows,
      pending: { stories: storyStatuses[StoryStatus.PENDING_REVIEW] || 0, chapters: pendingChapterCount, authorRequests: requestCount },
      urgentQueue: {
        stories: pendingStories.map((story) => ({ _id: story._id.toString(), title: story.title, slug: story.slug, authorName: authorNames.get(story.authorId.toString()) || 'Tác giả', createdAt: story.createdAt })),
        chapters: pendingChapters.map((chapter) => ({ _id: chapter._id.toString(), title: chapter.title, chapterNumber: chapter.chapterNumber, storyTitle: storyNames.get(chapter.storyId.toString()) || 'Truyện', createdAt: chapter.createdAt })),
        authorRequests: pendingRequests.map((request) => ({ _id: request._id.toString(), penName: request.penName, userName: authorNames.get(request.userId.toString()) || 'Người dùng', userEmail: '', createdAt: request.createdAt })),
      },
    };
  }

  /**
   * Tổng quan thống kê toàn diện cho Admin Dashboard
   * Omitted dates return all time; explicit dates/days select a bounded period.
   */
  async getFinancialSummary() {
    const [topUps, withdrawals] = await Promise.all([
      this.transactionModel.aggregate<{ total: number }>([
        { $match: { status: TransactionStatus.SUCCESS } },
        { $group: { _id: null, total: { $sum: '$amount' } } },
      ]),
      this.withdrawalModel.aggregate<{ _id: WithdrawalStatus; total: number }>([
        { $match: { status: { $in: [...OPEN_STATUSES, WithdrawalStatus.COMPLETED] } } },
        { $group: { _id: '$status', total: { $sum: '$amount' } } },
      ]),
    ]);
    const amountByStatus = new Map(withdrawals.map(({ _id, total }) => [_id, total]));

    return {
      successfulTopUps: topUps[0]?.total ?? 0,
      paidRoyalties: amountByStatus.get(WithdrawalStatus.COMPLETED) ?? 0,
      pendingRoyalties: OPEN_STATUSES.reduce((total, status) => total + (amountByStatus.get(status) ?? 0), 0),
    };
  }

  async getOverview(query?: DateRangeQueryDto | number) {
    const rangeQuery = typeof query === 'number' ? { days: query } : query;
    const allTime = rangeQuery?.days === undefined && rangeQuery?.startDate === undefined && rangeQuery?.endDate === undefined;
    // Keep a finite comparison window for today/yesterday fields while all-time
    // cohorts and totals deliberately omit date predicates.
    const range = resolveDateRange(allTime ? { days: 1 } : rangeQuery);
    const startOfToday = range.start;
    
    const startOfThisMonth = range.start;
    const previousRange = previousDateRange(range);
    const startOfLastMonth = previousRange.start;
    const withinRange = (field: string) => allTime ? {} : dateRangeMatch(field, range);

    const [
      totalRevenueResult,
      revenueTodayResult,
      revenueThisMonthResult,
      revenueLastMonthResult,
      txStatusCounts,
      coinStatsResult,
    ] = await Promise.all([
      this.transactionModel.aggregate([
        { $match: { status: TransactionStatus.SUCCESS, ...withinRange('createdAt') } },
        {
          $group: {
            _id: null,
            totalRevenue: { $sum: '$amount' },
            totalCoins: { $sum: '$totalCoin' },
            count: { $sum: 1 },
          },
        },
      ]),
      this.transactionModel.aggregate([
        {
          $match: {
            status: TransactionStatus.SUCCESS, ...withinRange('createdAt'),
          },
        },
        {
          $group: {
            _id: null,
            todayRevenue: { $sum: '$amount' },
            todayCoins: { $sum: '$totalCoin' },
            count: { $sum: 1 },
          },
        },
      ]),
      this.transactionModel.aggregate([
        {
          $match: {
            status: TransactionStatus.SUCCESS, ...withinRange('createdAt'),
          },
        },
        {
          $group: {
            _id: null,
            monthRevenue: { $sum: '$amount' },
            count: { $sum: 1 },
          },
        },
      ]),
      allTime ? Promise.resolve([]) : this.transactionModel.aggregate([
        {
          $match: {
            status: TransactionStatus.SUCCESS,
            createdAt: { $gte: startOfLastMonth, $lt: startOfThisMonth },
          },
        },
        {
          $group: {
            _id: null,
            monthRevenue: { $sum: '$amount' },
            count: { $sum: 1 },
          },
        },
      ]),
      this.transactionModel.aggregate([
        { $match: withinRange('createdAt') },
        {
          $group: {
            _id: '$status',
            count: { $sum: 1 },
            amount: { $sum: '$amount' },
          },
        },
      ]),
      this.transactionModel.aggregate([
        { $match: { status: TransactionStatus.SUCCESS, ...withinRange('createdAt') } },
        {
          $group: {
            _id: null,
            baseCoin: { $sum: '$coinAmount' },
            bonusCoin: { $sum: '$bonusCoin' },
            totalCoin: { $sum: '$totalCoin' },
          },
        },
      ]),
    ]);

    const totalRevenue = totalRevenueResult[0]?.totalRevenue || 0;
    const totalTransactions = totalRevenueResult[0]?.count || 0;
    const todayRevenue = revenueTodayResult[0]?.todayRevenue || 0;
    const todayTransactions = revenueTodayResult[0]?.count || 0;
    const thisMonthRevenue = revenueThisMonthResult[0]?.monthRevenue || 0;
    const lastMonthRevenue = revenueLastMonthResult[0]?.monthRevenue || 0;

    let revenueGrowth = dashboardGrowth(thisMonthRevenue, lastMonthRevenue);

    const txStatusMap = summarizeTransactionStatuses(txStatusCounts);

    const [
      totalUsers,
      activeUsers,
      bannedUsers,
      usersCount,
      authorsCount,
      managersCount,
      adminsCount,
      newUsersToday,
      newUsersYesterday,
      newUsers7Days,
      pendingAuthorRequests,
    ] = await Promise.all([
      this.userModel.countDocuments(withinRange('createdAt')),
      this.userModel.countDocuments({ status: UserStatus.ACTIVE, ...withinRange('createdAt') }),
      this.userModel.countDocuments({ status: UserStatus.BANNED, ...withinRange('createdAt') }),
      this.userModel.countDocuments({ role: UserRole.USER, ...withinRange('createdAt') }),
      this.userModel.countDocuments({ role: UserRole.AUTHOR, ...withinRange('createdAt') }),
      this.userModel.countDocuments({ role: UserRole.MANAGER, ...withinRange('createdAt') }),
      this.userModel.countDocuments({ role: UserRole.ADMIN, ...withinRange('createdAt') }),
      this.userModel.countDocuments(withinRange('createdAt')),
      allTime ? Promise.resolve(0) : this.userModel.countDocuments({ createdAt: { $gte: previousRange.start, $lt: previousRange.endExclusive } }),
      this.userModel.countDocuments(withinRange('createdAt')),
      this.authorRequestModel.countDocuments({ status: AuthorRequestStatus.PENDING, ...withinRange('createdAt') }),
    ]);

    let userGrowthToday = dashboardGrowth(newUsersToday, newUsersYesterday);

    const [
      totalStories,
      publishedStories,
      pendingStories,
      rejectedStories,
      draftStories,
      storyStatsAgg,
      totalChapters,
      publishedChapters,
      pendingChapters,
      rejectedChapters,
      draftChapters,
    ] = await Promise.all([
      this.storyModel.countDocuments(withinRange('createdAt')),
      this.storyModel.countDocuments({ status: StoryStatus.PUBLISHED, ...withinRange('createdAt') }),
      this.storyModel.countDocuments({ status: StoryStatus.PENDING_REVIEW, ...withinRange('createdAt') }),
      this.storyModel.countDocuments({ status: StoryStatus.REJECTED, ...withinRange('createdAt') }),
      this.storyModel.countDocuments({ status: StoryStatus.DRAFT, ...withinRange('createdAt') }),
      this.storyModel.aggregate([
        {
          $group: {
            _id: null,
            totalViews: { $sum: '$stats.viewCount' },
            totalFollows: { $sum: '$stats.followCount' },
            totalRatingCount: { $sum: '$stats.ratingCount' },
            totalWordCount: { $sum: '$stats.wordCount' },
          },
        },
      ]),
      this.chapterModel.countDocuments(withinRange('createdAt')),
      this.chapterModel.countDocuments({ status: ChapterStatus.PUBLISHED, ...withinRange('createdAt') }),
      this.chapterModel.countDocuments({ status: ChapterStatus.PENDING_REVIEW, ...withinRange('createdAt') }),
      this.chapterModel.countDocuments({ status: ChapterStatus.REJECTED, ...withinRange('createdAt') }),
      this.chapterModel.countDocuments({ status: ChapterStatus.DRAFT, ...withinRange('createdAt') }),
    ]);

    const totalFollows = storyStatsAgg[0]?.totalFollows || 0;

    const [
      totalComments,
      visibleComments,
      hiddenComments,
      deletedComments,
      totalRatings,
      ratingStarsAgg,
    ] = await Promise.all([
      this.commentModel.countDocuments(withinRange('createdAt')),
      this.commentModel.countDocuments({ status: CommentStatus.VISIBLE, ...withinRange('createdAt') }),
      this.commentModel.countDocuments({ status: CommentStatus.HIDDEN, ...withinRange('createdAt') }),
      this.commentModel.countDocuments({ status: CommentStatus.DELETED, ...withinRange('createdAt') }),
      this.ratingModel.countDocuments(withinRange('createdAt')),
      this.ratingModel.aggregate([
        {
          $match: { ...withinRange('createdAt') },
        },
        { $group: {
            _id: '$rating',
            count: { $sum: 1 },
          },
        },
      ]),
    ]);

    const { ratingDistribution, averageRatingScore } = summarizeRatingDistribution(ratingStarsAgg);

    const revenueByDayAgg = await this.transactionModel.aggregate([
      {
        $match: {
          status: TransactionStatus.SUCCESS,
            ...withinRange('createdAt'),
        },
      },
      {
        $group: {
          _id: {
            $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: '+07:00' },
          },
          revenue: { $sum: '$amount' },
          coins: { $sum: '$totalCoin' },
          txCount: { $sum: 1 },
        },
      },
    ]);

    const userGrowthByDayAgg = await this.userModel.aggregate([
      {
        $match: {
          ...withinRange('createdAt'),
        },
      },
      {
        $group: {
          _id: {
            $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: '+07:00' },
          },
          count: { $sum: 1 },
        },
      },
    ]);

    const viewsByDayAgg = await this.storyDailyViewModel.aggregate([
      {
        $match: {
          ...(allTime ? {} : { date: { $in: dateRangeKeys(range) } }),
        },
      },
      {
        $group: {
          _id: '$date',
          views: { $sum: '$views' },
        },
      },
    ]);

    const revenueByDayMap = new Map<string, { revenue: number; coins: number; txCount: number }>();
    revenueByDayAgg.forEach((r) => {
      revenueByDayMap.set(r._id, { revenue: r.revenue, coins: r.coins, txCount: r.txCount });
    });

    const userByDayMap = new Map<string, number>();
    userGrowthByDayAgg.forEach((u) => {
      userByDayMap.set(u._id, u.count);
    });

    const viewsByDayMap = new Map<string, number>();
    viewsByDayAgg.forEach((v) => {
      viewsByDayMap.set(v._id, v.views);
    });

    if (allTime) { revenueGrowth = 0; userGrowthToday = 0; }
    const firstActivity = allTime ? await Promise.all([
      this.storyModel, this.chapterModel, this.commentModel, this.ratingModel, this.authorRequestModel,
    ].map((model) => model.aggregate([
      { $group: { _id: null, first: { $min: '$createdAt' } } },
    ]))) : [];
    const chartTimeline = buildOverviewTimeline({ allTime, range, firstActivity, revenueByDayMap, userByDayMap, viewsByDayMap });

    const genreDistributionAgg = await this.storyModel.aggregate([
      { $match: withinRange('createdAt') },
      { $unwind: '$genreIds' },
      {
        $group: {
          _id: '$genreIds',
          count: { $sum: 1 },
        },
      },
      { $sort: { count: -1 } },
    ]);

    const genreIds = genreDistributionAgg.map((g) => g._id);
    const genresList = await this.genreModel.find({ _id: { $in: genreIds } }).lean();
    const genreNameMap = new Map<string, string>();
    genresList.forEach((g) => genreNameMap.set(g._id.toString(), g.name));

    const totalGenreStoriesCount = genreDistributionAgg.reduce((acc, curr) => acc + curr.count, 0) || 1;
    const categoryDistribution = genreDistributionAgg.map((item) => {
      const idStr = item._id.toString();
      const name = genreNameMap.get(idStr) || 'Khác';
      return {
        id: idStr,
        name,
        count: item.count,
        percentage: Math.round((item.count / totalGenreStoriesCount) * 100),
      };
    });

    const topViews = await this.storyDailyViewModel.aggregate([
      { $match: allTime ? {} : { date: { $gte: range.startDate, $lte: range.endDate } } },
      { $group: { _id: '$storyId', views: { $sum: '$views' } } },
      { $sort: { views: -1, _id: 1 } },
    ]);
    const topViewsMap = new Map(topViews.map((v) => [v._id.toString(), v.views]));
    const topStoriesRaw = await this.storyModel
      .find({ status: StoryStatus.PUBLISHED, _id: { $in: topViews.map((v) => v._id) } })
      .populate('authorId', 'displayName avatarUrl')
      .lean();

    const topStories = topStoriesRaw.sort((a, b) => Number(topViewsMap.get(b._id.toString()) || 0) - Number(topViewsMap.get(a._id.toString()) || 0)).slice(0, 6).map((s: any) => ({
      _id: s._id.toString(),
      title: s.title,
      slug: s.slug,
      coverImage: s.coverImage || null,
      authorName: s.authorId?.displayName || 'Tác giả',
      authorAvatar: s.authorId?.avatarUrl || null,
      views: topViewsMap.get(s._id.toString()) || 0,
      likes: s.stats?.followCount || 0,
      chapterCount: s.stats?.chapterCount || 0,
      ratingAverage: s.stats?.ratingAverage || 5,
      ratingCount: s.stats?.ratingCount || 0,
    }));

    const recentTransactionsRaw = await this.transactionModel
      .find(withinRange('createdAt'))
      .populate('userId', 'displayName email avatarUrl')
      .populate('packageId', 'name')
      .sort({ createdAt: -1 })
      .limit(6)
      .lean();

    const recentTransactions = recentTransactionsRaw.map((tx: any) => ({
      _id: tx._id.toString(),
      orderCode: tx.orderCode,
      amount: tx.amount,
      coinAmount: tx.coinAmount,
      bonusCoin: tx.bonusCoin,
      totalCoin: tx.totalCoin,
      status: tx.status,
      bankCode: tx.bankCode || 'VNPAY',
      cardType: tx.cardType,
      createdAt: tx.createdAt,
      packageName: tx.packageId?.name || `${tx.coinAmount.toLocaleString('vi-VN')} Xu`,
      user: {
        _id: tx.userId?._id?.toString() || '',
        displayName: tx.userId?.displayName || 'Khách',
        email: tx.userId?.email || '',
        avatarUrl: tx.userId?.avatarUrl || null,
      },
    }));

    const [urgentPendingStories, urgentPendingChapters, urgentAuthorRequests] = await Promise.all([
      this.storyModel
        .find({ status: StoryStatus.PENDING_REVIEW, ...withinRange('createdAt') })
        .populate('authorId', 'displayName')
        .sort({ createdAt: 1 })
        .limit(5)
        .lean(),
      this.chapterModel
        .find({ status: ChapterStatus.PENDING_REVIEW, ...withinRange('createdAt') })
        .populate('storyId', 'title')
        .sort({ createdAt: 1 })
        .limit(5)
        .lean(),
      this.authorRequestModel
        .find({ status: AuthorRequestStatus.PENDING, ...withinRange('createdAt') })
        .populate('userId', 'displayName email avatarUrl')
        .sort({ createdAt: 1 })
        .limit(5)
        .lean(),
    ]);

    return {
      range: { mode: allTime ? 'all' : 'range', startDate: allTime ? null : range.startDate, endDate: allTime ? null : range.endDate, dayCount: allTime ? null : range.dayCount, timeZone: 'Asia/Ho_Chi_Minh' },
      metadata: { cohort: 'createdAt', status: 'current', snapshotFields: ['kpi.stories.totalFollows', 'topStories.likes', 'topStories.chapterCount', 'topStories.ratingAverage', 'topStories.ratingCount'], legacyPeriodFields: allTime ? 'allTime; previous period and growth are not applicable (0)' : 'selectedRange; lastMonth and newYesterday compare previous equal-length range' },
      kpi: {
        revenue: {
          total: totalRevenue,
          today: todayRevenue,
          thisMonth: thisMonthRevenue,
          lastMonth: lastMonthRevenue,
          growthRate: revenueGrowth,
          totalTransactions,
          todayTransactions,
          coins: {
            base: coinStatsResult[0]?.baseCoin || 0,
            bonus: coinStatsResult[0]?.bonusCoin || 0,
            total: coinStatsResult[0]?.totalCoin || 0,
          },
        },
        users: {
          total: totalUsers,
          active: activeUsers,
          banned: bannedUsers,
          roles: {
            user: usersCount,
            author: authorsCount,
            manager: managersCount,
            admin: adminsCount,
          },
          newToday: newUsersToday,
          newYesterday: newUsersYesterday,
          growthToday: userGrowthToday,
          new7Days: newUsers7Days,
        },
        stories: {
          total: totalStories,
          published: publishedStories,
          pending: pendingStories,
          rejected: rejectedStories,
          draft: draftStories,
          totalViews: chartTimeline.reduce((sum, day) => sum + day.views, 0),
          totalFollows,
        },
        chapters: {
          total: totalChapters,
          published: publishedChapters,
          pending: pendingChapters,
          rejected: rejectedChapters,
          draft: draftChapters,
        },
        pendingSummary: {
          stories: pendingStories,
          chapters: pendingChapters,
          authorRequests: pendingAuthorRequests,
          totalPending: pendingStories + pendingChapters + pendingAuthorRequests,
        },
        engagement: {
          totalComments,
          visibleComments,
          hiddenComments,
          deletedComments,
          totalRatings,
          averageRating: averageRatingScore,
          ratingDistribution,
        },
        transactionsBreakdown: txStatusMap,
      },
      charts: {
        timeline: chartTimeline,
        categories: categoryDistribution,
        ratings: ratingDistribution,
      },
      topStories,
      recentTransactions,
      urgentQueue: {
        stories: urgentPendingStories.map((s: any) => ({
          _id: s._id.toString(),
          title: s.title,
          slug: s.slug,
          coverImage: s.coverImage || null,
          authorName: s.authorId?.displayName || 'Tác giả',
          createdAt: s.createdAt,
        })),
        chapters: urgentPendingChapters.map((c: any) => ({
          _id: c._id.toString(),
          title: c.title,
          chapterNumber: c.chapterNumber,
          storyTitle: c.storyId?.title || 'Truyện',
          createdAt: c.createdAt,
        })),
        authorRequests: urgentAuthorRequests.map((r: any) => ({
          _id: r._id.toString(),
          penName: r.penName,
          userName: r.userId?.displayName || 'Người dùng',
          userEmail: r.userId?.email || '',
          userAvatar: r.userId?.avatarUrl || null,
          experience: r.experience,
          createdAt: r.createdAt,
        })),
      },
    };
  }
}
