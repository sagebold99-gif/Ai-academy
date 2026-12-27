import "server-only";
import { presignGet } from "./presign";

/**
 * Course videos sit in the Cloudflare R2 bucket ai-academy-videos. Lessons store the file's address on the public
 * custom domain (videos.shipaiacademy.com/<key>). Learners never get that address any more: the player asks
 * /api/video/<lessonId>, which checks access and answers with a link that works for 10 minutes.
 *
 * Until the R2 read key is set (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY), the route falls back to the
 * public address, so nothing breaks before setup. Once the key works, turn the public domain off in R2
 * (docs/security-hardening.md), and paid videos can only be watched through signed links.
 */

export const VIDEO_LINK_SECONDS = 600;

/** The custom domain lessons point at. Only addresses on it are served through signed links. */
export function r2PublicHost(): string {
  return (process.env.R2_PUBLIC_HOST ?? "videos.shipaiacademy.com").trim().toLowerCase();
}

/** The object key for an address on the public video domain, or null for any other address. */
export function r2KeyFor(ref: string): string | null {
  let u: URL;
  try {
    u = new URL(ref);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.hostname.toLowerCase() !== r2PublicHost()) return null;
  const key = decodeURIComponent(u.pathname.replace(/^\/+/, ""));
  if (!key || key.includes("..") || /[\u0000-\u001f]/.test(key)) return null;
  return key;
}

type R2Config = { accountId: string; accessKeyId: string; secretAccessKey: string; bucket: string };

export function r2Config(): R2Config | null {
  const accountId = (process.env.R2_ACCOUNT_ID ?? "").trim();
  const accessKeyId = (process.env.R2_ACCESS_KEY_ID ?? "").trim();
  const secretAccessKey = (process.env.R2_SECRET_ACCESS_KEY ?? "").trim();
  const bucket = (process.env.R2_VIDEO_BUCKET ?? "ai-academy-videos").trim();
  if (!/^[0-9a-f]{32}$/.test(accountId) || accessKeyId.length < 16 || secretAccessKey.length < 32 || !bucket) return null;
  return { accountId, accessKeyId, secretAccessKey, bucket };
}

/** A GET link to one object that stops working after `seconds`. Null when the R2 key isn't set. */
export function signedR2Link(key: string, seconds = VIDEO_LINK_SECONDS, now = new Date()): string | null {
  const c = r2Config();
  if (!c) return null;
  return presignGet({
    host: `${c.accountId}.r2.cloudflarestorage.com`,
    path: `/${c.bucket}/${key}`,
    region: "auto",
    accessKeyId: c.accessKeyId,
    secretAccessKey: c.secretAccessKey,
    expiresSeconds: seconds,
    now,
  });
}
