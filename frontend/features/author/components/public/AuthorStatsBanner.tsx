import { IllustratedPageBanner } from "@/components/layout/IllustratedPageBanner";
import authorArt from "@/public/image/banners/author-spring.webp";

interface AuthorStatsBannerProps {
  stats?: {
    totalAuthors?: number;
    totalStories?: number;
    totalChapters?: number;
  };
  isLoading: boolean;
  formatNumber: (num?: number) => string;
}

export function AuthorStatsBanner({
  stats,
  isLoading,
  formatNumber,
}: AuthorStatsBannerProps) {
  const metrics = [
    { label: "Tác giả", detail: "đã đăng truyện", value: stats?.totalAuthors },
    { label: "Tác phẩm", detail: "trong thư viện", value: stats?.totalStories },
    { label: "Chương", detail: "đã xuất bản", value: stats?.totalChapters },
  ];

  return (
    <IllustratedPageBanner
      headingId="authors-heading"
      label="Cộng đồng sáng tác"
      title="Tác giả StoryVN"
      description="Gặp những người đứng sau các câu chuyện bạn yêu thích. Khám phá tác phẩm của họ và theo dõi những cây bút bạn muốn đọc tiếp."
      image={authorArt}
    >
      <dl aria-label="Thống kê cộng đồng tác giả" aria-busy={isLoading} className="story-banner-stats">
        {metrics.map(({ label, detail, value }) => (
          <div key={label} className="story-banner-stat">
            <dt>
              {label}
              <small>{detail}</small>
            </dt>
            <dd>{isLoading ? "…" : formatNumber(value)}</dd>
          </div>
        ))}
      </dl>
    </IllustratedPageBanner>
  );
}
