import Image from "next/image";
import Link from "next/link";

export function BrandMark({ compact = false }: { compact?: boolean }) {
  return (
    <Link href="/" className="story-brand" aria-label="StoryVN — Trang chủ">
      <Image src="/image/story-book.svg" alt="" width={54} height={48} />
      <span>
        <span className="story-brand-name">StoryVN</span>
        {!compact && (
          <span className="story-brand-tagline">Nền tảng đọc truyện số 1</span>
        )}
      </span>
    </Link>
  );
}
