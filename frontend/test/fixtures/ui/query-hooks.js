export * from '../../../node_modules/@tanstack/react-query/build/modern/index.js';
export const useQuery = options => {
  const scenario = window.uiScenario;
  if (options.queryKey[0] === 'payment-return') return { data: scenario.transaction ? { data: scenario.transaction } : undefined, isPending: Boolean(scenario.pending), isError: Boolean(scenario.queryError), error: scenario.queryError, isRefetching: Boolean(scenario.refreshing), refetch: async () => { window.uiEvents.push({ type: 'payment-refetch' }); return { data: { data: scenario.transaction } }; } };
  const state = data => ({ data, isLoading: Boolean(scenario.authorLoading), isPending: Boolean(scenario.authorLoading), isError: Boolean(scenario.authorError), isFetching: false, refetch: async () => ({ data }) });
  const page = { items: [], pagination: { page: 1, limit: 10, totalItems: 0, totalPages: 1 } };
  const publicState = data => ({ data, isLoading: Boolean(scenario.screenLoading), isPending: Boolean(scenario.screenLoading), isError: Boolean(scenario.screenError), isFetching: false, refetch: async () => ({ data }) });
  if (options.queryKey[0] === 'stories' && options.queryKey[1] === 'by-slug') return publicState(scenario.storyDetail ? { data: scenario.storyDetail } : undefined);
  if (options.queryKey[0] === 'stories' && options.queryKey[1] === 'recommendations') return publicState(undefined);
  if (options.queryKey[0] === 'chapters' && options.queryKey[1] === 'reading') return publicState(scenario.reading ? { data: scenario.reading } : undefined);
  if (options.queryKey[0] === 'chapters' && options.queryKey[1] === 'by-slug') return publicState({ data: { items: [], total: 0 } });
  if (options.queryKey[0] === 'admin' && options.queryKey[1] === 'content-statistics') return publicState(scenario.contentStatistics);
  if (options.queryKey[0] === 'wallet') return publicState(scenario.wallet);
  if (options.queryKey[0] === 'payments') return publicState(scenario.payments || page);
  if (options.queryKey[0] === 'follows') return publicState(page);
  if (options.queryKey[0] === 'support-tickets') return publicState(scenario.tickets || page);
  if (options.queryKey[0] === 'support-ticket-link') return publicState(scenario.ticket);
  if (options.queryKey[0].startsWith('report-picker')) return publicState([]);
  if (options.queryKey[0] === 'ratings') return publicState(scenario.myRating ? { data: scenario.myRating } : undefined);
  if (options.queryKey[0] === 'chapters' && options.queryKey[1] === 'purchase-history') return publicState(scenario.purchases || { items: [], total: 0, totalPages: 1 });
  if (options.queryKey[0] === 'notifications') return { ...state(options.queryKey[1] === 'unread-count' ? (scenario.unreadCount ?? 0) : scenario.notifications), isPlaceholderData: Boolean(scenario.placeholder) };
  if (options.queryKey[0] === 'author-request') return state(scenario.authorStatus);
  if (options.queryKey[0] === 'author' && options.queryKey[1] === 'revenue-history') return state(scenario.revenue);
  if (options.queryKey[0] === 'stories' && options.queryKey[1] === 'my') return state(scenario.myStories);
  if (options.queryKey[0] === 'stories' && options.queryKey[1] === 'revisions') return state(scenario.revisions);
  if (options.queryKey[0] === 'chapters') {
    if (options.queryKey[1] === 'detail') return state(scenario.chapter);
    if (options.queryKey[1] === 'allHistory') return state(scenario.chapterHistory);
    return state(scenario.chapters);
  }
  if (options.queryKey[0] === 'categories') return state([]);
  if (options.queryKey[0] === 'tags') return state({ items: [] });
  if (options.queryKey[0] === 'stories') return { data: scenario.rankings, isPending: false, isError: false };
  if (options.queryKey[0] === 'coin-packages' && options.queryKey[1] === 'user-list') return { data: scenario.packages, isPending: Boolean(scenario.packagesPending), isError: Boolean(scenario.packagesError) };
  return { data: scenario.policy, isPending: Boolean(scenario.policyPending), isError: Boolean(scenario.policyError), refetch: () => window.uiEvents.push({ type: 'refetch' }) };
};

export const useQueryClient = () => ({ invalidateQueries: async () => {}, getQueryData: () => undefined, setQueryData: () => {}, removeQueries: () => {} });
export const useMutation = () => ({ isPending: Boolean(window.uiScenario.mutationPending), mutate: (variables, options) => { window.uiEvents.push({ type: 'mutation', variables }); options?.onSuccess?.({}); }, mutateAsync: async variables => { window.uiEvents.push({ type: 'mutation', variables }); if (window.uiScenario.mutationFailure) throw new Error('QA mutation failed'); return {}; } });
