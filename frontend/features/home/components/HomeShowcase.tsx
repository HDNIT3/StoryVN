"use client";

import { useState, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { discoveryService } from "@/features/stories/services/discovery.service";
import {
  authorKeys,
  authorService,
  type AuthorListItem,
} from "@/features/author";
import type {
  FilteredStoryItem,
  RecentUpdatedStoryItem,
  SameGenreStoryItem,
  StoryViewTimeFrame,
} from "@/features/stories";

const compact = (value = 0) =>
  new Intl.NumberFormat("vi-VN", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);

function SectionIcon({
  kind,
}: {
  kind: "flower" | "trophy" | "feather" | "star" | "book";
}) {
  const paths = {
    flower: (
      <>
        <path d="M16 20C5 20 4 13 3 11c6-1 10 1 13 6 3-5 7-7 13-6-1 3-2 9-13 9Z" />
        <path d="M16 19C8 14 10 7 16 3c6 4 8 11 0 16Z" />
        <path d="M4 24h24M16 20v6" />
      </>
    ),
    trophy: (
      <>
        <path d="M9 4h14v8c0 7-14 7-14 0V4ZM16 18v7m-5 2h10M9 7H4v4c0 4 5 4 6 4m13-8h5v4c0 4-5 4-6 4" />
      </>
    ),
    feather: (
      <>
        <path d="M7 25C9 10 20 3 29 4c-2 10-9 18-20 18M4 28 24 9M10 17l8 1m-3-7 7 1" />
      </>
    ),
    star: (
      <path d="m16 3 4.1 8.4 9.2 1.3-6.7 6.5 1.6 9.2-8.2-4.3-8.2 4.3 1.6-9.2-6.7-6.5 9.2-1.3L16 3Z" />
    ),
    book: (
      <>
        <path d="M16 8C10 3 5 5 3 6v21c5-2 9-1 13 1 4-2 8-3 13-1V6c-2-1-7-3-13 2Zm0 0v20" />
        <path d="M7 10c2-1 4 0 5 1m-5 5c2-1 4 0 5 1m8-6c2-1 4-2 5-1m-5 7c2-1 4-2 5-1" />
      </>
    ),
  };
  return (
    <svg
      aria-hidden="true"
      width="29"
      height="29"
      viewBox="0 0 32 32"
      fill="#f3dfb0"
      stroke="#b58b45"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths[kind]}
    </svg>
  );
}

export function ShowcaseHeading({
  headingId,
  title,
  icon,
  href,
  linkText = "Xem tất cả",
  children,
}: {
  headingId?: string;
  title: string;
  icon: "flower" | "trophy" | "feather" | "star" | "book";
  href?: string;
  linkText?: string;
  children?: ReactNode;
}) {
  return (
    <div className="story-section-header">
      <div className="story-section-heading">
        <SectionIcon kind={icon} />
        <h2 id={headingId}>{title}</h2>
      </div>
      {href && (
        <Link href={href}>
          {linkText} <span aria-hidden="true"> →</span>
        </Link>
      )}
      {children}
    </div>
  );
}

export function FeaturedStory({
  stories,
  isLoading,
  personalized,
}: {
  stories: (SameGenreStoryItem & { description?: string })[];
  isLoading: boolean;
  personalized: boolean;
}) {
  const [index, setIndex] = useState(0);
  const story = stories[index % Math.max(stories.length, 1)];
  return (
    <section id="noi-bat" aria-label="Truyện nổi bật">
      <ShowcaseHeading
        title={personalized ? "Dành riêng cho bạn" : "Truyện nổi bật"}
        icon="flower"
      >
        {stories.length > 1 && (
          <div className="story-feature-controls">
            <button
              type="button"
              aria-label="Truyện trước"
              onClick={() =>
                setIndex(
                  (current) => (current - 1 + stories.length) % stories.length,
                )
              }
            >
              ‹
            </button>
            <button
              type="button"
              aria-label="Truyện tiếp theo"
              onClick={() =>
                setIndex((current) => (current + 1) % stories.length)
              }
            >
              ›
            </button>
          </div>
        )}
      </ShowcaseHeading>
      {isLoading ? (
        <div
          className="story-skeleton"
          role="status"
          aria-label="Đang tải truyện nổi bật"
        />
      ) : !story ? (
        <div className="story-panel story-empty">
          Những câu chuyện mới đang được chuẩn bị.
          <br />
          <Link href="/truyen">Khám phá thư viện truyện</Link>
        </div>
      ) : (
        <article className="story-panel story-feature">
          <Link
            href={`/truyen/${story.slug}`}
            className="story-feature-cover"
            aria-label={`Xem truyện ${story.title}`}
          >
            <Image
              src={story.coverUrl || "/image/banners/spring-romance.webp"}
              alt={`Bìa truyện ${story.title}`}
              fill
              sizes="(max-width: 767px) 40vw, 300px"
              className="object-cover"
            />
          </Link>
          <div className="story-feature-body">
            <Link href={`/truyen/${story.slug}`}>
              <h3>{story.title}</h3>
            </Link>
            <div className="story-tags">
              {story.genres?.slice(0, 3).map((genre) => (
                <span key={genre._id}>{genre.name}</span>
              ))}
            </div>
            <p className="story-feature-description">
              {story.description?.replace(/<[^>]*>/g, "") ||
                `Khám phá câu chuyện của ${story.author.name} và bước vào một thế giới đầy những điều bất ngờ.`}
            </p>
            <div className="story-feature-meta">
              <span>▤ {compact(story.stats.chapterCount)} chương</span>
              <span>◉ {compact(story.stats.viewCount)} lượt đọc</span>
              <span>☆ {story.stats.ratingAverage?.toFixed(1) || "0.0"}</span>
            </div>
            <Link href={`/truyen/${story.slug}`} className="story-cta">
              Đọc ngay <span aria-hidden="true">→</span>
            </Link>
          </div>
        </article>
      )}
    </section>
  );
}

export function HomeRanking() {
  const [timeFrame, setTimeFrame] = useState<StoryViewTimeFrame>("week");
  const { data, isPending, isError, refetch, isFetching } = useQuery({
    queryKey: ["home", "rankings", timeFrame],
    queryFn: async () =>
      (await discoveryService.rankings("views", timeFrame)).data,
    staleTime: 60_000,
  });
  return (
    <section aria-label="Bảng xếp hạng mới nhất">
      <ShowcaseHeading title="Bảng xếp hạng mới nhất" icon="trophy" />
      <div className="story-panel story-ranking">
        <div className="story-ranking-tabs" aria-label="Thời gian xếp hạng">
          {(
            [
              ["week", "Tuần này"],
              ["month", "Tháng này"],
              ["all", "Tất cả"],
            ] as const
          ).map(([value, label]) => (
            <button
              type="button"
              key={value}
              aria-pressed={timeFrame === value}
              onClick={() => setTimeFrame(value)}
            >
              {label}
            </button>
          ))}
        </div>
        {isPending ? (
          <div
            className="story-skeleton"
            role="status"
            aria-label="Đang tải bảng xếp hạng"
          />
        ) : isError ? (
          <div className="story-empty">
            <p>Chưa tải được bảng xếp hạng.</p>
            <button
              className="mt-2 text-sky-700 underline"
              disabled={isFetching}
              onClick={() => void refetch()}
            >
              Thử lại
            </button>
          </div>
        ) : !data?.items.length ? (
          <p className="story-empty">
            Chưa có lượt đọc trong khoảng thời gian này.
          </p>
        ) : (
          data.items.slice(0, 5).map((story, position) => (
            <Link
              key={story._id}
              href={`/truyen/${story.slug}`}
              className="story-ranking-row"
            >
              <span className="story-rank-number" data-rank={position + 1}>
                {position + 1}
              </span>
              <span className="story-ranking-cover">
                <Image
                  src={story.coverUrl || "/image/banners/jade-landscape.webp"}
                  alt=""
                  fill
                  sizes="38px"
                />
              </span>
              <div className="story-ranking-copy">
                <h3>{story.title}</h3>
                <p>
                  {story.genres
                    ?.slice(0, 2)
                    .map((genre) => genre.name)
                    .join(" · ") || story.author.name}
                </p>
              </div>
              <span className="story-ranking-views">
                {compact(story.metricValue)}
              </span>
            </Link>
          ))
        )}
        <Link
          className="mt-2 block text-right text-[10px] text-sky-700"
          href="/bang-xep-hang"
        >
          Xem bảng xếp hạng <span aria-hidden="true">→</span>
        </Link>
      </div>
    </section>
  );
}

export function FeaturedAuthors({
  initialAuthors,
}: {
  initialAuthors?: AuthorListItem[];
}) {
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: authorKeys.list({ limit: 8, sortBy: "featured" }),
    queryFn: async () =>
      (await authorService.getAuthorsList({ limit: 8, sortBy: "featured" }))
        .data,
    initialData: initialAuthors
      ? {
          items: initialAuthors,
          pagination: {
            page: 1,
            limit: 8,
            totalItems: initialAuthors.length,
            totalPages: 1,
            hasNextPage: false,
            hasPrevPage: false,
          },
        }
      : undefined,
  });
  return (
    <section id="tac-gia-noi-bat" aria-label="Tác giả nổi bật">
      <ShowcaseHeading
        title="Tác giả nổi bật"
        icon="feather"
        href="/tac-gia"
        linkText="Xem tất cả tác giả"
      />
      {isPending ? (
        <div className="story-authors">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="story-skeleton !min-h-24" />
          ))}
        </div>
      ) : isError ? (
        <div className="story-panel story-empty">
          Chưa tải được danh sách tác giả.{" "}
          <button
            className="text-sky-700 underline"
            onClick={() => void refetch()}
          >
            Thử lại
          </button>
        </div>
      ) : !data?.items.length ? (
        <p className="story-panel story-empty">
          Những cây bút mới sẽ sớm xuất hiện tại đây.
        </p>
      ) : (
        <div className="story-authors">
          {data.items.slice(0, 4).map((author) => (
            <Link
              key={author._id}
              href={`/tac-gia/${author.slug}`}
              className="story-panel story-author-card"
            >
              <div className="story-author-avatar">
                <Image
                  src={author.avatarUrl || "/image/default-avatar.svg"}
                  alt=""
                  fill
                  sizes="65px"
                />
              </div>
              <div className="story-author-info">
                <h3>{author.penName || author.displayName}</h3>
                <p>
                  {author.storyCount} tác phẩm · {compact(author.followerCount)}{" "}
                  theo dõi
                </p>
                <span>Ghé thăm tác giả</span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}

export function HomeBooks({
  stories,
  isLoading,
  isError,
  onRetry,
}: {
  stories: FilteredStoryItem[];
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
}) {
  const visibleCount = 8;
  return (
    <section id="truyen-moi-nhat" aria-label="Truyện mới lên kệ">
      <ShowcaseHeading
        title="Truyện mới lên kệ"
        icon="star"
        href="/truyen?sortBy=published"
        linkText="Khám phá thêm"
      />
      <p className="story-section-description">
        Thêm một câu chuyện, thêm một thế giới để yêu.
      </p>
      {isLoading ? (
        <div className="story-book-grid">
          {Array.from({ length: visibleCount }, (_, i) => (
            <div key={i} className="story-skeleton !min-h-60" />
          ))}
        </div>
      ) : isError ? (
        <div className="story-panel story-empty">
          Chưa tải được truyện mới.{" "}
          <button className="text-sky-700 underline" onClick={onRetry}>
            Thử lại
          </button>
        </div>
      ) : !stories.length ? (
        <p className="story-panel story-empty">
          Chưa có truyện mới được xuất bản.
        </p>
      ) : (
        <div className="story-book-grid">
          {stories.slice(0, visibleCount).map((story) => (
            <Link
              key={story._id}
              href={`/truyen/${story.slug}`}
              className="story-panel story-book-card"
            >
              <div className="story-book-cover">
                <Image
                  src={story.coverUrl || "/image/banners/jade-landscape.webp"}
                  alt={`Bìa truyện ${story.title}`}
                  fill
                  sizes="(max-width: 479px) 45vw, (max-width: 1023px) 23vw, 180px"
                />
                <span className="story-book-label">Mới lên kệ</span>
              </div>
              <div className="story-book-info">
                <h3>{story.title}</h3>
                <div className="story-tags">
                  {story.genres?.slice(0, 2).map((genre) => (
                    <span key={genre._id}>{genre.name}</span>
                  ))}
                </div>
                <div className="story-book-stats">
                  <span>◉ {compact(story.stats.viewCount)}</span>
                  <span>
                    ☆ {story.stats.ratingAverage?.toFixed(1) || "0.0"}
                  </span>
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}

function updatedLabel(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  // A fixed locale and timezone keeps server and browser markup identical.
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(date);
}

export function LatestChapters({
  stories,
  isLoading,
  isError,
  onRetry,
}: {
  stories: RecentUpdatedStoryItem[];
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
}) {
  return (
    <section id="moi-cap-nhat" aria-label="Chương mới nhất">
      <ShowcaseHeading
        title="Chương mới nhất"
        icon="book"
        href="/truyen?sortBy=updated"
      />
      {isLoading ? (
        <div
          className="story-skeleton"
          role="status"
          aria-label="Đang tải chương mới"
        />
      ) : isError ? (
        <div className="story-panel story-empty">
          Chưa tải được chương mới.{" "}
          <button className="text-sky-700 underline" onClick={onRetry}>
            Thử lại
          </button>
        </div>
      ) : !stories.length ? (
        <p className="story-panel story-empty">Chưa có chương mới cập nhật.</p>
      ) : (
        <div className="story-panel story-chapter-list">
          {stories.slice(0, 6).map((story, i) => (
            <Link
              key={story._id}
              href={
                story.latestChapterNumber
                  ? `/truyen/${story.slug}/chuong/${story.latestChapterNumber}`
                  : `/truyen/${story.slug}`
              }
              className="story-chapter-row"
            >
              <span aria-hidden="true">{i + 1}</span>
              <div className="story-chapter-copy">
                <h3>{story.title}</h3>
                <p>{story.latestChapter || "Chờ chương mới"}</p>
              </div>
              <time className="story-chapter-time" dateTime={story.updatedAt}>
                {updatedLabel(story.updatedAt)}
              </time>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
