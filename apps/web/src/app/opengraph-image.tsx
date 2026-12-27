import { OG_CONTENT_TYPE, OG_SIZE, siteOgImage } from "@/lib/og";
import { SITE_NAME, SITE_OG_ALT } from "@/lib/seo";

// Link preview for every page that doesn't set its own (LinkedIn, WhatsApp, X, Slack). The drawing is in src/lib/og.tsx.
export const alt = SITE_OG_ALT;
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default function Image() {
  return siteOgImage(SITE_NAME);
}
