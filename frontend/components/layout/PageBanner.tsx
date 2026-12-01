"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";

const LANDSCAPE = "/image/banners/jade-landscape.webp";
const WRITING = "/image/banners/scholars-garden.webp";

const pages: Record<string, [string, string]> = {
  "/truyen": [
    "Một trang sách, vạn thế giới",
    "Tìm câu chuyện dành riêng cho bạn, từ tiên hiệp kỳ ảo đến những mối tình dịu dàng.",
  ],
  "/bang-xep-hang": [
    "Những câu chuyện được yêu thích",
    "Cùng khám phá những tác phẩm đang chạm đến trái tim cộng đồng độc giả.",
  ],
  "/tac-gia": [
    "Gặp gỡ những người viết nên thế giới",
    "Mỗi cây bút một sắc màu, mỗi câu chuyện một hành trình đáng nhớ.",
  ],
  "/dien-dan": [
    "Trà đã pha, cùng kể chuyện",
    "Một góc nhỏ để gặp gỡ, sẻ chia và tìm những người bạn cùng yêu trang sách.",
  ],
  "/nap-xu": [
    "Tiếp sức cho những câu chuyện hay",
    "Nạp Xu, mở khóa chương mới và đồng hành cùng tác giả bạn yêu thích.",
  ],
  "/ho-tro": [
    "StoryVN luôn lắng nghe bạn",
    "Tìm lời giải đáp, gửi góp ý và cùng chúng mình xây dựng một không gian đọc tốt hơn.",
  ],
  "/ho-so": [
    "Góc nhỏ của bạn",
    "Lưu giữ dấu ấn riêng và những hành trình qua từng trang truyện.",
  ],
  "/ho-so/chinh-sua": [
    "Viết thêm về chính mình",
    "Chăm chút hồ sơ để những người bạn cùng sở thích dễ dàng tìm thấy bạn.",
  ],
  "/tai-khoan/tu-truyen": [
    "Tủ sách của riêng bạn",
    "Những câu chuyện yêu thích luôn ở đây, chờ bạn trở lại.",
  ],
  "/tai-khoan/theo-doi": [
    "Những câu chuyện đang chờ bạn",
    "Theo bước tác giả và đón đọc chương mới từ những tác phẩm yêu thích.",
  ],
  "/tai-khoan/lich-su": [
    "Tiếp nối trang sách còn dang dở",
    "Trở về với những thế giới bạn đã ghé qua.",
  ],
  "/tai-khoan/lich-su-mua-chuong": [
    "Những trang sách đã mở",
    "Xem lại các chương bạn đã mở khóa trong hành trình đọc của mình.",
  ],
  "/tai-khoan/lich-su-thanh-toan": [
    "Hành trình đồng hành cùng tác giả",
    "Theo dõi và tra cứu các giao dịch của bạn tại StoryVN.",
  ],
  "/tai-khoan/bai-viet": [
    "Những điều bạn muốn kể",
    "Lưu giữ những bài viết và cuộc trò chuyện của bạn với cộng đồng.",
  ],
  "/theo-doi": [
    "Theo dấu câu chuyện yêu thích",
    "Mỗi chương mới là một cuộc hẹn với thế giới bạn yêu.",
  ],
  "/vi": [
    "Ví Xu của bạn",
    "Quản lý số dư và dành sự ủng hộ cho những tác phẩm bạn yêu thích.",
  ],
  "/tac-gia/dang-ky": [
    "Câu chuyện của bạn bắt đầu từ đây",
    "Trở thành tác giả StoryVN và mang thế giới trong bạn đến với độc giả.",
  ],
  "/tac-gia/tong-quan": [
    "Một ngày mới, một trang viết mới",
    "Chào mừng bạn trở lại góc sáng tác. Những câu chuyện vẫn đang chờ được kể.",
  ],
  "/tac-gia/tac-pham": [
    "Khu vườn những câu chuyện",
    "Chăm chút từng tác phẩm và đưa câu chuyện của bạn đến với độc giả.",
  ],
  "/tac-gia/chuong-truyen": [
    "Từng chương viết, từng dấu ấn",
    "Sắp xếp, biên tập và xuất bản những chương tiếp theo trong câu chuyện của bạn.",
  ],
  "/tac-gia/doanh-thu": [
    "Thành quả từ những trang viết",
    "Theo dõi thu nhập và sự ủng hộ mà độc giả dành cho tác phẩm của bạn.",
  ],
  "/ban-quyen": [
    "Trân trọng từng trang viết",
    "Bảo vệ sáng tạo và quyền lợi của những người làm nên câu chuyện.",
  ],
  "/dieu-khoan-dich-vu": [
    "Cùng xây dựng một cộng đồng đẹp",
    "Những điều cần biết khi đồng hành cùng StoryVN.",
  ],
  "/chinh-sach-bao-mat": [
    "An tâm trong từng trải nghiệm",
    "Tìm hiểu cách StoryVN bảo vệ thông tin và quyền riêng tư của bạn.",
  ],
  "/dang-nhap": [
    "Mừng bạn trở về",
    "Một tách trà, một trang sách, một thế giới đang chờ.",
  ],
  "/dang-ky": [
    "Hẹn bạn giữa những trang sách",
    "Gia nhập StoryVN và bắt đầu hành trình của riêng mình.",
  ],
  "/quen-mat-khau": [
    "Tìm lại lối về tủ sách",
    "Khôi phục tài khoản để tiếp tục những câu chuyện còn dang dở.",
  ],
  "/payments/vnpay-return": [
    "Cảm ơn bạn đã đồng hành",
    "Kiểm tra kết quả thanh toán và tiếp tục khám phá những câu chuyện hay.",
  ],
};

const management: Record<string, string> = {
  "quan-ly": "Góc quản trị StoryVN",
  truyen: "Quản lý tác phẩm",
  chuong: "Quản lý chương truyện",
  "nguoi-dung": "Cộng đồng độc giả",
  "duyet-tac-gia": "Chào đón những cây bút mới",
  "the-loai": "Thế giới thể loại",
  "the-tag": "Quản lý thẻ truyện",
  media: "Thư viện hình ảnh",
  "giao-dich": "Quản lý giao dịch",
  "rut-tien": "Quản lý rút tiền",
  "goi-nap": "Quản lý gói Xu",
  "danh-gia": "Lắng nghe độc giả",
  "binh-luan": "Quản lý bình luận",
  "dien-dan": "Quản lý diễn đàn",
  "bao-cao": "Báo cáo vi phạm",
  "ho-tro": "Chăm sóc cộng đồng",
  "cau-hinh": "Cấu hình hệ thống",
  "thong-ke-truyen": "Nhìn lại những trang viết",
};

const pagePaths = Object.keys(pages).sort((a, b) => b.length - a.length);

export function PageBanner({ embedded = false }: { embedded?: boolean }) {
  const pathname = usePathname();
  const isHome = pathname === "/";
  const isAdmin = pathname.startsWith("/quan-ly");
  const match = pagePaths.find(
    (path) => pathname === path || pathname.startsWith(`${path}/`),
  );
  let [title, description] = match
    ? pages[match]
    : [
        "Mỗi trang sách, một niềm vui",
        "Chào mừng bạn đến với thế giới câu chuyện của StoryVN.",
      ];
  if (pathname.startsWith("/truyen/") && !pathname.includes("/chuong/")) {
    title = "Bước vào một câu chuyện mới";
    description = "Chậm lại một chút, để những trang truyện đưa bạn đi xa.";
  }
  if (pathname.includes("/chuong/")) {
    title = "Thả mình giữa những trang sách";
    description = "Một khoảng lặng dành riêng cho bạn và câu chuyện.";
  }
  if (isAdmin) {
    title =
      management[pathname.split("/")[2] || "quan-ly"] || management["quan-ly"];
    description = "Chăm chút từng câu chuyện, kết nối từng độc giả.";
  }
  const isWriting =
    isAdmin ||
    pathname.startsWith("/dien-dan") ||
    pathname.startsWith("/tac-gia/") ||
    pathname.startsWith("/tai-khoan/bai-viet");

  return (
    <section
      className={`story-banner ${isHome ? "story-banner-home" : "story-banner-inner"} ${embedded ? "story-banner-embedded" : ""}`}
      aria-label={isHome ? "Chào mừng đến StoryVN" : title}
    >
      <Image
        src={
          isHome
            ? "/image/banners/spring-romance.webp"
            : isWriting
              ? WRITING
              : LANDSCAPE
        }
        alt=""
        fill
        sizes={embedded ? "(max-width: 1024px) 100vw, 80vw" : "100vw"}
        preload
        className="story-banner-image"
      />
      <div className="story-banner-wash" />
      <div className="story-banner-content">
        {isHome ? (
          <>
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
              <Link
                href="/tac-gia/tac-pham/them-moi"
                className="story-cta story-cta-outline"
              >
                <span aria-hidden="true">✎</span> Viết truyện
              </Link>
            </div>
          </>
        ) : (
          <>
            <Link href="/" className="story-banner-signature">
              StoryVN <span aria-hidden="true"> / </span>{" "}
              {isAdmin
                ? "Quản trị"
                : isWriting
                  ? "Góc văn chương"
                  : "Thế giới truyện"}
            </Link>
            <p className="story-banner-title">{title}</p>
            <p className="story-banner-description">{description}</p>
          </>
        )}
      </div>
    </section>
  );
}
