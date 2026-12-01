import Image from "next/image";
import Link from "next/link";
import homeArtwork from "@/public/image/banners/spring-romance.webp";

export function HomeBanner() {
  return (
    <section className="story-banner story-banner-home" aria-label="Chào mừng đến StoryVN">
      <Image
        src={homeArtwork}
        alt=""
        fill
        sizes="100vw"
        preload
        className="story-banner-home-art"
      />
      <div className="story-banner-wash" />
      <div className="story-banner-content">
        <p className="story-banner-signature">StoryVN</p>
        <h1>
          Đọc truyện hay
          <br />
          Sống cùng câu chuyện
        </h1>
        <p className="story-banner-description">
          Khám phá kho truyện phong phú, từ ngôn tình, cổ đại,
          <br className="hidden sm:block" /> huyền huyễn đến đam mỹ và nhiều
          thể loại hấp dẫn khác.
        </p>
        <div className="story-banner-actions">
          <Link href="/truyen" className="story-cta">
            <span aria-hidden="true">▤</span> Đọc truyện ngay
          </Link>
          <Link href="/tac-gia/tac-pham/them-moi" className="story-cta story-cta-outline">
            <span aria-hidden="true">✎</span> Viết truyện
          </Link>
        </div>
      </div>
    </section>
  );
}
