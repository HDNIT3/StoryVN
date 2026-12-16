import Link from "next/link";

export function StoryRevisionHistoryPanel({ href }: { href: string }) {
  return (
    <Link
      href={href}
      title="Xem lại và khôi phục các bản sửa trước đó (tối đa 50 bản)"
      className="inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-2 text-xs sm:text-sm font-semibold text-zinc-700 hover:text-zinc-900 bg-white hover:bg-zinc-50 border border-zinc-200 rounded-md transition shadow-xs cursor-pointer"
    >
      <svg className="w-4 h-4 text-zinc-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
      </svg>
      <span>Lịch sử chỉnh sửa</span>
    </Link>
  );
}
