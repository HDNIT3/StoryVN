export const useAuth = () => ({
  user: window.uiScenario.user || (window.uiScenario.role ? { role: window.uiScenario.role } : null),
  isAuthenticated: window.uiScenario.authenticated ?? Boolean(window.uiScenario.role),
  isLoading: Boolean(window.uiScenario.authLoading),
  logout: async () => { window.uiEvents.push({ type: 'logout' }); },
});
export const useRouter = () => ({ replace: href => window.uiEvents.push({ type: 'replace', href }), push: href => window.uiEvents.push({ type: 'navigate', href }) });
export const usePathname = () => window.uiScenario.pathname || '/quan-ly';
export const useAdminPendingCounts = () => ({ data: window.uiScenario.pendingCounts });
export const useAdminStoryCounts = () => ({ data: window.uiScenario.storyCounts });
export const useAdminChapterCounts = () => ({ data: window.uiScenario.chapterCounts });
export const useAdminSupportStats = () => ({ data: window.uiScenario.supportStats });

export const useConfirmDialog = () => async () => window.uiScenario.confirmed !== false;
export const useAdminChapterDetail = () => ({ data: window.uiScenario.fullChapter, isLoading: Boolean(window.uiScenario.loading) });


export const useSearchParams = () => new URLSearchParams(window.uiScenario.searchParams || '');
export * from '../../../lib/auth-tokens';
export const useParams = () => window.uiScenario.params || {};
export const redirect = href => { window.uiEvents.push({ type: 'redirect', href }); };
export const notFound = () => { throw new Error('QA not found'); };

export const useSearchSuggestions = () => ({ items: window.uiScenario.suggestions || [], loading: Boolean(window.uiScenario.searchLoading), error: Boolean(window.uiScenario.searchError), searchedQuery: window.uiScenario.searchedQuery || '', search: async query => { window.uiEvents.push({ type: 'search', query }); }, reset: () => window.uiEvents.push({ type: 'search-reset' }) });
