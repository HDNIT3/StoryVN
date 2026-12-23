"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { StoryCover } from "@/components/ui/StoryCover";
import type { PublicChapterItem } from "@/features/chapters";
import { forumService } from "@/features/forum/services/forum.service";
import type { StoryDetailData } from "@/features/stories";
import { getApiErrorMessage } from "@/lib/api";
import { ForumEditor, type ForumEditorHandle } from "@/features/forum/components/ForumEditor";

export type SharedChapter = Pick<PublicChapterItem, "chapterNumber" | "title">;

interface Props {
  story: StoryDetailData;
  chapter?: SharedChapter;
  onClose: () => void;
}

export function CommunityShareDialog({ story, chapter, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const queryClient = useQueryClient();
  const chapterLabel = chapter && `Chương ${chapter.chapterNumber}${chapter.title ? " · " + chapter.title : ""}`;
  const label = chapterLabel ? `${story.title} — ${chapterLabel}` : story.title;
  const path = `/truyen/${encodeURIComponent(story.slug)}` + (chapter ? `/chuong/${chapter.chapterNumber}` : "");
  const [title, setTitle] = useState(() => label.slice(0, 200));
  const editorRef = useRef<ForumEditorHandle>(null);
  const post = useMutation({
    mutationFn: async () => {
      if (!editorRef.current) throw new Error("Trình soạn thảo chưa sẵn sàng.");
      const href = new URL(path, window.location.origin).href;
      const content = await editorRef.current.prepare({ href, label });
      return forumService.create({ title: title.trim(), content, contentFormat: "html" });
    },
    onError: () => editorRef.current?.unlock(),
    onSuccess: () => { void queryClient.invalidateQueries({ queryKey: ["forum"] }); },
  });

  useEffect(() => {
    const element = dialog.current!;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    element.showModal();
    return () => {
      element.close();
      document.body.style.overflow = overflow;
    };
  }, []);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (title.trim() && !post.isPending && !post.isSuccess) post.mutate();
  }

  return (
    <dialog ref={dialog} aria-labelledby="community-title"
      onCancel={event => { event.preventDefault(); if (!post.isPending) onClose(); }}
      className="m-auto max-h-[92dvh] w-[min(94vw,840px)] overflow-y-auto rounded-2xl bg-white p-5 text-stone-900 shadow-2xl backdrop:bg-stone-950/50 sm:p-7">
      <header className="mb-5 flex items-center justify-between gap-2">
        <h2 id="community-title" className="font-serif text-xl font-bold">
          {post.isSuccess ? "Đã gửi bài chờ duyệt" : "Chia sẻ lên cộng đồng"}
        </h2>
        <button type="button" aria-label="Đóng" disabled={post.isPending} onClick={onClose}
          className="size-9 shrink-0 rounded-full text-2xl text-stone-500 hover:bg-stone-100">×</button>
      </header>
      <div className="flex items-center gap-4 rounded-xl border border-stone-200 bg-stone-50 p-3">
        <div className="relative h-20 w-14 shrink-0 overflow-hidden rounded-md">
          <StoryCover src={story.coverUrl} title={story.title} sizes="56px" className="object-cover" />
        </div>
        <div className="min-w-0 text-sm [overflow-wrap:anywhere]">
          <p className="font-semibold">{story.title}</p>
          {chapterLabel && <p className="mt-1 text-stone-600">{chapterLabel}</p>}
          <Link href={path} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block font-semibold text-emerald-800 hover:underline">
            {chapter ? "Xem chương" : "Xem truyện"} ↗
          </Link>
        </div>
      </div>
      {post.isSuccess ? (
        <div role="status" className="mt-5 space-y-5 text-sm">
          <p>Bài viết sẽ xuất hiện trên diễn đàn sau khi ban quản trị phê duyệt.</p>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Link href="/tai-khoan/bai-viet" className="font-semibold text-emerald-800 hover:underline">Bài viết của tôi →</Link>
            <button type="button" onClick={onClose} className="rounded-xl bg-emerald-800 px-5 py-3 font-semibold text-white">Quay lại truyện</button>
          </div>
        </div>
      ) : (
        <form className="mt-5 space-y-4 text-sm" onSubmit={submit}>
          <label className="block font-semibold">Tiêu đề bài viết
            <input required maxLength={200} disabled={post.isPending} value={title} onChange={event => setTitle(event.target.value)}
              className="mt-1.5 w-full rounded-xl border border-stone-300 p-3 font-normal outline-emerald-700" />
          </label>
          <div>
            <p className="mb-2 font-semibold">Nội dung bài viết <span className="font-normal text-stone-500">(không bắt buộc)</span></p>
            <ForumEditor initialHtml="" disabled={post.isPending} editorRef={editorRef} />
          </div>
          <p className="text-sm leading-relaxed text-stone-600">Bài viết sẽ kèm liên kết đến {chapter ? "chương này" : "truyện"} và hiện trên diễn đàn sau khi được duyệt.</p>
          {post.isError && <p role="alert" className="text-rose-700">{getApiErrorMessage(post.error, "Chưa gửi được bài. Vui lòng thử lại.")}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" disabled={post.isPending} onClick={onClose} className="rounded-xl px-5 py-3 font-semibold hover:bg-stone-100">Hủy</button>
            <button disabled={!title.trim() || post.isPending} type="submit" className="rounded-xl bg-emerald-800 px-5 py-3 font-semibold text-white hover:bg-emerald-900 disabled:opacity-50">
              {post.isPending ? "Đang gửi…" : "Gửi duyệt"}
            </button>
          </div>
        </form>
      )}
    </dialog>
  );
}
