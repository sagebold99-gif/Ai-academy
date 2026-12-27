import type { Metadata } from "next";
import { Suspense } from "react";
import { Geist, Geist_Mono } from "next/font/google";
import { AdaLauncher } from "@/components/ada/ada-launcher";
import { CommandPalette } from "@/components/command-palette";
import { ThemeProvider } from "@/components/theme";
import "./globals.css";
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
        </ThemeProvider>
      </body>
    </html>
  );
}
