"use client";

import type { CategoryItem } from "@/features/categories";
import { TaxonomyFormModal } from "../common/TaxonomyFormModal";

interface Props {
  open: boolean;
  category: CategoryItem | null; // null => Chế độ tạo mới; CategoryItem => Chế độ sửa
  isLoading: boolean;
  onClose: () => void;
  onSubmit: (data: {
    name: string;
    slug?: string;
    description?: string;
    isActive: boolean;
  }) => Promise<void>;
}

export function CategoryFormModal(props: Props) {
  if (!props.open) return null;
  return <TaxonomyFormModal key={props.category?._id ?? "new"} {...props} kind="category" entity={props.category} />;
}
