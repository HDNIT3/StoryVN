"use client";

import Image from "next/image";
import { BrandMark } from "@/components/layout/BrandMark";

export interface AuthBrandPanelProps {
  title?: string;
  subtitle?: string;
}

export function AuthBrandPanel({
  title = "Đắm chìm trong thế giới tiểu thuyết bất tận",
  subtitle = "Khám phá hàng ngàn câu chuyện và tìm thấy thế giới của riêng bạn.",
}: AuthBrandPanelProps) {
  return (
    <div className="story-auth-panel">
      <Image
        src="/image/banners/blossom-portrait.webp"
        alt="Thiếu nữ giữa vườn hoa đào bên hồ"
        fill
        sizes="(max-width: 1280px) 45vw, 560px"
        className="object-cover"
      />
      <BrandMark />
      <div className="story-auth-panel-copy">
        <h2>{title}</h2>
        <p>{subtitle}</p>
      </div>
      <small>StoryVN · Nơi mỗi câu chuyện tìm được người đồng điệu</small>
    </div>
  );
}

export default AuthBrandPanel;
