import "server-only";
import { PostgrestClient } from "@supabase/postgrest-js";
import { publicEnv } from "@/lib/env";
import type { Database } from "@/lib/database.types";

/**
 * Service-role database client for payment callbacks (capture, webhook events, gateway refunds), the instant tutor and
 * the signed operations clock (lib/ops).
 * It bypasses RLS, so it is never handed to a page and never used with anything the browser chose
 * without first checking it with the gateway. Returns null when SUPABASE_SECRET_KEY is not set.
 */
export function serviceDb(): PostgrestClient<Database> | null {
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key || key.length < 20) return null;
  return new PostgrestClient<Database>(`${publicEnv.NEXT_PUBLIC_SUPABASE_URL}/rest/v1`, {
    headers: { apikey: key, ...(key.startsWith("eyJ") ? { Authorization: `Bearer ${key}` } : {}) },
  });
}
