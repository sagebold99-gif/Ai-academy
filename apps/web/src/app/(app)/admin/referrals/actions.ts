"use server";
import { revalidatePath } from "next/cache";
import { action, dbErrorMessage } from "@/lib/action";
import { createClient } from "@/lib/supabase/server";
import { payoutDecisionSchema, referralCodeUpdateSchema, referralSettingsSchema } from "@/lib/validation/referrals";

const ADMIN = ["admin"] as const;

export const saveReferralSettings = action({ schema: referralSettingsSchema, roles: ADMIN }, async (v) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_save_referral_settings", {
    _commission_pct: v.commission_pct,
    _hold_days: v.hold_days,
    _attribution_days: v.attribution_days,
    _min_payout_paise: v.min_payout,
  });
  if (error) return { status: "error", message: dbErrorMessage(error) };
  revalidatePath("/admin/referrals");
  return { status: "ok", message: "Settings saved" };
});

export const updateReferralCode = action({ schema: referralCodeUpdateSchema, roles: ADMIN }, async (v) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_update_referral_code", {
    _affiliate_id: v.affiliateId,
    _is_active: v.is_active,
    _commission_pct: v.commission_pct,
  });
  if (error) return { status: "error", message: dbErrorMessage(error) };
  revalidatePath("/admin/referrals");
  return { status: "ok", message: "Saved" };
});

export const decidePayout = action({ schema: payoutDecisionSchema, roles: ADMIN }, async (v) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_decide_payout", {
    _payout_id: v.payoutId,
    _decision: v.decision,
    _reference: v.reference || null,
    _note: v.note || null,
  });
  if (error) return { status: "error", message: dbErrorMessage(error) };
  revalidatePath("/admin/referrals");
  return { status: "ok", message: v.decision === "approve" ? "Approved" : v.decision === "reject" ? "Rejected" : "Marked as paid" };
});
