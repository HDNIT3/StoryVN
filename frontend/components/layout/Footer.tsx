"use client";

import Link from "next/link";
import { BrandMark } from "./BrandMark";
import { useFooterConfig } from "@/features/system-config/queries/useSystemConfigQueries";

const columns = [
  {
    title: "Về StoryVN",
    links: [
      ["Khám phá truyện", "/truyen"],
      ["Bảng xếp hạng", "/bang-xep-hang"],
      ["Điều khoản sử dụng", "/dieu-khoan-dich-vu"],
      ["Chính sách bảo mật", "/chinh-sach-bao-mat"],
    ],
  },
  {
    title: "Hỗ trợ",
    links: [
      ["Trung tâm trợ giúp", "/ho-tro"],
      ["Báo lỗi & góp ý", "/ho-tro?tab=report"],
      ["Quy định bản quyền", "/ban-quyen"],
      ["Nạp Xu StoryVN", "/nap-xu"],
    ],
  },
  {
    title: "Dành cho tác giả",
    links: [
      ["Hướng dẫn đăng truyện", "/tac-gia/dang-ky"],
      ["Đăng ký trở thành tác giả", "/tac-gia/dang-ky"],
      ["Góc sáng tác", "/tac-gia/tong-quan"],
      ["Cộng đồng văn chương", "/dien-dan"],
    ],
  },
];

export function Footer() {
  const { data: config } = useFooterConfig();
  return (
    <footer className="story-footer">
      <div className="story-footer-art" aria-hidden="true" />
      <div className="story-footer-inner">
        <div className="story-footer-grid">
          <div className="story-footer-brand">
            <BrandMark
              tagline={config?.["footer.tagline"]?.trim() || "Tiểu thuyết trực tuyến"}
            />
            <p>
              {config?.["footer.description"]?.trim() ||
                "Một chốn dừng chân giữa những trang sách. Cùng đọc, cùng viết và sống trọn từng câu chuyện."}
            </p>
          </div>
          {columns.map((column) => (
            <div key={column.title}>
              <h4>{column.title}</h4>
              <ul>
                {column.links.map(([label, href]) => (
                  <li key={label}>
                    <Link href={href}>{label}</Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="story-footer-bottom">
          <p>
            © {new Date().getFullYear()} StoryVN. Bản quyền thuộc về tác giả và
            dịch giả.
          </p>
          <p>
            {config?.["footer.credit"]?.trim() ||
              "Kết nối những tâm hồn yêu truyện"}
          </p>
        </div>
        <p className="story-footer-disclaimer">
          {config?.["footer.disclaimer"]?.trim() ||
            "Website đồ án phục vụ mục đích học tập, không có giá trị thương mại."}
        </p>
      </div>
    </footer>
  );
}

export default Footer;
