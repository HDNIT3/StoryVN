import api from "@/lib/api";
import type {
  CoinPackageApiResponse,
  CoinPackageItem,
  CreateCoinPackagePayload,
  PaginatedCoinPackages,
  QueryCoinPackageParams,
  SeedCoinPackageResult,
  UpdateCoinPackagePayload,
} from "../types";

export const coinPackageService = {
  getActivePackages() {
    return api.get<CoinPackageApiResponse<CoinPackageItem[]>>("/coin-packages");
  },

  findAdminAll(params?: QueryCoinPackageParams) {
    const searchParams = new URLSearchParams();
    if (params?.page) searchParams.append("page", params.page.toString());
    if (params?.limit) searchParams.append("limit", params.limit.toString());
    if (params?.search) searchParams.append("search", params.search);
    if (params?.isActive !== undefined)
      searchParams.append("isActive", String(params.isActive));
    if (params?.isFeatured !== undefined)
      searchParams.append("isFeatured", String(params.isFeatured));
    if (params?.sortBy) searchParams.append("sortBy", params.sortBy);
    if (params?.sortOrder) searchParams.append("sortOrder", params.sortOrder);
    if (params?.all !== undefined)
      searchParams.append("all", String(params.all));

    const queryString = searchParams.toString();
    const endpoint = queryString
      ? `/coin-packages/admin?${queryString}`
      : "/coin-packages/admin";

    return api.get<CoinPackageApiResponse<PaginatedCoinPackages>>(endpoint);
  },

  findById(id: string) {
    return api.get<CoinPackageApiResponse<CoinPackageItem>>(`/coin-packages/${id}`);
  },

  create(payload: CreateCoinPackagePayload) {
    return api.post<CoinPackageApiResponse<CoinPackageItem>>("/coin-packages", payload);
  },

  update(id: string, payload: UpdateCoinPackagePayload) {
    return api.patch<CoinPackageApiResponse<CoinPackageItem>>(
      `/coin-packages/${id}`,
      payload
    );
  },

  toggleStatus(id: string) {
    return api.patch<CoinPackageApiResponse<CoinPackageItem>>(
      `/coin-packages/${id}/toggle-status`,
      {}
    );
  },

  delete(id: string) {
    return api.delete<CoinPackageApiResponse<null>>(`/coin-packages/${id}`);
  },

  seed() {
    return api.post<CoinPackageApiResponse<SeedCoinPackageResult>>(
      "/coin-packages/admin/seed"
    );
  },
};

export default coinPackageService;
