export * from '../../../node_modules/@tanstack/react-query/build/modern/index.js';

export const useQuery = ({ queryKey: [domain, action, filters] }) => {
  const scenario = window.uiScenario;
  if (domain === 'admin' && action === 'author-search') {
    window.uiEvents.push({ type: action, filters });
    return {
      ...publicState(scenario, scenario.authorPages?.[filters.page - 1]),
      isError: Boolean(scenario.authorError),
      refetch: () => window.uiEvents.push({ type: 'retry-authors' }),
    };
  }
  if (domain === 'admin' && action === 'content-statistics' && scenario.authorPages) {
    window.uiEvents.push({ type: action, filters });
    return publicState(scenario, scenario.selectedStatistics?.[filters.authorId] ?? scenario.contentStatistics);
  }
  if (domain === 'payment-return') return { data: scenario.transaction ? { data: scenario.transaction } : undefined, isPending: Boolean(scenario.pending), isError: Boolean(scenario.queryError), error: scenario.queryError, isRefetching: Boolean(scenario.refreshing), refetch: async () => { window.uiEvents.push({ type: 'payment-refetch' }); return { data: { data: scenario.transaction } }; } };
  return readingQuery(domain, action, scenario)
    ?? communityQuery(domain, action, scenario)
    ?? studioQuery(domain, action, scenario)
    ?? paymentQuery(domain, action, scenario);
};

function publicState(scenario, data) {
  return { data, isLoading: Boolean(scenario.screenLoading), isPending: Boolean(scenario.screenLoading), isError: Boolean(scenario.screenError), isFetching: false, refetch: async () => ({ data }) };
}

function readingQuery(domain, action, scenario) {
  if (domain === 'stories' && action === 'by-slug') return publicState(scenario, scenario.storyDetail ? { data: scenario.storyDetail } : undefined);
  if (domain === 'stories' && action === 'recommendations') return publicState(scenario, undefined);
  if (domain === 'chapters' && action === 'reading') return publicState(scenario, scenario.reading ? { data: scenario.reading } : undefined);
  if (domain === 'chapters' && action === 'by-slug') return publicState(scenario, { data: { items: [], total: 0 } });
  if (domain === 'admin' && action === 'content-statistics') return publicState(scenario, scenario.contentStatistics);
}

function communityQuery(domain, action, scenario) {
  const page = { items: [], pagination: { page: 1, limit: 10, totalItems: 0, totalPages: 1 } };
  if (domain === 'wallet') return publicState(scenario, scenario.wallet);
  if (domain === 'payments') return publicState(scenario, scenario.payments || page);
  if (domain === 'follows') return publicState(scenario, page);
  if (domain === 'support-tickets') return publicState(scenario, scenario.tickets || page);
  if (domain === 'support-ticket-link') return publicState(scenario, scenario.ticket);
  if (domain.startsWith('report-picker')) return publicState(scenario, domain === 'report-picker-stories' ? scenario.reportStories || [] : []);
  if (domain === 'ratings') return publicState(scenario, scenario.myRating ? { data: scenario.myRating } : undefined);
  if (domain === 'chapters' && action === 'purchase-history') return publicState(scenario, scenario.purchases || { items: [], total: 0, totalPages: 1 });
}

function studioQuery(domain, action, scenario) {
  const state = data => ({ data, isLoading: Boolean(scenario.authorLoading), isPending: Boolean(scenario.authorLoading), isError: Boolean(scenario.authorError), isFetching: false, refetch: async () => ({ data }) });
  if (domain === 'notifications' || domain === 'author-request' || domain === 'author') {
    return authorQuery(domain, action, scenario, state);
  }
  return contentQuery(domain, action, scenario, state);
}

function authorQuery(domain, action, scenario, state) {
  if (domain === 'notifications') return { ...state(action === 'unread-count' ? (scenario.unreadCount ?? 0) : scenario.notifications), isPlaceholderData: Boolean(scenario.placeholder) };
  if (domain === 'author-request') return state(scenario.authorStatus);
  if (domain === 'author' && action === 'revenue-history') return state(scenario.revenue);
}

function contentQuery(domain, action, scenario, state) {
  if (domain === 'stories' && action === 'my') return state(scenario.myStories);
  if (domain === 'stories' && action === 'revisions') return state(scenario.revisions);
  if (domain === 'chapters') {
    if (action === 'detail') return state(scenario.chapter);
    if (action === 'allHistory') return state(scenario.chapterHistory);
    return state(scenario.chapters);
  }
  if (domain === 'categories') return state([]);
  if (domain === 'tags') return state({ items: [] });
  if (domain === 'stories') return { data: scenario.rankings, isPending: false, isError: false };
}

function paymentQuery(domain, action, scenario) {
  if (domain === 'coin-packages' && action === 'user-list') return { data: scenario.packages, isPending: Boolean(scenario.packagesPending), isError: Boolean(scenario.packagesError) };
  return { data: scenario.policy, isPending: Boolean(scenario.policyPending), isError: Boolean(scenario.policyError), refetch: () => window.uiEvents.push({ type: 'refetch' }) };
}

export const useQueryClient = () => ({ invalidateQueries: async () => {}, getQueryData: () => undefined, setQueryData: () => {}, removeQueries: () => {} });
export const useMutation = () => ({ isPending: Boolean(window.uiScenario.mutationPending), mutate: (variables, options) => { window.uiEvents.push({ type: 'mutation', variables }); options?.onSuccess?.({}); }, mutateAsync: async variables => { window.uiEvents.push({ type: 'mutation', variables }); if (window.uiScenario.mutationFailure) throw new Error('QA mutation failed'); return {}; } });
