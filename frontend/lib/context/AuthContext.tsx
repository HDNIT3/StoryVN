"use client";

import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { UserProfile } from "@/features/user";
import { userService } from "@/features/user";
import { authService } from "@/features/auth";
import { ensureTokenRefreshed } from "@/lib/api";
import {
  TOKEN_KEY,
  REFRESH_KEY,
  getStoredAccessToken,
  getStoredRefreshToken,
  setAuthCookie,
  deleteAuthCookie,
  saveTokens,
  clearTokens,
  syncSessionCookies,
  isJwtExpired,
  decodeJwtPayloadClient,
} from "@/lib/auth-tokens";

export {
  TOKEN_KEY,
  REFRESH_KEY,
  getStoredAccessToken,
  getStoredRefreshToken,
  setAuthCookie,
  deleteAuthCookie,
  saveTokens,
  clearTokens,
};

interface AuthContextType {
  user: UserProfile | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (accessToken: string, refreshToken: string) => Promise<void>;
  logout: (options?: { localOnly?: boolean }) => Promise<void>;
  logoutAllDevices: (expectedUserId: string) => Promise<boolean>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | null>(null);

export function useAuth(): AuthContextType {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}

type AuthSessionSnapshot = { accessToken: string | null; refreshToken: string | null };

function readSession(): AuthSessionSnapshot {
  return { accessToken: getStoredAccessToken(), refreshToken: getStoredRefreshToken() };
}

function stillOwnsSession(snapshot: AuthSessionSnapshot): boolean {
  const current = readSession();
  const principal = (session: AuthSessionSnapshot) =>
    decodeJwtPayloadClient(session.accessToken ?? "")?.sub ??
    decodeJwtPayloadClient(session.refreshToken ?? "")?.sub;
  const previousPrincipal = principal(snapshot);
  const currentPrincipal = principal(current);
  if (previousPrincipal && currentPrincipal) return previousPrincipal === currentPrincipal;
  return snapshot.accessToken === current.accessToken && snapshot.refreshToken === current.refreshToken;
}

async function profileAccessToken(session: AuthSessionSnapshot, isCurrent: () => boolean, options?: { silentAuthFailure?: boolean }): Promise<string | null | undefined> {
      let token = session.accessToken;
      const refreshToken = session.refreshToken;

      if (!token && !refreshToken) {
        clearTokens();
        return null;
      }

      if ((!token || isJwtExpired(token, 10)) && refreshToken) {
        const refreshResult = await ensureTokenRefreshed(token);
        if (!isCurrent()) return undefined;
        if (refreshResult.status === "refreshed") {
          token = refreshResult.token;
        } else if (refreshResult.status === "unauthorized") {
          clearTokens();
          if (!options?.silentAuthFailure && typeof window !== "undefined") {
            window.dispatchEvent(new CustomEvent("auth:logout"));
          }
          return null;
        } else {
          // Lỗi mạng / 5xx tạm thời → giữ nguyên token, không đăng xuất oan người dùng
          return null;
        }
      }

      if (!token) {
        clearTokens();
        return null;
      }

      return token;
}

async function fetchCurrentProfile(isCurrent: () => boolean, options?: { silentAuthFailure?: boolean }): Promise<UserProfile | null | undefined> {
      try {
        const res = await userService.getProfile({
          // Handle auth failure only after checking this request still owns the session.
          skipAuthLogout: true,
        });
        if (!isCurrent()) return undefined;
        const profile = res.data?.user ?? null;
        const latestToken = getStoredAccessToken();
        if (profile && decodeJwtPayloadClient(latestToken ?? "")?.sub !== profile._id) {
          return undefined;
        }
        syncSessionCookies(latestToken, profile?.role ?? null);
        return profile;
      } catch (err: unknown) {
        if (!isCurrent()) return undefined;
        const statusCode =
          typeof err === "object" && err !== null && "statusCode" in err
            ? Number((err as { statusCode?: unknown }).statusCode)
            : undefined;
        // Chỉ xóa phiên khi thực sự bị từ chối xác thực (401/403), không xóa khi lỗi mạng/5xx
        if (statusCode === 401 || statusCode === 403) {
          clearTokens();
          if (!options?.silentAuthFailure) {
            window.dispatchEvent(new CustomEvent("auth:logout"));
          }
        }
        return null;
      }
}

// ─── Provider ────────────────────────────────────────────────────
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<UserProfile | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const initializedRef = useRef(false);
  const authGenerationRef = useRef(0);

  // Fetch current profile từ API (tự refresh thầm lặng nếu accessToken sắp/đã hết hạn nhưng còn refreshToken)
  const fetchProfile = useCallback(
    async (generation: number, options?: {
      silentAuthFailure?: boolean;
    }): Promise<UserProfile | null | undefined> => {
      const session = readSession();
      const isCurrent = () => authGenerationRef.current === generation && stillOwnsSession(session);
      if (!isCurrent()) return undefined;
      const token = await profileAccessToken(session, isCurrent, options);
      if (token === undefined) return undefined;
      if (token === null) return null;

      return fetchCurrentProfile(isCurrent, options);
    },
    []
  );

  // Initialize trên mount (silentAuthFailure: true để khách mở trang công khai không bị đá sang /dang-nhap nếu phiên cũ đã hết hạn)
  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;

    const generation = authGenerationRef.current;
    fetchProfile(generation, { silentAuthFailure: true })
      .then((profile) => {
        if (profile !== undefined && authGenerationRef.current === generation) setUser(profile);
      })
      .finally(() => {
        if (authGenerationRef.current === generation) setIsLoading(false);
      });
  }, [fetchProfile]);

  // Lắng nghe event auth:logout (khi 401 không refresh được)
  useEffect(() => {
    const handler = () => {
      authGenerationRef.current += 1;
      clearTokens();
      setIsLoading(false);
      queryClient.clear();
      setUser(null);
    };
    window.addEventListener("auth:logout", handler);
    return () => window.removeEventListener("auth:logout", handler);
  }, [queryClient]);

  // Đồng bộ đăng nhập / đăng xuất giữa các tab
  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== TOKEN_KEY && event.key !== null) return;

      const currentToken = getStoredAccessToken();
      if (!currentToken) {
        authGenerationRef.current += 1;
        setIsLoading(false);
        queryClient.clear();
        setUser(null);
        return;
      }

      syncSessionCookies(currentToken);
      const tokenUserId = decodeJwtPayloadClient(currentToken)?.sub;
      if (!user || tokenUserId !== user._id) {
        const generation = ++authGenerationRef.current;
        queryClient.clear();
        // localStorage is shared by tabs. Switching accounts must also replace
        // the in-memory profile used by account-scoped recommendation queries.
        setUser(null);
        fetchProfile(generation, { silentAuthFailure: true }).then((profile) => {
          if (profile === undefined || authGenerationRef.current !== generation) return;
          setUser(profile);
          setIsLoading(false);
        });
      }
    };

    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, [user, fetchProfile, queryClient]);

  // Another browser profile can revoke a still-unexpired token without a storage event.
  useEffect(() => {
    if (!user) return;

    let checking = false;
    let disposed = false;
    const verifySession = async () => {
      if (document.visibilityState !== "visible" || checking) return;
      checking = true;
      const generation = authGenerationRef.current;
      try {
        const profile = await fetchProfile(generation);
        if (disposed || authGenerationRef.current !== generation || profile === undefined) return;
        if (profile) {
          setUser(profile);
        } else if (!getStoredAccessToken() && !getStoredRefreshToken()) {
          queryClient.clear();
          setUser(null);
        }
      } catch {
        // An incomplete connectivity check must not revoke otherwise valid local credentials.
      } finally {
        checking = false;
        if (!disposed && authGenerationRef.current === generation) setIsLoading(false);
      }
    };
    const handleVisibilityChange = () => { void verifySession(); };

    window.addEventListener("focus", handleVisibilityChange);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      disposed = true;
      window.removeEventListener("focus", handleVisibilityChange);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [user, fetchProfile, queryClient]);

  const login = useCallback(
    async (accessToken: string, refreshToken: string) => {
      const generation = ++authGenerationRef.current;
      queryClient.clear();
      setUser(null);
      setIsLoading(true);
      saveTokens(accessToken, refreshToken);
      try {
        const profile = await fetchProfile(generation);
        if (profile === undefined || authGenerationRef.current !== generation) return;
        setUser(profile);
      } finally {
        if (authGenerationRef.current === generation) setIsLoading(false);
      }
    },
    [fetchProfile, queryClient]
  );

  const logout = useCallback(async (options?: { localOnly?: boolean }) => {
    authGenerationRef.current += 1;
    const refreshToken = getStoredRefreshToken();
    // Start the request with the old credentials, then clear locally immediately.
    // Its eventual response must never clear a newer login.
    const request = options?.localOnly
      ? Promise.resolve()
      : authService.logout({ refreshToken: refreshToken ?? undefined });
    clearTokens();
    queryClient.clear();
    setUser(null);
    setIsLoading(false);
    try {
      await request;
    } catch {
      // Local logout is complete even if the server is unavailable.
    }
  }, [queryClient]);

  const refreshUser = useCallback(async () => {
    const generation = authGenerationRef.current;
    const profile = await fetchProfile(generation);
    if (profile !== undefined && authGenerationRef.current === generation) setUser(profile);
  }, [fetchProfile]);

  const logoutAllDevices = useCallback(async (expectedUserId: string): Promise<boolean> => {
    const generation = authGenerationRef.current;
    const session = readSession();
    const principal = decodeJwtPayloadClient(session.accessToken ?? "")?.sub ??
      decodeJwtPayloadClient(session.refreshToken ?? "")?.sub;
    // A confirmation opened for another account must not refresh or revoke this session.
    if (principal !== expectedUserId) return false;
    const isCurrent = () => authGenerationRef.current === generation && stillOwnsSession(session);

    if (!session.accessToken || isJwtExpired(session.accessToken, 10)) {
      const result = await ensureTokenRefreshed(session.accessToken);
      if (!isCurrent()) return false;
      if (result.status !== "refreshed") {
        throw new Error(result.status === "unauthorized"
          ? "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại để đăng xuất tất cả thiết bị."
          : "Chưa thể kết nối máy chủ. Vui lòng thử lại để đăng xuất tất cả thiết bị.");
      }
    }

    const response = await authService.logout({
      allDevices: true,
      refreshToken: getStoredRefreshToken() ?? undefined,
    });
    if (!response.success) throw new Error(response.message || "Không thể đăng xuất tất cả thiết bị.");
    if (!isCurrent()) return false;

    authGenerationRef.current += 1;
    clearTokens();
    queryClient.clear();
    setUser(null);
    setIsLoading(false);
    return true;
  }, [queryClient]);

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: !!user,
        isLoading,
        login,
        logout,
        logoutAllDevices,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

