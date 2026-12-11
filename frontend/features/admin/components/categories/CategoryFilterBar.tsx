"use client";

import { TaxonomyFilterBar, type TaxonomyFilterBarProps } from "../common/TaxonomyFilterBar";

export function CategoryFilterBar(props: TaxonomyFilterBarProps) {
  return <TaxonomyFilterBar {...props} searchPlaceholder="Tìm kiếm theo tên thể loại hoặc slug..." entityLabel="thể loại" />;
}
