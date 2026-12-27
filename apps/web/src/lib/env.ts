import { z } from "zod";
import { CF_TOKEN_RE, GOOGLE_TAG_RE, META_PIXEL_RE } from "@/lib/tracking-ids";

// Optional ids (docs/marketing-tracking.md). Unset, empty or badly shaped all mean "off", so a typo in Vercel can
// neither break the build nor put anything unexpected into a script tag.
const optionalId = (shape: RegExp) => z.string().trim().regex(shape).optional().catch(undefined);

// Public env is inlined at build time, so reference each key explicitly.
const publicSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(20),
  NEXT_PUBLIC_SITE_URL: z.url().default("http://localhost:3000"),
  /** Cloudflare Web Analytics site token. Counts visits without cookies. */
  NEXT_PUBLIC_CF_ANALYTICS_TOKEN: optionalId(CF_TOKEN_RE),
  /** Google tag id (G-... or AW-...). Loads only after a visitor allows advertising cookies. */
  NEXT_PUBLIC_GOOGLE_TAG_ID: optionalId(GOOGLE_TAG_RE),
  /** Meta Pixel id. Loads only after a visitor allows advertising cookies. */
  NEXT_PUBLIC_META_PIXEL_ID: optionalId(META_PIXEL_RE),
});

export const publicEnv = publicSchema.parse({
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
  NEXT_PUBLIC_CF_ANALYTICS_TOKEN: process.env.NEXT_PUBLIC_CF_ANALYTICS_TOKEN,
  NEXT_PUBLIC_GOOGLE_TAG_ID: process.env.NEXT_PUBLIC_GOOGLE_TAG_ID,
  NEXT_PUBLIC_META_PIXEL_ID: process.env.NEXT_PUBLIC_META_PIXEL_ID,
});
