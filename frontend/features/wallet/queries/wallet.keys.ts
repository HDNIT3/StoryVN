export const walletKeys = {
  all: ["wallet"] as const,
  me: (userId: string | null) => [...walletKeys.all, "me", userId] as const,
};
