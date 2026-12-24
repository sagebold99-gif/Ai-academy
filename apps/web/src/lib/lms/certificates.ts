import "server-only";
import { cache } from "react";
import { PostgrestClient } from "@supabase/postgrest-js";
import { publicEnv } from "@/lib/env";
import type { Database } from "@/lib/database.types";
import type { VerifiedCertificate } from "@/lib/lms/scoring";

/**
 * Public certificate check. Uses the anon key on purpose: verification must look the same to
 * everyone, and verify_certificate() only returns what is printed on the certificate itself.
 * Not cached across requests, so a revocation shows on the next visit. React cache() only shares one lookup between
 * the page, its metadata and its preview image within a single request.
 */
export const verifyCertificate = cache(async (code: string): Promise<VerifiedCertificate | null> => {
  const key = publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const db = new PostgrestClient<Database>(`${publicEnv.NEXT_PUBLIC_SUPABASE_URL}/rest/v1`, {
    headers: { apikey: key, ...(key.startsWith("eyJ") ? { Authorization: `Bearer ${key}` } : {}) },
  });
  const { data, error } = await db.rpc("verify_certificate", { _code: code });
  if (error || !data) return null;
  return data as unknown as VerifiedCertificate;
});
