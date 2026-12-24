import "server-only";
import { publicEnv } from "@/lib/env";

/**
 * Agent team step R4, marketing (supabase/migrations/20261225130000_ops_r4_marketing.sql): the newsletter's public
 * functions and the Designer's previews. Typed here, on top of the generated types, until `supabase gen types` lists
 * them (then move them into database.types.ts).
 */

export type BrandPreview = {
  post_id: string;
  preview_path: string | null;
  /** The Designer's findings; [] = the card passed every check. */
  design_findings: string[] | null;
  previewed_at: string;
  /** False when the post was edited after the preview was drawn. */
  current: boolean;
};

type RpcError = { code?: string; message?: string };
type MarketingFunctions = {
  newsletter_subscribe: { args: { _email: string }; returns: null };
  newsletter_confirm: { args: { _token: string }; returns: boolean };
  newsletter_unsubscribe: { args: { _token: string }; returns: boolean };
  content_admin_brand_previews: { args: Record<string, never>; returns: BrandPreview[] };
};
type RpcClient = { rpc: (fn: string, args: object) => PromiseLike<{ data: unknown; error: RpcError | null }> };

/** Calls one of the functions above with its own argument and result types, on any Supabase client. */
export async function marketingRpc<K extends keyof MarketingFunctions>(
  client: unknown,
  fn: K,
  args: MarketingFunctions[K]["args"],
): Promise<{ data: MarketingFunctions[K]["returns"] | null; error: RpcError | null }> {
  const c = client as RpcClient;
  const { data, error } = await c.rpc(fn, args);
  return { data: (data ?? null) as MarketingFunctions[K]["returns"] | null, error };
}

const BUCKET = "brand-images";
const PREVIEW = /^previews\/[0-9a-f-]{36}\.jpg$/;

/**
 * A link to the Designer's preview of a post's card, valid for an hour. The files sit in the private image bucket;
 * signing needs SUPABASE_SECRET_KEY, which stays on the server. Callers must have checked the admin role first.
 * Null when the key isn't set or signing fails (the page then shows only its own SVG preview).
 */
export async function signedPreviewLink(path: string | null, seconds = 3600): Promise<string | null> {
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!path || !PREVIEW.test(path) || !key || key.length < 20) return null;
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
