const queryState = data => ({ data, isPending: Boolean(window.uiScenario.withdrawalLoading), isFetching: Boolean(window.uiScenario.withdrawalFetching), isError: Boolean(window.uiScenario.withdrawalError), refetch: async () => { window.uiEvents.push({ type: 'withdrawal-refetch' }); return { data }; } });
export const useWithdrawals = (_admin, filters) => {
  const items = (window.uiScenario.withdrawals || []).filter(item => !filters.status || item.status === filters.status);
  return queryState({ items, pagination: { page: filters.page || 1, limit: filters.limit || 10, totalItems: items.length, totalPages: Math.max(1, Math.ceil(items.length / (filters.limit || 10))), hasNextPage: false, hasPrevPage: false } });
};
export const useWithdrawal = () => queryState(window.uiScenario.request);
export const useWithdrawalAction = () => ({ isPending: Boolean(window.uiScenario.actionPending), mutateAsync: async variables => { window.uiEvents.push({ type: 'withdrawal-action', variables }); return window.uiScenario.request; } });
export const useEarnings = () => queryState(window.uiScenario.earnings);
export const useMovements = () => queryState({ items: window.uiScenario.movements || [], pagination: { page: 1, limit: 10, totalItems: window.uiScenario.movements?.length || 0, totalPages: 1 } });
