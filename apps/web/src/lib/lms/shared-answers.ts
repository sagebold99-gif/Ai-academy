import "server-only";
import { PostgrestClient } from "@supabase/postgrest-js";
import { publicEnv } from "@/lib/env";
import type { Database, SharedAnswer } from "@/lib/database.types";

/**
 * Reads a shared tutor answer by its link token (migration 20270101000000). Session-less (anon key) and never cached,
 * so a link stops working the moment its owner turns it off. Null for a bad, unknown or turned-off token, or when the
 * database doesn't have the migration yet.
 */
export async function getSharedAnswer(token: string): Promise<SharedAnswer | null> {
  if (!/^[0-9a-f]{64}$/.test(token)) return null;
  const key = publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const db = new PostgrestClient<Database>(`${publicEnv.NEXT_PUBLIC_SUPABASE_URL}/rest/v1`, {
    headers: { apikey: key, ...(key.startsWith("eyJ") ? { Authorization: `Bearer ${key}` } : {}) },
  });
  const { data, error } = await db.rpc("shared_answer_by_token", { _token: token });
  if (error || !Array.isArray(data)) return null;
  return (data[0] as SharedAnswer | undefined) ?? null;
}
