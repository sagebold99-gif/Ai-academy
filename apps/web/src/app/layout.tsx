import type { Metadata } from "next";
import { Suspense } from "react";
import { Geist, Geist_Mono } from "next/font/google";
import { AdaLauncher } from "@/components/ada/ada-launcher";
import { CommandPalette } from "@/components/command-palette";
import { CookieNotice } from "@/components/consent/cookie-notice";
import { TagLoader } from "@/components/consent/tag-loader";
import { ThemeProvider } from "@/components/theme";
import "./globals.css";
import { publicEnv } from "@/lib/env";
import { SITE_NAME } from "@/lib/seo";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  // Absolute base for canonical and social links, so every copy of the site (shipaiacademy.com, www, the old
  // ai-academy-prod.vercel.app address) tells search engines that shipaiacademy.com is the real one.
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000"),
  title: { default: SITE_NAME, template: `%s · ${SITE_NAME}` },
  applicationName: SITE_NAME,
  description: "Learn applied AI engineering: courses, live classes, exams and verifiable certificates.",
  // Link previews. The image comes from app/opengraph-image.tsx unless a page sets its own.
  openGraph: { siteName: SITE_NAME, type: "website", locale: "en_IN" },
  twitter: { card: "summary_large_image" },
};

// Visit counting and ad tags (docs/marketing-tracking.md). All three ids are optional; unset = nothing is rendered.
const CF_TOKEN = publicEnv.NEXT_PUBLIC_CF_ANALYTICS_TOKEN ?? null;
const GOOGLE_TAG_ID = publicEnv.NEXT_PUBLIC_GOOGLE_TAG_ID ?? null;
const META_PIXEL_ID = publicEnv.NEXT_PUBLIC_META_PIXEL_ID ?? null;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-IN" suppressHydrationWarning className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">
        <ThemeProvider>
          {children}
          {/* The launcher reads the URL, so it gets its own Suspense boundary on dynamic routes. */}
          <Suspense fallback={null}><AdaLauncher /></Suspense>
          {/* Ctrl+K search; reads the URL too. */}
          <Suspense fallback={null}><CommandPalette /></Suspense>
          {(GOOGLE_TAG_ID || META_PIXEL_ID) && (
            <>
              {/* Asks before any advertising cookie; both read the URL, so each gets its own Suspense boundary. */}
              <Suspense fallback={null}><CookieNotice google={Boolean(GOOGLE_TAG_ID)} meta={Boolean(META_PIXEL_ID)} /></Suspense>
              {/* Adds Google's and Meta's scripts only after the visitor pressed Allow. */}
              <Suspense fallback={null}><TagLoader googleTagId={GOOGLE_TAG_ID} metaPixelId={META_PIXEL_ID} /></Suspense>
            </>
          )}
        </ThemeProvider>
        {/* Cloudflare Web Analytics: counts visits without cookies, so it needs no consent. Cloudflare's own snippet. */}
        {CF_TOKEN && (
          <script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon={JSON.stringify({ token: CF_TOKEN })} />
        )}
      </body>
    </html>
  );
}
