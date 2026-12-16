import api from "@/lib/api";
import type { ApiResponse } from "@/lib/api";
import type { WalletSummary } from "../types";

export const walletService = {
  async getMyWallet(signal?: AbortSignal): Promise<ApiResponse<WalletSummary>> {
    return api.get<ApiResponse<WalletSummary>>("/wallet", { signal });
  },
};

export default walletService;
