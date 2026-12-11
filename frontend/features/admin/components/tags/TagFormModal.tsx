"use client";

import type { TagItem } from "@/features/tags";
import { TaxonomyFormModal } from "../common/TaxonomyFormModal";

interface Props {
  open: boolean;
  tag: TagItem | null; // null => Chế độ tạo mới; TagItem => Chế độ sửa
  isLoading: boolean;
  onClose: () => void;
  onSubmit: (data: { name: string; slug?: string; isActive: boolean }) => Promise<void>;
}

export function TagFormModal(props: Props) {
  if (!props.open) return null;
  return <TaxonomyFormModal key={props.tag?._id ?? "new"} {...props} kind="tag" entity={props.tag} />;
}
