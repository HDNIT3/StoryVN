"use client";

import { useQuery } from "@tanstack/react-query";
import { walletService } from "../services/wallet.service";
import { walletKeys } from "./wallet.keys";
import { useAuth } from "@/lib/context/AuthContext";
import type { WalletSummary } from "../types";

export function useMyWallet(enabled = true) {
  const { user } = useAuth();
  return useQuery({
    queryKey: walletKeys.me(user?._id ?? null),
    queryFn: async ({ signal }) => {
      const res = await walletService.getMyWallet(signal);
      return res.data as WalletSummary;
    },
    enabled: enabled && !!user,
    staleTime: 30_000,
  });
}
