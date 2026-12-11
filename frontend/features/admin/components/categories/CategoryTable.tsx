"use client";

import React from "react";
import type { CategoryItem } from "@/features/categories";
import {
  TaxonomyTable,
  type TaxonomyTableProps,
} from "../common/TaxonomyTable";

export function CategoryTable(props: TaxonomyTableProps<CategoryItem>) {
  return <TaxonomyTable {...props} variant="category" />;
}
