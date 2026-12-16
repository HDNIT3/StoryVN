import api from "@/lib/api";
import type {
  CreateAuthorRequestPayload,
  UpdateAuthorRequestPayload,
  UpdateAuthorProfilePayload,
  ReviewAuthorRequestPayload,
  QueryAuthorRequestsParams,
  AuthorRequestItem,
  AuthorProfileItem,
  AuthorRequestStatusData,
  PaginatedAuthorRequests,
  AuthorRequestApiResponse,
} from "../types";

export const authorRequestService = {
  createRequest(payload: CreateAuthorRequestPayload) {
    return api.post<AuthorRequestApiResponse<{ request: AuthorRequestItem }>>(
      "/users/author-request",
      payload
    );
  },

  getAuthorProfileAndRequestStatus() {
    return api.get<AuthorRequestApiResponse<AuthorRequestStatusData>>(
      "/users/author-request"
    );
  },

  updateRequest(payload: UpdateAuthorRequestPayload) {
    return api.put<AuthorRequestApiResponse<{ request: AuthorRequestItem }>>(
      "/users/author-request",
      payload
    );
  },

  getAuthorProfile() {
    return api.get<AuthorRequestApiResponse<{ authorProfile: AuthorProfileItem }>>(
      "/users/author-profile"
    );
  },

  updateAuthorProfile(payload: UpdateAuthorProfilePayload) {
    return api.put<AuthorRequestApiResponse<{ authorProfile: AuthorProfileItem }>>(
      "/users/author-profile",
      payload
    );
  },

  findAllRequests(params?: QueryAuthorRequestsParams) {
    const searchParams = new URLSearchParams();
    if (params?.page) searchParams.append("page", params.page.toString());
    if (params?.limit) searchParams.append("limit", params.limit.toString());
    if (params?.status) searchParams.append("status", params.status);
    if (params?.search) searchParams.append("search", params.search);

    const queryString = searchParams.toString();
    const endpoint = queryString
      ? `/users/author-requests?${queryString}`
      : "/users/author-requests";

    return api.get<AuthorRequestApiResponse<PaginatedAuthorRequests>>(endpoint);
  },

  reviewRequest(id: string, payload: ReviewAuthorRequestPayload) {
    return api.patch<AuthorRequestApiResponse<{ request: AuthorRequestItem }>>(
      `/users/author-requests/${id}/review`,
      payload
    );
  },
};

export default authorRequestService;
