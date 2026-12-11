"use client";

import React, { useEffect, useRef } from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import DOMPurify from "dompurify";
import { countChapterWords, MAX_CHAPTER_WORDS } from "@/lib/utils/chapterWriting";

interface ChapterRichTextEditorProps {
  content: string;
  onChange: (html: string, wordCount: number) => void;
  placeholder?: string;
  disabled?: boolean;
}

// Preserve legacy text and paragraph boundaries while removing document-only formatting.
function writingHtml(html: string): string {
  if (!/<\/?[a-z][^>]*>/i.test(html)) {
    return html.split(/\n\s*\n|\r?\n/).map(line => `<p>${line.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</p>`).join("");
  }
  const paragraphs = html.normalize("NFC")
    .replace(/<hr\b[^>]*>/gi, "<p>***</p>")
    .replace(/<(\/?)(?:h[1-6]|div|blockquote|li|pre)\b[^>]*>/gi, "<$1p>");
  return DOMPurify.sanitize(paragraphs, { ALLOWED_TAGS: ["p", "br", "strong", "b", "em", "i"], ALLOWED_ATTR: [] });
}

export function ChapterRichTextEditor({ content, onChange, placeholder = "Bắt đầu viết nội dung chương truyện tại đây...", disabled = false }: ChapterRichTextEditorProps) {
  const lastEmitted = useRef<string | null>(null);
  const editor = useEditor({
    immediatelyRender: false,
    shouldRerenderOnTransaction: true,
    editable: !disabled,
    extensions: [
      StarterKit.configure({ heading: false, bulletList: false, orderedList: false, listItem: false, listKeymap: false, blockquote: false, code: false, codeBlock: false, link: false, underline: false, strike: false, horizontalRule: false }),
      Placeholder.configure({ placeholder, emptyEditorClass: "is-editor-empty" }),
    ],
    editorProps: {
      attributes: { class: "outline-none min-h-[380px] font-sans text-base leading-relaxed" },
      transformPastedHTML: writingHtml,
    },
    content: "",
    onUpdate: ({ editor: current }) => {
      const html = current.getHTML();
      lastEmitted.current = html;
      onChange(html, countChapterWords(html));
    },
  });
  useEffect(() => {
    if (!editor || content === lastEmitted.current) return;
    const html = writingHtml(content || "");
    // Do not replace the live document on every keystroke (selection/undo must survive).
    if (html !== editor.getHTML() && content !== editor.getHTML()) editor.commands.setContent(html, { emitUpdate: false });
  }, [content, editor]);
  useEffect(() => { editor?.setEditable(!disabled); }, [editor, disabled]);
  if (!editor) return <div className="min-h-[380px] border p-6">Đang khởi động trình soạn thảo...</div>;
  const count = countChapterWords(editor.getHTML());
  return (
    <div className="border border-slate-300 bg-white focus-within:border-sky-500">
      <div onMouseDown={(event) => event.preventDefault()} role="toolbar" aria-label="Định dạng truyện" className="flex flex-wrap items-center gap-2 p-2 border-b bg-slate-50">
        <button type="button" disabled={disabled} aria-label="In đậm" aria-pressed={editor.isActive("bold")} onClick={() => editor.chain().focus().toggleBold().run()} className="border px-3 py-1 font-bold">B</button>
        <button type="button" disabled={disabled} aria-label="In nghiêng" aria-pressed={editor.isActive("italic")} onClick={() => editor.chain().focus().toggleItalic().run()} className="border px-3 py-1 italic">I</button>
        <button type="button" disabled={disabled} onClick={() => editor.chain().focus().insertContent([{ type: "paragraph", content: [{ type: "text", text: "***" }] }, { type: "paragraph" }]).run()} className="border px-3 py-1">Phân cảnh</button>
        <button type="button" disabled={disabled || !editor.can().undo()} onClick={() => editor.chain().focus().undo().run()} className="border px-3 py-1 disabled:opacity-40">Hoàn tác</button>
        <button type="button" disabled={disabled || !editor.can().redo()} onClick={() => editor.chain().focus().redo().run()} className="border px-3 py-1 disabled:opacity-40">Làm lại</button>
        <span aria-live="polite" className={`ml-auto text-sm ${count > MAX_CHAPTER_WORDS ? "text-rose-600" : count >= 2700 ? "text-amber-700" : "text-slate-500"}`}>
          {count.toLocaleString("vi-VN")} / 3.000 chữ{count > MAX_CHAPTER_WORDS && " — Vượt giới hạn, cần giảm trước khi lưu hoặc gửi"}
        </span>
      </div>
      <EditorContent editor={editor} className="p-5 sm:p-6" />
    </div>
  );
}
