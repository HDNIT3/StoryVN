import Image, { type StaticImageData } from "next/image";
import type { ReactNode } from "react";

export function IllustratedPageBanner({
  headingId,
  label,
  title,
  description,
  image,
  children,
}: {
  headingId: string;
  label: string;
  title: string;
  description: string;
  image: StaticImageData;
  children?: ReactNode;
}) {
  return (
    <header className={`story-banner story-banner-illustrated${children ? " story-banner-with-stats" : ""}`} aria-labelledby={headingId}>
      <div className="story-banner-art">
        <Image src={image} alt="" fill preload placeholder="blur" sizes="(max-width: 1280px) 100vw, 1216px" className="object-cover object-right" />
      </div>
      <div className="story-banner-wash" />
      <div className="story-banner-content">
        <p className="story-banner-signature">{label}</p>
        <h1 id={headingId}>{title}</h1>
        <p className="story-banner-description">{description}</p>
      </div>
      {children}
    </header>
  );
}
