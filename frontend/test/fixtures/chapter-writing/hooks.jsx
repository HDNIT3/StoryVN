import React from 'react';
export const useSearchParams = () => new URLSearchParams(window.scenario.query ?? 'story=story-qa');
export const useRouter = () => ({ push: href => window.events.push({ type: 'navigate', href }) });
export const useMyStories = () => ({ data: { items: [{ _id: 'story-qa', slug: 'story-qa', title: 'Truyện QA', status: window.scenario.storyStatus ?? 'PUBLISHED' }] } });
export const useStoryChapters = () => ({ data: { items: window.scenario.chapters || [], total: (window.scenario.chapters || []).length } });
export const useChapterDetail = () => ({ data: window.scenario.chapter });
export const useCreateChapter = () => useTestMutation('create');
export const useUpdateChapter = () => useTestMutation('update');
export const useBulkSubmitChapters = () => useTestMutation('bulk-submit');
export const useBulkWithdrawChapters = () => useTestMutation('bulk-withdraw');
export const useReorderChapters = () => useTestMutation('reorder');
export const useDeleteChapter = () => useTestMutation('delete');
function useTestMutation(type) {
  const [isPending, setPending] = React.useState(false);
  return { isPending, mutateAsync: async payload => {
    window.events.push({ type, payload }); setPending(true);
    try { await new Promise(r=>setTimeout(r, window.scenario.delay ?? 20)); if(window.scenario.fail) throw new Error('QA save failure'); return { data: { _id:'chapter-qa' } }; }
    finally { setPending(false); }
  }};
}
export const toast = { success: text => window.events.push({type:'toast',text}), error: text => window.events.push({type:'toast',text}) };
