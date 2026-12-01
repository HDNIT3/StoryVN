"use client";

import Link from "next/link";
import { BrandMark } from "./BrandMark";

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
  return (
    <footer className="story-footer">
      <div className="story-footer-art" aria-hidden="true" />
      <div className="story-footer-inner">
        <div className="story-footer-grid">
          <div className="story-footer-brand">
            <BrandMark tagline="Tiểu thuyết trực tuyến" />
            <p>
              StoryVN là nền tảng đọc truyện chữ, truyện dịch online miễn phí chất lượng cao với hàng ngàn bộ truyện tiên hiệp, huyền huyễn, đô thị được cập nhật liên tục mỗi ngày.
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
          <p>Phát triển bởi nhóm sinh viên SPKT (HCMUTE)</p>
        </div>
        <p className="story-footer-disclaimer">
          Lưu ý: Đây là website đồ án phục vụ mục đích học tập, không có giá trị thương mại.
        </p>
      </div>
    </footer>
  );
}

export default Footer;
