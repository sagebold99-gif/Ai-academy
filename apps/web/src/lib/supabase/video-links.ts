import "server-only";
import { publicEnv } from "@/lib/env";

const BUCKET = "content-videos";
const PATH = /^videos\/[0-9a-f-]{36}\/(video\.mp4|cover\.jpg)$/;

/**
 * A link that lets an admin watch a rendered video (or see its cover) for an hour. Files sit in a
 * private Storage bucket; signing needs SUPABASE_SECRET_KEY, which stays on the server. Callers must
 * have checked the admin role first. Returns null when the key isn't set or signing fails.
 */
export async function signedVideoLink(path: string | null, seconds = 3600): Promise<string | null> {
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!path || !PATH.test(path) || !key || key.length < 20) return null;
  const base = publicEnv.NEXT_PUBLIC_SUPABASE_URL.replace(/\/+$/, "");
  try {
    const res = await fetch(`${base}/storage/v1/object/sign/${BUCKET}/${path}`, {
      method: "POST",
      headers: {
        apikey: key,
        ...(key.startsWith("eyJ") ? { Authorization: `Bearer ${key}` } : {}),
        "content-type": "application/json",
      },
      body: JSON.stringify({ expiresIn: seconds }),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { signedURL?: string };
    if (!body.signedURL?.startsWith("/")) return null;
    return `${base}/storage/v1${body.signedURL}`;
  } catch {
    return null;
  }
}
