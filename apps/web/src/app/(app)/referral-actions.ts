"use server";
import { cookies } from "next/headers";
import { getSessionUser } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { REF_COOKIE, referralCode } from "@/lib/validation/referrals";

/**
 * Attributes the signed-in user to the referral link they arrived with. The database decides whether it
 * counts (new account, not self, not already attributed); either way the cookie is removed so this runs once.
 */
export async function claimReferralFromCookie(): Promise<void> {
  const jar = await cookies();
  const raw = jar.get(REF_COOKIE)?.value;
  if (!raw) return;
  const user = await getSessionUser();
  if (!user) return;
  jar.delete(REF_COOKIE);
  const parsed = referralCode.safeParse(raw);
  if (!parsed.success) return;
  const supabase = await createClient();
  await supabase.rpc("claim_referral", { _code: parsed.data });
}
