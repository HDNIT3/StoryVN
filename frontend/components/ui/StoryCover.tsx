"use client";

import { useState } from "react";
import Image from "next/image";

interface StoryCoverProps {
  src?: string | null;
  title: string;
  genre?: string;
  className?: string;
  sizes?: string;
  fill?: boolean;
  priority?: boolean;
}

function resolveCoverSource(src?: string | null): string | undefined {
  const value = src?.trim();
  if (!value) return undefined;
  if (value.startsWith("/") && !value.startsWith("//")) return value;
  try {
    const url = new URL(value);
    if (
      url.protocol === "https:" ||
      (url.protocol === "http:" &&
        ["localhost", "127.0.0.1"].includes(url.hostname))
    )
      return value;
  } catch {
    return undefined;
  }
  return undefined;
}

export function StoryCover({
  src,
  title,
  genre = "Truyện",
  className = "",
  sizes = "128px",
  fill = true,
  priority,
}: StoryCoverProps) {
  const value = resolveCoverSource(src);
  const [failed, setFailed] = useState<string>();
  const hasImage = Boolean(value) && value !== failed;
  return (
    <span
      data-story-cover
      data-cover-state={hasImage ? "image" : "placeholder"}
      className={`block overflow-hidden ${className || "w-full h-full"}`}
      style={
        fill ? { position: "absolute", inset: 0 } : { position: "relative" }
      }
    >
      {hasImage ? (
        <Image
          key={value}
          src={value!}
          alt={title}
          fill
          sizes={sizes}
          priority={priority}
          className="object-cover"
          onError={() => setFailed(value)}
        />
      ) : (
        <span
          role="img"
          aria-label={`Bìa tượng trưng: ${title}`}
          className="w-full h-full min-h-0 bg-linear-to-b from-sky-700 to-indigo-900 p-[8%] flex flex-col justify-between text-white select-none overflow-hidden"
        >
          <span className="text-[clamp(6px,.9vw,10px)] font-semibold uppercase bg-white/20 self-start px-1 py-0.5 rounded truncate max-w-full">
            {genre}
          </span>
          <span className="text-[clamp(7px,1.2vw,12px)] font-bold line-clamp-3 break-words text-center my-auto leading-tight drop-shadow-xs">
            {title}
          </span>
          <span className="text-[clamp(6px,.9vw,10px)] text-white/70 text-center border-t border-white/20 pt-1">
            Chưa có bìa
          </span>
        </span>
      )}
    </span>
  );
}
