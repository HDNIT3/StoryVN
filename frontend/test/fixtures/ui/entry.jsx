import { AuthorNotificationsPanel } from "../../../features/author/components/dashboard/AuthorNotificationsPanel";
import { StoryCover } from '../../../components/ui/StoryCover';
import { AuthorRevenueView } from "../../../features/author/components/dashboard/AuthorRevenueView";
import { AuthorRegisterView } from "../../../features/author/components/register/AuthorRegisterView";
import { AuthorStoriesView } from "../../../features/author/components/stories/AuthorStoriesView";
import { AuthorChaptersListView } from "../../../features/author/components/chapters/AuthorChaptersListView";
import { AdminContentStatisticsView } from '../../../features/admin/components/dashboard/AdminContentStatisticsView';
import { ChapterReaderView } from '../../../features/chapters/components/reader/ChapterReaderView';
import { StoryDetailView } from '../../../features/stories/components/detail/StoryDetailView';
import { ForumEditor } from '../../../features/forum/components/ForumEditor';
import { SupportCenterView } from '../../../features/support/components/SupportCenterView';
import { WalletView } from '../../../features/wallet/components/WalletView';
import { FollowsView } from '../../../features/follows/components/FollowsView';
import { UserRatingBox } from '../../../features/ratings/components/UserRatingBox';
import { CommentItemCard } from '../../../features/comments/components/CommentItemCard';
import { ChapterPurchaseHistoryView } from '../../../features/chapters/components/purchase-history/ChapterPurchaseHistoryView';
import { AuthorNewChapterView } from '../../../features/author/components/chapters/AuthorNewChapterView';
import { AuthorEditChapterView } from '../../../features/author/components/chapters/AuthorEditChapterView';
import { AuthorChapterHistoryView } from '../../../features/author/components/chapters/AuthorChapterHistoryView';
import { AuthorStoryHistoryView } from '../../../features/author/components/stories/AuthorStoryHistoryView';
import { StoryStepForm } from '../../../features/author/components/stories/StoryStepForm';
import { HeaderSearch } from '../../../components/layout/header/HeaderSearch';
import { WithdrawalList } from '../../../features/withdrawals/WithdrawalList';
import { WithdrawalDetail } from '../../../features/withdrawals/WithdrawalDetail';
import { AdminWithdrawalsView } from '../../../features/admin/components/withdrawals/AdminWithdrawalsView';
import { HomeOffers } from '../../../features/home/components/HomeOffers';
import PaymentReturnPage from '../../../app/(cong-khai)/payments/vnpay-return/page';
import { ChapterTable } from '../../../features/admin/components/chapters/ChapterTable';
import { sanitizeForumHtml, safeForumUrl, plainToHtml } from '../../../features/forum/components/ForumContent';
window.forumContentApi = { sanitizeForumHtml, safeForumUrl, plainToHtml };
import { ReaderUnlockModal } from '../../../features/chapters/components/reader/ReaderUnlockModal';
import { ReaderSideToolbar } from '../../../features/chapters/components/reader/ReaderSideToolbar';
import { ReaderContent } from '../../../features/chapters/components/reader/ReaderContent';
import { ImageUploader } from '../../../components/ui/ImageUploader';
import { CoinPackageFormModal } from '../../../features/admin/components/coin-packages/CoinPackageFormModal';
import { StoryCardItem } from '../../../features/author/components/stories/StoryCardItem';
import { CommentDetailModal } from '../../../features/admin/components/comments/CommentDetailModal';
import { CommentTable } from '../../../features/admin/components/comments/CommentTable';
import { ChapterDetailModal } from '../../../features/admin/components/chapters/ChapterDetailModal';
import { StoryDetailModal } from '../../../features/admin/components/stories/StoryDetailModal';
import { ConfirmActionModal } from '../../../features/admin/components/users/ConfirmActionModal';
import { AuthorChapterPreviewModal } from '../../../features/author/components/chapters/AuthorChapterPreviewModal';
import { RevisionDetailViewer } from '../../../features/author/components/chapters/RevisionDetailViewer';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { ChapterStats } from '../../../features/admin/components/chapters/ChapterStats';
import { StoryStats } from '../../../features/admin/components/stories/StoryStats';
import { CategoryFormModal } from '../../../features/admin/components/categories/CategoryFormModal';
import { TagFormModal } from '../../../features/admin/components/tags/TagFormModal';
import { AdminSidebar } from '../../../features/admin/components/layout/AdminSidebar';
import { CategoryFilterBar } from '../../../features/admin/components/categories/CategoryFilterBar';
import { TagFilterBar } from '../../../features/admin/components/tags/TagFilterBar';
import { CategoryPagination } from '../../../features/admin/components/categories/CategoryPagination';
import { TagPagination } from '../../../features/admin/components/tags/TagPagination';
import { CommentFilterBar } from '../../../features/admin/components/comments/CommentFilterBar';
import { RatingFilterBar } from '../../../features/admin/components/ratings/RatingFilterBar';
import { FollowsEmptyState } from '../../../features/follows/components/FollowsEmptyState';
import { ProfileRolePanels } from '../../../features/user/components/ProfileRolePanels';
import { CategoryTable } from '../../../features/admin/components/categories/CategoryTable';
import { TagTable } from '../../../features/admin/components/tags/TagTable';

const root = createRoot(document.getElementById('root'));
let instance = 0;
window.uiEvents = [];
window.showUi = async (scenario, preserve = false) => {

  window.uiScenario = scenario;
  if (!preserve) instance++;
  const callbacks = {
    onClose: () => window.uiEvents.push({ type: 'close' }),
    onSubmit: async data => {
      window.uiEvents.push({ type: 'submit', data });
      if (scenario.failure) throw scenario.failure;
    },
  };
  const moderation = Object.fromEntries(['Approve', 'Reject', 'Unpublish', 'Hide', 'Unhide', 'ResetPending', 'ViewDetail', 'DeletePermanent'].map(action => ['on' + action, entity => window.uiEvents.push({ type: action, id: entity?._id ?? entity })]));
  moderation.onUpdateStatus = (id, status) => window.uiEvents.push({ type: 'status', id, status });
  const element = renderScenario(scenario, callbacks, moderation);
  flushSync(() => root.render(element));
  await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
  return document.getElementById('root').innerHTML;
};
window.uiLoaded = true;

function renderScenario(scenario, callbacks, moderation) {
  switch (scenario.mode) {
    case 'story-cover': return <div style={{ position: 'relative', width: 120, height: 180 }}><StoryCover title={scenario.title || 'wwww'} src={scenario.src} /></div>;
    case 'author-notifications': {
      return <AuthorNotificationsPanel key={instance} />;
    }
    case 'author-revenue': {
      return <AuthorRevenueView key={instance} />;
    }
    case 'author-register': {
      return <AuthorRegisterView key={instance} />;
    }
    case 'author-stories': {
      return <AuthorStoriesView key={instance} />;
    }
    case 'author-chapters': {
      return <AuthorChaptersListView key={instance} />;
    }
    case 'admin-content-statistics': {
      return <AdminContentStatisticsView key={instance} showQueue={false} />;
    }
    case 'chapter-reader': {
      return <ChapterReaderView key={instance} slug="qa-story" chapterNumber="2" />;
    }
    case 'story-detail-view': {
      return <StoryDetailView key={instance} slug="qa-story" />;
    }
    case 'forum-editor': {
      const editorRef = React.createRef();
      window.forumEditorRef = editorRef;
      return <ForumEditor key={instance} initialHtml={scenario.html || ''} disabled={Boolean(scenario.disabled)} editorRef={editorRef} />;
    }
    case 'support-center': {
      return <SupportCenterView key={instance} />;
    }
    case 'wallet-view': {
      return <WalletView key={instance} />;
    }
    case 'follows-view': {
      return <FollowsView key={instance} />;
    }
    case 'rating-box': {
      return <UserRatingBox key={instance} storyId="qa-story" authorId={scenario.authorId} />;
    }
    case 'comment-item': {
      return <CommentItemCard key={instance} comment={scenario.entity} storyId="qa-story" storyAuthorId={scenario.authorId} />;
    }
    case 'purchase-history': {
      return <ChapterPurchaseHistoryView key={instance} />;
    }
    case 'new-chapter': {
      return <AuthorNewChapterView key={instance} />;
    }
    case 'edit-chapter': {
      return <AuthorEditChapterView key={instance} chapterId="qa-chapter" />;
    }
    case 'chapter-history': {
      return <AuthorChapterHistoryView key={instance} />;
    }
    case 'story-history': {
      return <AuthorStoryHistoryView key={instance} />;
    }
    case 'story-form': {
      return <StoryStepForm key={instance} isEdit={scenario.edit} initialStory={scenario.entity} />;
    }
    case 'header-search': {
      return <HeaderSearch key={instance} {...scenario.props} onOpenChange={open => { if (window.uiScenario.mode === 'header-search') window.uiEvents.push({ type: 'search-open', open }); }} />;
    }
    case 'withdrawal-list': {
      return <WithdrawalList key={instance} admin={scenario.admin} />;
    }
    case 'withdrawal-detail': {
      return <WithdrawalDetail key={instance} id="qa-withdrawal" admin={scenario.admin} initialSection={scenario.section} onClose={callbacks.onClose} />;
    }
    case 'admin-withdrawals': {
      return <AdminWithdrawalsView key={instance} />;
    }
    case 'home-offers': {
      return <HomeOffers />;
    }
    case 'payment-return': {
      return <PaymentReturnPage />;
    }
    case 'chapter-table': {
      return <ChapterTable chapters={scenario.items || []} isLoading={scenario.loading} {...moderation} />;
    }
    case 'reader-unlock': {
      return <ReaderUnlockModal isOpen={true} chapterNumber={2} coinPrice={25} walletBalance={100} theme="light" {...scenario.props} onClose={callbacks.onClose} onConfirm={() => window.uiEvents.push({ type: 'unlock' })} />;
    }
    case 'reader-toolbar': {
      return <ReaderSideToolbar key={instance} slug="qa" chapterNumber={2} chapterId="qa-chapter" theme="light" ttsRef={{ current: null }} settingsRef={{ current: null }} ttsContent={<span>TTS QA</span>} settingsContent={<span>Settings QA</span>} {...scenario.props} onOpenChapterModal={() => window.uiEvents.push({ type: 'chapters' })} onToggleTts={() => window.uiEvents.push({ type: 'tts' })} onToggleComments={() => window.uiEvents.push({ type: 'comments' })} onToggleSettings={() => window.uiEvents.push({ type: 'settings' })} />;
    }
    case 'reader-content': {
      return <ReaderContent key={instance} slug="qa" chapterNumber={2} storyTitle="QA Story" chapterTitle="QA Chapter" theme="light" fontSize={18} lineHeight={1.8} {...scenario.props} onRequestUnlock={() => window.uiEvents.push({ type: 'unlock' })} onSelectBlock={index => window.uiEvents.push({ type: 'block', index })} />;
    }
    case 'image-uploader': {
      return <ImageUploader key={instance} {...scenario.props} onChange={value => window.uiEvents.push({ type: 'image', value })} />;
    }
    case 'coin-package-form': {
      return <CoinPackageFormModal key={instance} pkg={scenario.entity || null} open={scenario.open !== false} isLoading={scenario.loading} onClose={callbacks.onClose} onSubmit={callbacks.onSubmit} />;
    }
    case 'story-card': {
      return <StoryCardItem story={scenario.entity} onEdit={moderation.onViewDetail} onViewStats={moderation.onApprove} onSubmitReview={moderation.onReject} isSubmittingReview={scenario.loading} />;
    }
    case 'comment-detail': {
      return <CommentDetailModal comment={scenario.entity} isOpen={scenario.open !== false} onClose={callbacks.onClose} {...moderation} isUpdating={scenario.updating} />;
    }
    case 'comment-table': {
      return <CommentTable comments={scenario.items || []} {...moderation} isLoading={scenario.loading} isUpdating={scenario.updating} />;
    }
    case 'admin-chapter-detail': {
      return <ChapterDetailModal chapter={scenario.entity} isOpen={scenario.open !== false} onClose={callbacks.onClose} {...moderation} />;
    }
    case 'admin-story-detail': {
      return <StoryDetailModal story={scenario.entity} isOpen={scenario.open !== false} onClose={callbacks.onClose} {...moderation} />;
    }
    case 'confirm-action': {
      return <ConfirmActionModal modal={scenario.modal} onClose={callbacks.onClose} onConfirm={() => window.uiEvents.push({ type: 'confirm' })} />;
    }
    case 'chapter-preview': {
      return <AuthorChapterPreviewModal previewChapter={scenario.chapter} previewDetail={scenario.detail} isLoading={scenario.loading} isError={scenario.error} onClose={callbacks.onClose} />;
    }
    case 'revision-detail': {
      return <RevisionDetailViewer selectedRevision={scenario.revision} isMutating={scenario.mutating} hasActiveRevision={scenario.active} onRestore={revision => window.uiEvents.push({ type: 'restore', id: revision._id })} onWithdraw={revision => window.uiEvents.push({ type: 'withdraw', id: revision._id })} />;
    }
    default:
      return renderListControl(scenario, callbacks);
  }
}

function renderListControl(scenario, callbacks) {
  switch (scenario.mode) {
    case 'category-table':
    case 'tag-table': {
      const Table = scenario.mode === 'category-table' ? CategoryTable : TagTable;
      const items = scenario.items || [];
      const record = (type, item) => window.uiEvents.push({ type, item, sameReference: items.includes(item) });
      return <Table items={items} isLoading={scenario.loading} page={scenario.page} limit={scenario.limit} onEdit={item => record('edit', item)} onDelete={item => record('delete', item)} />;
    }
    case 'profile-role': {
      return <ProfileRolePanels key={instance} user={{ role: scenario.role }} authorProfile={scenario.profile} authorRequest={scenario.request} />;
    }
    case 'follows-empty': {
      return <FollowsEmptyState activeTab={scenario.tab} isFiltering={scenario.filtering} onlyUnread={scenario.unread} onResetFilters={() => window.uiEvents.push({ type: 'reset' })} onShowAllUpdates={scenario.showAll ? () => window.uiEvents.push({ type: 'show-all' }) : undefined} />;
    }
    case 'category-filter':
    case 'tag-filter': {
      const Filter = scenario.mode === 'category-filter' ? CategoryFilterBar : TagFilterBar;
      return <Filter search={scenario.search || ''} onSearchChange={value => window.uiEvents.push({ type: 'search', value })} statusFilter={scenario.status || 'ALL'} onStatusFilterChange={value => window.uiEvents.push({ type: 'status', value })} isLoading={Boolean(scenario.loading)} totalItems={scenario.total || 0} onRefresh={() => window.uiEvents.push({ type: 'refresh' })} />;
    }
    case 'comment-filter':
    case 'rating-filter': {
      const Filter = scenario.mode === 'comment-filter' ? CommentFilterBar : RatingFilterBar;
      return <Filter currentTab={scenario.tab || 'ALL'} onTabChange={value => window.uiEvents.push({ type: 'tab', value })} counts={scenario.counts} search={scenario.search || ''} onSearchChange={value => window.uiEvents.push({ type: 'search', value })} sort={scenario.sort || 'NEWEST'} onSortChange={value => window.uiEvents.push({ type: 'sort', value })} onRefresh={() => window.uiEvents.push({ type: 'refresh' })} isRefreshing={Boolean(scenario.loading)} selectedStar={scenario.star} onStarChange={value => window.uiEvents.push({ type: 'star', value })} />;
    }
    default:
      return renderNavigationOrForm(scenario, callbacks);
  }
}

function renderNavigationOrForm(scenario, callbacks) {
  switch (scenario.mode) {
    case 'category-pagination':
    case 'tag-pagination': {
      const Pagination = scenario.mode === 'category-pagination' ? CategoryPagination : TagPagination;
      return <Pagination page={scenario.page} totalPages={scenario.totalPages} onPageChange={value => window.uiEvents.push({ type: 'page', value })} />;
    }
    case 'sidebar': {
      return <AdminSidebar collapsed={Boolean(scenario.collapsed)} mobileOpen={Boolean(scenario.mobileOpen)} onToggle={() => window.uiEvents.push({ type: 'toggle' })} onMobileClose={() => window.uiEvents.push({ type: 'mobile-close' })} />;
    }
    case 'chapter-stats':
    case 'story-stats': {
      const Stats = scenario.mode === 'chapter-stats' ? ChapterStats : StoryStats;
      return <Stats key={instance} currentFilter={scenario.filter || 'ALL'} counts={scenario.counts} onFilterChange={tab => window.uiEvents.push({ type: 'filter', tab })} />;
    }
    default: {
      const props = { ...callbacks, open: scenario.open !== false, isLoading: Boolean(scenario.loading) };
      return scenario.mode === 'category-form'
      ? <CategoryFormModal key={instance} {...props} category={scenario.entity || null} />
      : <TagFormModal key={instance} {...props} tag={scenario.entity || null} />;
    }
  }
}
