"use client";

import React from "react";
import type { ChapterStatus } from "@/features/chapters";
import { ModerationStats } from "../common/ModerationStats";

export type ChapterFilterTab = "ALL" | Exclude<ChapterStatus, "SCHEDULED">;

interface Props {
  currentFilter: ChapterFilterTab;
  onFilterChange: (tab: ChapterFilterTab) => void;
  counts?: {
    all: number;
    pending: number;
    published: number;
    rejected: number;
    draft: number;
    hidden: number;
  };
}

export function ChapterStats(props: Props) {
  return <ModerationStats {...props} totalLabel="Tổng số chương" totalIconPath="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />;
}

export default ChapterStats;
