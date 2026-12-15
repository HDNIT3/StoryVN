import { toast } from "./toast";
import {
  clearTokens,
  decodeJwtPayloadClient,
  getStoredAccessToken,
  getStoredRefreshToken,
  isJwtExpired,
  saveTokens,
  syncSessionCookies,
} from "./auth-tokens";

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:3000/api";

export interface ApiResponse<T = unknown> {
  success?: boolean;
  message?: string;
  data?: T;
  [key: string]: unknown;
}

export interface ApiError {
  message: string;
  statusCode?: number;
  error?: string;
}

function isServerError(error: object): boolean {
  return "statusCode" in error && typeof error.statusCode === "number" && error.statusCode >= 500;
}

/** ApiClient throws plain response objects as well as native errors. */
export function getApiErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof TypeError || error instanceof SyntaxError || error instanceof ReferenceError) {
    return fallback;
  }
  if (typeof error === "object" && error !== null && "message" in error) {
    if (isServerError(error)) {
      return "Máy chủ đang gặp sự cố. Vui lòng thử lại sau.";
    }
    const message = error.message;
    if (message === "Failed to fetch") return fallback;
    if (typeof message === "string" && message.trim()) return message;
    if (Array.isArray(message)) {
      const details = message.filter((item): item is string => typeof item === "string" && !!item.trim());
      if (details.length) return details.join(", ");
    }
  }
  return fallback;
}

export interface ApiRequestInit extends RequestInit {
  /** Let the caller verify session ownership before clearing tokens or logging out. */
  skipAuthLogout?: boolean;
}

export type RefreshTokenResult =
  | { status: "refreshed"; token: string }
  | { status: "unauthorized" }
  | { status: "transient_error" };

const AUTH_CREDENTIAL_PATHS = [
  "/auth/login",
  "/auth/register",
  "/auth/verify-register",
  "/auth/resend-register-otp",
  "/auth/google",
  "/auth/refresh",
  "/auth/logout",
  "/auth/forgot-password",
  "/auth/verify-password-otp",
  "/auth/reset-password",
];

function isAuthCredentialEndpoint(endpoint: string): boolean {
  let path = endpoint;
  if (endpoint.startsWith("http")) {
    try {
      path = new URL(endpoint).pathname;
    } catch {
      path = endpoint;
    }
  }
  path = path.split("?")[0].split("#")[0];
  if (!path.startsWith("/")) path = `/${path}`;
  if (path.startsWith("/api/")) {
    path = path.slice(4);
  }
  return AUTH_CREDENTIAL_PATHS.some(
    (authPath) => path === authPath || path.startsWith(`${authPath}/`)
  );
}

// ─── Refresh token coordination (intra-tab + cross-tab lock) ──────
let _refreshPromise: Promise<RefreshTokenResult> | null = null;

async function runWithCrossTabRefreshLock(
  task: () => Promise<RefreshTokenResult>
): Promise<RefreshTokenResult> {
  if (
    typeof navigator !== "undefined" &&
    navigator.locks &&
    typeof navigator.locks.request === "function"
  ) {
    return navigator.locks.request("storyvn_auth_refresh", () => task());
  }
  return task();
}

async function doRefreshToken(
  failedAccessToken?: string | null
): Promise<RefreshTokenResult> {
  return runWithCrossTabRefreshLock(async () => {
    const latestAccessToken = getStoredAccessToken();
    if (
      latestAccessToken &&
      latestAccessToken !== failedAccessToken &&
      !isJwtExpired(latestAccessToken, 5)
    ) {
      syncSessionCookies(latestAccessToken);
      return { status: "refreshed", token: latestAccessToken };
    }

    const refreshToken = getStoredRefreshToken();
    if (!refreshToken) {
      return { status: "unauthorized" };
    }

    const replacementSession = (): RefreshTokenResult | null => {
      const currentAccess = getStoredAccessToken();
      const currentRefresh = getStoredRefreshToken();
      if (currentAccess === latestAccessToken && currentRefresh === refreshToken) return null;
      if (currentAccess && !isJwtExpired(currentAccess, 5)) {
        return { status: "refreshed", token: currentAccess };
      }
      // A new login (or logout) owns storage now. An old refresh must not
      // overwrite it or report an auth failure against the replacement session.
      return { status: "transient_error" };
    };

    try {
      const res = await fetch(`${API_BASE_URL}/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken }),
      });

      const replacement = replacementSession();
      if (replacement) return replacement;

      if (res.status === 400 || res.status === 401 || res.status === 403) {
        // Callers clear only after checking that they still own this session.
        return { status: "unauthorized" };
      }

      if (!res.ok) {
        return { status: "transient_error" };
      }

      const data = await res.json();
      const replacementAfterBody = replacementSession();
      if (replacementAfterBody) return replacementAfterBody;
      if (data?.data?.accessToken) {
        const nextAccessToken = String(data.data.accessToken);
        const nextRefreshToken =
          typeof data.data.refreshToken === "string" &&
          data.data.refreshToken.length > 0
            ? data.data.refreshToken
            : refreshToken;
        saveTokens(nextAccessToken, nextRefreshToken);
        if (typeof window !== "undefined") {
          window.dispatchEvent(
            new CustomEvent("auth:token-refreshed", {
              detail: { accessToken: nextAccessToken },
            })
          );
        }
        return { status: "refreshed", token: nextAccessToken };
      }

      return { status: "transient_error" };
    } catch {
      return replacementSession() ?? { status: "transient_error" };
    }
  });
}

export async function ensureTokenRefreshed(
  failedAccessToken?: string | null
): Promise<RefreshTokenResult> {
  if (!_refreshPromise) {
    _refreshPromise = doRefreshToken(failedAccessToken).finally(() => {
      _refreshPromise = null;
    });
  }
  return _refreshPromise;
}

async function fetchWithApiErrors(url: string, options: RequestInit): Promise<Response> {
    try {
      return await fetch(url, options);
    } catch (networkError: unknown) {
      if (networkError instanceof Error && networkError.name === "AbortError") {
        throw networkError;
      }
      const error: ApiError = {
        message: "Website chưa hoạt động vui lòng chờ",
        statusCode: 0,
        error: networkError instanceof Error ? networkError.message : undefined,
      };
      if (typeof window !== "undefined") {
        toast.error(error.message);
      }
      throw error;
    }

}

async function readApiResponse<T>(response: Response): Promise<T> {
    const isJson = response.headers
      .get("content-type")
      ?.includes("application/json");
    const data = isJson ? await response.json() : await response.text();

    if (!response.ok) {
      let errorMessage =
        (typeof data === "object" && (data.message || data.error)) ||
        response.statusText;

      if (
        !errorMessage ||
        errorMessage === "Failed to fetch" ||
        response.status === 502 ||
        response.status === 503 ||
        response.status === 504
      ) {
        errorMessage = "Website chưa hoạt động vui lòng chờ";
      }

      const error: ApiError = {
        message: Array.isArray(errorMessage) ? errorMessage.join(", ") : errorMessage,
        statusCode: response.status,
      };
      throw error;
    }

    return data as T;
}

class ApiClient {
  private baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl.replace(/\/$/, "");
  }

  private retryChangedSession<T>(endpoint: string, options: ApiRequestInit, canRetryCurrentSession: () => boolean): Promise<T> {
    if (canRetryCurrentSession()) return this.request<T>(endpoint, options, false);
    throw { message: "Phiên đăng nhập đã thay đổi, vui lòng thử lại", statusCode: 401 } satisfies ApiError;
  }

  private async refreshAndRetry<T>(endpoint: string, options: ApiRequestInit, requestToken: string | null, skipAuthLogout: boolean | undefined, ownsSession: () => boolean, canRetryCurrentSession: () => boolean): Promise<T> {
        if (!ownsSession()) return this.retryChangedSession<T>(endpoint, options, canRetryCurrentSession);
        const refreshResult = await ensureTokenRefreshed(requestToken);
        if (!ownsSession()) return this.retryChangedSession<T>(endpoint, options, canRetryCurrentSession);
        if (refreshResult.status === "refreshed") {
          return this.request<T>(endpoint, options, false);
        }
        if (refreshResult.status === "transient_error") {
          const error: ApiError = {
            message: "Website chưa hoạt động vui lòng chờ",
            statusCode: 503,
          };
          throw error;
        }

        // refresh thất bại thực sự → xóa phiên & logout mềm
        if (!skipAuthLogout) {
          clearTokens();
          if (typeof window !== "undefined") {
            window.dispatchEvent(new CustomEvent("auth:logout"));
          }
        }
        const error: ApiError = {
          message: "Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại",
          statusCode: 401,
        };
        throw error;
  }

  private async request<T = unknown>(
    endpoint: string,
    options: ApiRequestInit = {},
    retry = true
  ): Promise<T> {
    const { skipAuthLogout, headers: optionHeaders, ...fetchOptions } = options;

    const url = endpoint.startsWith("http")
      ? endpoint
      : `${this.baseUrl}/${endpoint.replace(/^\//, "")}`;

    const isFormData =
      typeof FormData !== "undefined" && fetchOptions.body instanceof FormData;

    const requestToken = getStoredAccessToken();
    const requestRefreshToken = getStoredRefreshToken();
    const ownsSession = () => getStoredAccessToken() === requestToken &&
      getStoredRefreshToken() === requestRefreshToken;
    const canRetryCurrentSession = () => {
      const currentToken = getStoredAccessToken();
      const requestUser = decodeJwtPayloadClient(requestToken ?? requestRefreshToken ?? "")?.sub;
      return !!(currentToken && requestUser &&
        decodeJwtPayloadClient(currentToken)?.sub === requestUser && !isJwtExpired(currentToken, 5));
    };
    const headers: Record<string, string> = {
      ...(isFormData ? {} : { "Content-Type": "application/json" }),
      ...(requestToken ? { Authorization: `Bearer ${requestToken}` } : {}),
      ...(optionHeaders as Record<string, string> | undefined),
    };

    const response = await fetchWithApiErrors(url, { ...fetchOptions, headers });

    // 401 → thử refresh token một lần (trừ các endpoint xác thực & khi chưa đăng nhập)
    if (
      response.status === 401 &&
      retry &&
      !isAuthCredentialEndpoint(endpoint)
    ) {
      const hasAnyToken = Boolean(requestToken || getStoredRefreshToken());
      if (hasAnyToken) {
        return this.refreshAndRetry<T>(endpoint, options, requestToken, skipAuthLogout, ownsSession, canRetryCurrentSession);
      }
    }

    return readApiResponse<T>(response);
  }

  get<T = unknown>(endpoint: string, options?: ApiRequestInit): Promise<T> {
    return this.request<T>(endpoint, { ...options, method: "GET" });
  }

  post<T = unknown>(endpoint: string, body?: unknown, options?: ApiRequestInit): Promise<T> {
    return this.request<T>(endpoint, {
      ...options,
      method: "POST",
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  }

  put<T = unknown>(endpoint: string, body?: unknown, options?: ApiRequestInit): Promise<T> {
    return this.request<T>(endpoint, {
      ...options,
      method: "PUT",
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  }

  patch<T = unknown>(endpoint: string, body?: unknown, options?: ApiRequestInit): Promise<T> {
    return this.request<T>(endpoint, {
      ...options,
      method: "PATCH",
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  }

  upload<T = unknown>(endpoint: string, formData: FormData, options?: ApiRequestInit): Promise<T> {
    return this.request<T>(endpoint, {
      ...options,
      method: "POST",
      body: formData,
    });
  }

  delete<T = unknown>(endpoint: string, options?: ApiRequestInit): Promise<T> {
    return this.request<T>(endpoint, { ...options, method: "DELETE" });
  }
}

export const api = new ApiClient(API_BASE_URL);
export default api;
