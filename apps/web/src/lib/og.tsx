import { ImageResponse } from "next/og";

/** Size and type of every link preview image the site draws (LinkedIn, WhatsApp, X, Slack). */
export const OG_SIZE = { width: 1200, height: 630 };
export const OG_CONTENT_TYPE = "image/png";

/** Type sizes for the big line: long course titles step down so they stay inside the picture. */
function headingSize(text: string): number {
  if (text.length <= 22) return 88;
  if (text.length <= 44) return 72;
  if (text.length <= 70) return 60;
  return 50;
}

/**
 * The shared look of the site's preview images: the Prompt Sail mark with a small label beside it, one big line
 * and one smaller line on the brand gradient. Used by app/opengraph-image.tsx (the site) and by
 * app/(site)/courses/[slug]/opengraph-image.tsx (one per course).
 */
export function brandOgImage({ label, heading, line }: { label: string; heading: string; line: string }) {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: "80px",
          background: "linear-gradient(135deg, #1e1b4b 0%, #4c1d95 55%, #86198f 100%)",
          color: "white",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 24 }}>
          {/* The Prompt Sail mark (see docs/brand.md), drawn inline because ImageResponse can't load public files here. */}
          <svg width="88" height="88" viewBox="0 0 64 64">
            <rect width="64" height="64" rx="14" fill="#4F46E5" />
            <g transform="translate(8.32 8.32) scale(0.74)" fill="none" strokeLinecap="round" strokeLinejoin="round">
              <path d="M19 10 L41 25.5 L19 41" stroke="#F4A51C" strokeWidth="7.5" />
              <path d="M9 47 H55 L49.5 55 H14.5 Z" fill="#fff" stroke="#fff" strokeWidth="2" />
            </g>
          </svg>
          <div style={{ fontSize: 36, opacity: 0.85 }}>{label}</div>
        </div>
        <div style={{ fontSize: headingSize(heading), fontWeight: 700, marginTop: 24, lineHeight: 1.1 }}>{heading}</div>
        <div style={{ fontSize: 44, marginTop: 24, opacity: 0.95 }}>{line}</div>
      </div>
    ),
    { ...OG_SIZE },
  );
}

/** The site-wide picture: the academy's name and its one-line promise. Also the fallback for a course that can't be read. */
export function siteOgImage(siteName: string) {
  return brandOgImage({ label: "shipaiacademy.com", heading: siteName, line: "Ship production AI, not notebooks." });
}
