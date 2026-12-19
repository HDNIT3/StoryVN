"use client";
import { StoryCover } from "@/components/ui/StoryCover";
import Image from "next/image";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useActiveCoinPackages } from "@/features/coin-packages/queries/useCoinPackageQueries";
import { discoveryService } from "@/features/stories/services/discovery.service";
import type { RoyaltyPolicy } from "@/features/withdrawals/types";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/context/AuthContext";
import vipArt from "@/public/image/banners/vip-coins.webp";
import royaltyArt from "@/public/image/banners/author-royalties.webp";
import { ShowcaseHeading } from "./HomeShowcase";

const number = new Intl.NumberFormat("vi-VN");
const currency = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" });

function coinPackageEmptyMessage(isPending: boolean, isError: boolean) { return (isPending ? "Đang tải gói nạp…" : isError ? "Chưa tải được gói nạp." : "Hiện chưa có gói nạp đang mở."); }

export function HomeOffers() {
  const { user } = useAuth();
  const packagesQuery = useActiveCoinPackages();
  const rankingsQuery = useQuery({
    queryKey: ["stories", "rankings", "revenue", "all", "recent", "", 1],
    queryFn: async () => (await discoveryService.rankings("revenue", "all")).data,
    staleTime: 60_000,
    retry: 1,
  });
  const policyQuery = useQuery({
    queryKey: ["withdrawals", "royalty-policy"],
    queryFn: async () => (await api.get<{ data: RoyaltyPolicy }>("/withdrawals/royalty-policy")).data,
    staleTime: 60_000,
    retry: 1,
  });

  const packages = [...(packagesQuery.data ?? [])]
    .sort((a, b) => Number(b.isFeatured) - Number(a.isFeatured))
    .slice(0, 3);
  const rankedStories = rankingsQuery.data?.items.filter((story) => story.metricValue > 0).slice(0, 3) ?? [];
  const policy = policyQuery.data;
  const exampleCoins = 3000;
  const examplePayout = policy ? Math.floor(exampleCoins * policy.exchangeRate * policy.payoutPercent / 100) : 0;

  return (
    <div className="story-home-offers">
      <section className="story-offer" aria-labelledby="home-vip-title">
        <ShowcaseHeading headingId="home-vip-title" title="Nạp Xu để đọc chương VIP" icon="book" />
        <p className="story-section-description">Mở khóa chương yêu thích bằng Xu. Thanh toán một lần, đọc lại bất cứ lúc nào.</p>
        <div className="story-panel story-offer-vip">
          <div className="story-offer-art story-offer-vip-art">
            <Image src={vipArt} alt="" fill placeholder="blur" sizes="(max-width: 767px) 100vw, (max-width: 1279px) 40vw, 480px" />
          </div>
          <div className="story-offer-vip-content">
            {packages.length > 0 ? (
              <ul className="story-offer-package-list">
                {packages.map((pkg) => (
                  <li key={pkg._id} className={pkg.isFeatured ? "story-offer-package-featured" : undefined}>
                    <div className="story-offer-package-name">
                      <span>{pkg.name}</span>
                      {pkg.isFeatured && <span className="story-offer-hot">Hot</span>}
                    </div>
                    <div className="story-offer-package-amount">
                      <Image src="/icon/coin.svg" alt="" width={20} height={20} />
                      <strong>{number.format(pkg.totalCoin)} Xu</strong>
                    </div>
                    <p className="story-offer-price">{currency.format(pkg.price)}</p>
                    {pkg.bonusCoin > 0 && <small>Đã gồm {number.format(pkg.bonusCoin)} Xu thưởng</small>}
                  </li>
                ))}
              </ul>
            ) : (
              <p role="status">
                {coinPackageEmptyMessage(packagesQuery.isPending, packagesQuery.isError)}
              </p>
            )}
            <Link className="story-cta" href="/nap-xu">
              Xem tất cả gói nạp <span aria-hidden="true">→</span>
            </Link>
          </div>
        </div>
      </section>

      <section className="story-offer" aria-labelledby="home-earnings-title">
        <ShowcaseHeading
          headingId="home-earnings-title"
          title="Doanh thu dành cho tác giả"
          icon="feather"
          href={user?.role === "AUTHOR" ? "/tac-gia/doanh-thu" : "/tac-gia/dang-ky"}
          linkText={user?.role === "AUTHOR" ? "Xem doanh thu của tôi" : "Đăng ký làm tác giả"}
        />
        <p className="story-section-description">Nhận nhuận bút khi độc giả dùng Xu mở khóa chương trả phí của bạn.</p>
        <div className="story-offer-earnings-grid">
          <div className="story-panel story-offer-royalty">
            <div className="story-offer-art story-offer-royalty-art">
              <Image
                src={royaltyArt}
                alt=""
                fill
                placeholder="blur"
                sizes="(max-width: 767px) 100vw, (max-width: 1279px) 48vw, 560px"
              />
              {policy && (
                <div className="story-offer-payout">
                  <strong>{number.format(policy.payoutPercent)}%</strong>
                  <span>Tỷ lệ tác giả thực nhận</span>
                </div>
              )}
            </div>
            <div className="story-offer-royalty-copy">
              <h3>Chính sách nhuận bút</h3>
              {policy ? (
                <>
                  <dl>
                    <div>
                      <dt>Tỷ giá quy đổi trước chia sẻ</dt>
                      <dd>{currency.format(policy.exchangeRate)} / Xu</dd>
                    </div>
                    <div>
                      <dt>Mức thực nhận tối thiểu để rút</dt>
                      <dd>{currency.format(policy.minimumAmount)}</dd>
                    </div>
                  </dl>
                  <p>Ví dụ, {number.format(exampleCoins)} Xu doanh thu tương ứng {currency.format(examplePayout)} thực nhận.</p>
                </>
              ) : (
                <p role="status">{policyQuery.isPending ? "Đang tải chính sách nhuận bút…" : "Chưa tải được chính sách nhuận bút."}</p>
              )}
            </div>
          </div>
          <div className="story-panel story-offer-ranking">
            <h3>Truyện có doanh thu cao</h3>
            <p>Tổng Xu từ các lượt mở khóa chương trả phí, tính trước khi chia nhuận bút.</p>
            {rankedStories.length > 0 ? (
              <ol>
                {rankedStories.map((story) => (
                  <li key={story._id}>
                    <Link className="story-ranking-row" href={`/truyen/${story.slug}`}>
                      <span className="story-rank-number" data-rank={story.rank}><span className="sr-only">Hạng </span>{story.rank}</span>
                      <span className="story-ranking-cover">
                        <StoryCover src={story.coverUrl} title={story.title} sizes={"44px"} fill={true} />
                      </span>
                      <span className="story-ranking-copy story-offer-story"><strong>{story.title}</strong><small>{story.author.name}</small></span>
                      <strong className="story-ranking-views">{number.format(story.metricValue)} Xu</strong>
                    </Link>
                  </li>
                ))}
              </ol>
            ) : (
              <p role="status">{rankingsQuery.isPending ? "Đang tải xếp hạng…" : rankingsQuery.isError ? "Chưa tải được xếp hạng." : "Chưa có truyện phát sinh doanh thu."}</p>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
