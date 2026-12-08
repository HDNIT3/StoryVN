"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/context/AuthContext";
import { AdminContentStatisticsView } from "./AdminContentStatisticsView";

export function AdminContentStatisticsPageView() {
  const { user } = useAuth();
  const router = useRouter();
  useEffect(() => {
    if (user?.role === "MANAGER") router.replace("/quan-ly");
  }, [user?.role, router]);

  if (!user || user.role === "MANAGER") return null;
  return <AdminContentStatisticsView />;
}
