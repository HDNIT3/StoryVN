"use client";

import { useRef } from "react";
import { useConfirmDialog } from "@/components/ui/ConfirmDialog";
import { StoryItem, useDeleteStory, useUpdateStory } from "@/features/stories";

export function StoryLifecycleActions({ story, onDeleted }: { story: StoryItem; onDeleted?: () => void }) {
  const confirm = useConfirmDialog();
  const deletion = useDeleteStory();
  const update = useUpdateStory();
  const lock = useRef(false);
  const hasPublished = story.hasBeenPublished || Boolean(story.publishedAt) || story.status === "PUBLISHED";
  const canDelete = !hasPublished;
  const isPrivate = story.visibility === "PRIVATE";
  const label = canDelete ? "Xóa tác phẩm" : isPrivate ? "Hiện lại" : "Ẩn tác phẩm";

  async function handleAction() {
    if (lock.current) return;
    lock.current = true;
    try {
      const accepted = await confirm({
        title: `${label}?`,
        description: canDelete
          ? `Xóa vĩnh viễn “${story.title}” và toàn bộ chương của tác phẩm, kể cả chương nháp hoặc đang chờ duyệt. Thao tác này không thể hoàn tác.`
          : isPrivate
          ? `Chuyển “${story.title}” sang Công khai. Truyện và từng chương chỉ hiển thị khi đủ điều kiện xuất bản.`
          : `Ẩn “${story.title}” và toàn bộ chương khỏi phía độc giả, kể cả người đã mua. Dữ liệu và giao dịch vẫn được giữ nguyên.`,
        confirmLabel: label,
        variant: canDelete ? "danger" : "default",
      });
      if (!accepted) return;
      if (canDelete) {
        await deletion.mutateAsync(story._id || story.id!);
        onDeleted?.();
      } else {
        await update.mutateAsync({ id: story._id || story.id!, payload: { visibility: isPrivate ? "PUBLIC" : "PRIVATE" } });
      }
    } catch {
      // Mutation hooks display the server's business error.
    } finally {
      lock.current = false;
    }
  }

  if (!canDelete && isPrivate && story.hiddenByModerator) {
    return <span data-story-lifecycle className="text-xs text-zinc-500">Đang bị quản trị viên ẩn</span>;
  }
  return <button data-story-lifecycle type="button" disabled={deletion.isPending || update.isPending}
    onClick={handleAction}
    className="px-3 py-1.5 rounded-md border border-zinc-300 text-xs font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 cursor-pointer">
    {deletion.isPending || update.isPending ? "Đang xử lý…" : label}
  </button>;
}
