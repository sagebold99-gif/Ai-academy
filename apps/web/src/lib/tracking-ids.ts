// The three optional ids that switch visit counting and ad tags on (docs/marketing-tracking.md). Unset or badly
// shaped = off. Each value ends up inside a script address or a script's settings, so only the exact shape the
// vendor issues is accepted: a typo or pasted markup can never reach the page. No imports: env.ts, the root layout
// and browser code all read from here.

/** Cloudflare Web Analytics site token: 32 hex characters. */
export const CF_TOKEN_RE = /^[0-9a-f]{32}$/;
/** A Google tag id: G-XXXXXXXXXX (Analytics 4) or AW-123456789 (Google Ads). */
export const GOOGLE_TAG_RE = /^(?:G-[A-Z0-9]{6,16}|AW-[0-9]{6,16})$/;
/** Meta Pixel id: digits only. */
export const META_PIXEL_RE = /^[0-9]{6,20}$/;

export type TrackingIds = { cfToken: string | null; googleTagId: string | null; metaPixelId: string | null };

function shaped(value: string | undefined, re: RegExp): string | null {
  const v = (value ?? "").trim();
  return re.test(v) ? v : null;
}

export function readTrackingIds(env: {
  NEXT_PUBLIC_CF_ANALYTICS_TOKEN?: string;
  NEXT_PUBLIC_GOOGLE_TAG_ID?: string;
  NEXT_PUBLIC_META_PIXEL_ID?: string;
}): TrackingIds {
  return {
    cfToken: shaped(env.NEXT_PUBLIC_CF_ANALYTICS_TOKEN, CF_TOKEN_RE),
    googleTagId: shaped(env.NEXT_PUBLIC_GOOGLE_TAG_ID, GOOGLE_TAG_RE),
    metaPixelId: shaped(env.NEXT_PUBLIC_META_PIXEL_ID, META_PIXEL_RE),
  };
}

/** Public env is inlined at build time, so each key is named in full here. */
export function trackingIds(): TrackingIds {
  return readTrackingIds({
    NEXT_PUBLIC_CF_ANALYTICS_TOKEN: process.env.NEXT_PUBLIC_CF_ANALYTICS_TOKEN,
    NEXT_PUBLIC_GOOGLE_TAG_ID: process.env.NEXT_PUBLIC_GOOGLE_TAG_ID,
    NEXT_PUBLIC_META_PIXEL_ID: process.env.NEXT_PUBLIC_META_PIXEL_ID,
  });
}

/** True when a Google or Meta id is set: the cookie notice and "Cookie choices" only exist then. */
export const hasAdIds = (ids: TrackingIds): boolean => Boolean(ids.googleTagId || ids.metaPixelId);
