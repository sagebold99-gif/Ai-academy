import { ImageResponse } from "next/og";
import { SITE_NAME } from "@/lib/seo";

// Link preview for every page that doesn't set its own (LinkedIn, WhatsApp, X, Slack).
export const alt = `${SITE_NAME}: applied AI engineering courses`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function Image() {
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
          <div style={{ fontSize: 36, opacity: 0.85 }}>shipaiacademy.com</div>
        </div>
        <div style={{ fontSize: 88, fontWeight: 700, marginTop: 24 }}>{SITE_NAME}</div>
        <div style={{ fontSize: 44, marginTop: 24, opacity: 0.95 }}>Ship production AI, not notebooks.</div>
      </div>
    ),
    { ...size },
  );
}
