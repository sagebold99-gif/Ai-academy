import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { headers } from "next/headers";
import { publicEnv } from "@/lib/env";
import { clientIp } from "@/lib/limits";
import { serviceDb } from "@/lib/supabase/service";
import { istDay, parseActiveCampaign, type ActiveCampaign, type AdminCampaign, type CampaignOccasion } from "@/lib/campaign-format";
import { visitorKey } from "@/lib/campaign-visitor";

/**
 * Occasion campaigns (supabase/migrations/20270102000000_sales_campaigns.sql, docs/automation/campaigns.md): a 5 to 10
 * percent discount on course fees for at most 7 days. The discount is an ordinary coupon, so prices, GST and orders
 * stay in the database; this file only reads which campaign is on and counts who saw it.
 *
 * The website deploys before that migration reaches a database, so every call here fails soft: a missing function or
 * any error reads as "no campaign", and nothing here throws. The functions are typed here, on top of the generated
 * types, until `supabase gen types` lists them (then move them into database.types.ts), as in src/lib/marketing.ts.
 */

type RpcError = { code?: string; message?: string };
type CampaignFunctions = {
  active_campaign: { args: Record<string, never>; returns: ActiveCampaign[] };
  campaign_track: {
    args: { _campaign: string; _kind: "view" | "checkout"; _visitor: string; _course: string | null };
    returns: boolean;
  };
  admin_campaigns: { args: Record<string, never>; returns: AdminCampaign[] };
  admin_campaign_save: { args: { _id: string; _percent: number; _starts_on: string; _ends_on: string }; returns: null };
  admin_campaign_stop: { args: { _id: string }; returns: null };
  admin_campaign_occasions: { args: Record<string, never>; returns: CampaignOccasion[] };
  admin_campaign_occasion_save: {
    args: {
      _id: string | null; _name: string; _starts_on: string; _ends_on: string; _percent: number; _note: string | null;
      _is_active: boolean;
    };
    returns: string;
  };
  admin_campaign_occasion_delete: { args: { _id: string }; returns: null };
  newsletter_subscribe_offers: { args: { _email: string; _offers: boolean }; returns: null };
};
type RpcClient = { rpc: (fn: string, args: object) => PromiseLike<{ data: unknown; error: RpcError | null }> };

/**
 * Calls one of the functions above with its own argument and result types, on any Supabase client. Never throws: a
 * call that can't be made at all comes back as an error with the code "unreachable".
 */
export async function campaignRpc<K extends keyof CampaignFunctions>(
  client: unknown,
  fn: K,
  args: CampaignFunctions[K]["args"],
): Promise<{ data: CampaignFunctions[K]["returns"] | null; error: RpcError | null }> {
  try {
    const { data, error } = await (client as RpcClient).rpc(fn, args);
    return { data: (data ?? null) as CampaignFunctions[K]["returns"] | null, error };
  } catch {
    return { data: null, error: { code: "unreachable" } };
  }
}

/** True when the database doesn't have the function yet (PostgREST PGRST202, Postgres 42883): the migration isn't applied. */
export const isMissingFunction = (error: RpcError | null): boolean => error?.code === "PGRST202" || error?.code === "42883";

/** Dropped by Admin > Campaigns when a campaign is stopped, so the strip leaves the site at once. */
export const CAMPAIGN_TAG = "campaign";

/**
 * The campaign that is on right now, or null. Never throws.
 *
 * Session-less and shared by every visitor, like the course catalog: it reads no cookies, so the pages that show the
 * offer strip stay prerendered. The answer is kept for five minutes ("use cache", as this app runs with
 * cacheComponents), which is also how long the strip can take to appear after a campaign starts. The end is checked
 * again in the browser (components/campaign-strip.tsx) and by the database at checkout, so a strip that outlives its
 * campaign for a few minutes never gives a discount.
 */
export async function getActiveCampaign(): Promise<ActiveCampaign | null> {
  "use cache";
  cacheLife({ stale: 300, revalidate: 300, expire: 3600 });
  cacheTag(CAMPAIGN_TAG);
  try {
    // The same headers the browser client sends for a signed-out visitor.
    const key = publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    const res = await fetch(`${publicEnv.NEXT_PUBLIC_SUPABASE_URL.replace(/\/+$/, "")}/rest/v1/rpc/active_campaign`, {
      method: "POST",
      headers: {
        apikey: key,
        ...(key.startsWith("eyJ") ? { Authorization: `Bearer ${key}` } : {}),
        "content-type": "application/json",
        accept: "application/json",
      },
      body: "{}",
      signal: AbortSignal.timeout(3000),
    });
    // 404 until the migration is applied.
    if (!res.ok) return null;
    return parseActiveCampaign(await res.json(), Date.now());
  } catch {
    return null;
  }
}

/**
 * Counts that this visitor saw the offer ("view") or opened checkout with the campaign's code ("checkout"). One count
 * per visitor, day and kind; the database ignores a campaign that is not on. Stores a one-way key that changes every
 * day (lib/campaign-visitor.ts), never an address, a name or an account, and logs nothing. Silent on any failure:
 * counting must never break a page. Skipped when the server key isn't set.
 */
export async function trackCampaign(kind: "view" | "checkout", campaignId: string, courseId?: string | null): Promise<void> {
  try {
    const db = serviceDb();
    if (!db) return;
    const [ip, h] = await Promise.all([clientIp(), headers()]);
    const visitor = visitorKey({
      salt: process.env.RATE_LIMIT_SALT || process.env.SUPABASE_SECRET_KEY || "ai-academy",
      ip: ip ?? "unknown",
      userAgent: h.get("user-agent") ?? "",
      day: istDay(Date.now()),
    });
    await campaignRpc(db, "campaign_track", { _campaign: campaignId, _kind: kind, _visitor: visitor, _course: courseId ?? null });
  } catch {
    // ignore
  }
}
