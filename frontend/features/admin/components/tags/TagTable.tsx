"use client";

import React from "react";
import type { TagItem } from "@/features/tags";
import {
  TaxonomyTable,
  type TaxonomyTableProps,
} from "../common/TaxonomyTable";

export function TagTable(props: TaxonomyTableProps<TagItem>) {
  return <TaxonomyTable {...props} variant="tag" />;
}
