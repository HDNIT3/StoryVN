import type { Metadata } from "next";
import {
  Be_Vietnam_Pro,
  Geist_Mono,
  Plus_Jakarta_Sans,
  Lora,
} from "next/font/google";
import "./globals.css";
import { ClientProviders } from "./providers";

const plusJakarta = Plus_Jakarta_Sans({
  weight: ["400", "500", "600", "700", "800"],
  subsets: ["latin", "vietnamese"],
  variable: "--font-plus-jakarta",
  display: "swap",
  preload: true,
});

const beVietnamPro = Be_Vietnam_Pro({
  weight: ["400", "600", "700"],
  subsets: ["latin", "vietnamese"],
  variable: "--font-be-vietnam-pro",
  display: "swap",
  preload: false,
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  display: "swap",
  preload: false,
});

const lora = Lora({
  subsets: ["latin", "vietnamese"],
  variable: "--font-story-serif",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_SITE_URL || "https://story-vn.vercel.app"
  ),
  title: "StoryVN — Web Đọc Truyện Online",
  description: "Nền tảng đọc truyện chữ, truyện dịch online mới nhất và hấp dẫn nhất",
  icons: {
    icon: "/image/story-book.svg",
    shortcut: "/image/story-book.svg",
    apple: "/icon/story-book.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="vi"
      className={`${plusJakarta.variable} ${beVietnamPro.variable} ${geistMono.variable} ${lora.variable} antialiased`}
    >
      <body className="min-h-screen flex flex-col font-sans">
        <ClientProviders>{children}</ClientProviders>
      </body>
    </html>
  );
}

