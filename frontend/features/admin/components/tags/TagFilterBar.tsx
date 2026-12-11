"use client";

import { TaxonomyFilterBar, type TaxonomyFilterBarProps } from "../common/TaxonomyFilterBar";

export function TagFilterBar(props: TaxonomyFilterBarProps) {
  return <TaxonomyFilterBar {...props} searchPlaceholder="Tìm kiếm theo tên tag hoặc slug..." entityLabel="thẻ tag" />;
}
