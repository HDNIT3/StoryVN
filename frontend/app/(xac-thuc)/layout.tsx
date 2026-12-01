import React from "react";
import { GoogleOAuthProvider } from "@react-oauth/google";
import { PageBanner } from "@/components/layout/PageBanner";

const GOOGLE_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || "";

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <GoogleOAuthProvider clientId={GOOGLE_CLIENT_ID}>
      <div className="story-shell story-auth w-full text-zinc-900 antialiased">
        <PageBanner />
        {children}
      </div>
    </GoogleOAuthProvider>
  );
}
