"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { LIMITS, action, dbErrorMessage } from "@/lib/action";
import { createClient } from "@/lib/supabase/server";
import { upiSchema } from "@/lib/validation/referrals";

const AFFILIATE = ["affiliate"] as const;

export const savePayoutUpi = action({ schema: upiSchema, roles: AFFILIATE }, async ({ upi_id }) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_payout_upi", { _upi_id: upi_id });
  if (error) return { status: "error", message: dbErrorMessage(error) };
  revalidatePath("/affiliate");
  return { status: "ok", message: "UPI ID saved" };
});

export const requestPayout = action({ schema: z.object({}), roles: AFFILIATE, rateLimit: LIMITS.money }, async () => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("request_payout");
  if (error) return { status: "error", message: dbErrorMessage(error) };
  revalidatePath("/affiliate");
  return { status: "ok", message: "Payout requested" };
});
