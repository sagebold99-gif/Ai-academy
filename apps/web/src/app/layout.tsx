import type { Metadata } from "next";
import { Suspense } from "react";
import { Geist, Geist_Mono } from "next/font/google";
import { AdaLauncher } from "@/components/ada/ada-launcher";
import { ThemeProvider } from "@/components/theme";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  // Absolute base for canonical and social links, so every copy of the site (shipaiacademy.com, www, the old
  // ai-academy-prod.vercel.app address) tells search engines that shipaiacademy.com is the real one.
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000"),
  title: { default: "AI Academy", template: "%s · AI Academy" },
  description: "Learn applied AI engineering: courses, live classes, exams and verifiable certificates.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-IN" suppressHydrationWarning className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">
        <ThemeProvider>
          {children}
          {/* The launcher reads the URL, so it gets its own Suspense boundary on dynamic routes. */}
          <Suspense fallback={null}><AdaLauncher /></Suspense>
        </ThemeProvider>
      </body>
    </html>
  );
}
