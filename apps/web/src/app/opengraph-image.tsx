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
        <div style={{ fontSize: 36, opacity: 0.85 }}>shipaiacademy.com</div>
        <div style={{ fontSize: 88, fontWeight: 700, marginTop: 24 }}>{SITE_NAME}</div>
        <div style={{ fontSize: 44, marginTop: 24, opacity: 0.95 }}>Ship production AI, not notebooks.</div>
      </div>
    ),
    { ...size },
  );
}
