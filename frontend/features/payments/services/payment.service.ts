import api from "@/lib/api";
import type { ApiResponse } from "@/lib/api";
import type {
  AdminTransactionsResponse,
  CreatePaymentResponse,
  PaymentHistoryResponse,
  ResumePaymentResult,
  QueryMyTransactionsParams,
  QueryTransactionsParams,
  TransactionDetail,
} from "../types";

export const paymentService = {
  async createVnpayPayment(packageId: string): Promise<ApiResponse<CreatePaymentResponse>> {
    return api.post<ApiResponse<CreatePaymentResponse>>("/payments/vnpay-create", {
      packageId,
    });
  },

  async resumePayment(orderCode: string) {
    return api.post<ApiResponse<ResumePaymentResult>>(
      `/payments/transactions/${encodeURIComponent(orderCode)}/resume`, {}
    );
  },

  async getTransactionByOrderCode(
    orderCode: string,
    queryParams?: Record<string, string>
  ): Promise<ApiResponse<TransactionDetail>> {
    let endpoint = `/payments/transactions/${orderCode}`;
    if (queryParams && Object.keys(queryParams).length > 0) {
      const search = new URLSearchParams(queryParams).toString();
      endpoint += `?${search}`;
    }
    return api.get<ApiResponse<TransactionDetail>>(endpoint);
  },

  async getMyTransactions(
    params?: QueryMyTransactionsParams
  ): Promise<ApiResponse<PaymentHistoryResponse>> {
    const searchParams = new URLSearchParams();
    if (params?.status) searchParams.append("status", params.status);
    if (params?.search) searchParams.append("search", params.search.trim());
    if (params?.page) searchParams.append("page", String(params.page));
    if (params?.limit) searchParams.append("limit", String(params.limit));

    const qs = searchParams.toString();
    const endpoint = qs ? `/payments/transactions?${qs}` : "/payments/transactions";

    return api.get<ApiResponse<PaymentHistoryResponse>>(endpoint);
  },

  async adminGetTransactions(
    params?: QueryTransactionsParams
  ): Promise<ApiResponse<AdminTransactionsResponse>> {
    let endpoint = "/payments/admin/transactions";
    if (params) {
      const searchParams = new URLSearchParams();
      if (params.page) searchParams.append("page", String(params.page));
      if (params.limit) searchParams.append("limit", String(params.limit));
      if (params.status) searchParams.append("status", params.status);
      if (params.startDate) searchParams.set("startDate", params.startDate);
      if (params.endDate) searchParams.set("endDate", params.endDate);
      if (params.environment) searchParams.set("environment", params.environment);
      if (params.search) searchParams.append("search", params.search.trim());
      if (params.sortBy) searchParams.append("sortBy", params.sortBy);
      if (params.sortOrder) searchParams.append("sortOrder", params.sortOrder);
      const qs = searchParams.toString();
      if (qs) endpoint += `?${qs}`;
    }
    return api.get<ApiResponse<AdminTransactionsResponse>>(endpoint);
  },
};
