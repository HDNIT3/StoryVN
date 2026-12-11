import { decodeJwtPayloadClient, getStoredAccessToken } from '../../../lib/auth-tokens';
const user = { _id: 'profile-qa', email: 'profile@example.invalid', displayName: 'Profile QA', role: 'USER', status: 'ACTIVE' };
export const userService = { getProfile: async () => {
  window.sessionEvents.push({ type: 'profile-request' });
  if (window.sessionScenario.revoked) throw { statusCode: 401, message: 'Phiên đã bị thu hồi' };
  if (window.sessionScenario.offline) throw { statusCode: 503, message: 'Tạm thời mất kết nối' };
  const token = decodeJwtPayloadClient(getStoredAccessToken() ?? '');
  const id = token?.sub ?? user._id;
  return { data: { user: { ...user, _id: id, role: token?.role ?? user.role, displayName: id === user._id ? user.displayName : 'Account B' } } };
} };
export const useUserAuthorStatus = () => ({ data: undefined });
export const useUpdateAvatar = () => ({ mutateAsync: async () => {} });
export const uploadService = {};
export const ProfileForumPostsSection = () => null;
const queryClient = { clear: () => window.sessionEvents.push({ type: 'clear-cache' }) };
export const useQueryClient = () => queryClient;
export const usePathname = () => window.location.pathname;
export const notFound = () => { throw new Error('Unexpected notFound in session test'); };
export const useRouter = () => ({ push: href => window.sessionEvents.push({ type: 'navigate', href }), replace: href => window.sessionEvents.push({ type: 'navigate', href }) });
export const authService = { logout: async payload => {
  window.sessionEvents.push({ type: 'logout-request', payload });
  if (window.sessionScenario.deferred) await new Promise(resolve => { window.finishLogout = resolve; });
  if (window.sessionScenario.fail) throw { statusCode: 503, message: 'Máy chủ tạm thời không kết nối' };
  return { success: true };
} };
export const toast = Object.fromEntries(['success', 'error', 'warning'].map(type => [type, text => window.sessionEvents.push({ type, text })]));
