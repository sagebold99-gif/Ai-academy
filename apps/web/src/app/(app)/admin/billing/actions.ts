"use server";
import { revalidatePath } from "next/cache";
import { action, dbErrorMessage } from "@/lib/action";
import { createClient } from "@/lib/supabase/server";
import { billingSettingsSchema, couponSchema, manualPaymentSchema, refundSchema } from "@/lib/validation/billing";

const ADMIN = ["admin"] as const;

export const recordManualPayment = action({ schema: manualPaymentSchema, roles: ADMIN }, async (v) => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_record_manual_payment", { _order_id: v.orderId, _reference: v.reference });
  if (error) return { status: "error", message: dbErrorMessage(error) };
  revalidatePath("/admin/billing");
  return { status: "ok", message: `Paid. Invoice ${data} issued and the learner enrolled.` };
});

export const refundOrder = action({ schema: refundSchema, roles: ADMIN }, async (v) => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_refund_order", { _order_id: v.orderId, _reason: v.reason });
  if (error) return { status: "error", message: dbErrorMessage(error) };
  revalidatePath("/admin/billing");
  return { status: "ok", message: `Refund recorded. Credit note ${data}; access removed.` };
});

export const saveBillingSettings = action({ schema: billingSettingsSchema, roles: ADMIN }, async (v) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_save_billing_settings", {
    _seller_name: v.seller_name,
    _seller_gstin: v.seller_gstin,
    _seller_state_code: v.seller_state_code,
    _seller_address: v.seller_address,
    _gst_rate: v.gst_rate,
    _order_ttl_minutes: v.order_ttl_minutes,
  });
  if (error) return { status: "error", message: dbErrorMessage(error) };
  revalidatePath("/admin/billing");
  return { status: "ok", message: "Settings saved" };
});

export const saveCoupon = action({ schema: couponSchema, roles: ADMIN }, async (v) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_save_coupon", {
    _code: v.code,
    _kind: v.kind,
    _value: v.value,
    _course_id: v.course_id,
    _max_redemptions: v.max_redemptions,
    _valid_from: v.valid_from,
    _valid_until: v.valid_until,
    _is_active: v.is_active,
    _note: v.note,
  });
  if (error) return { status: "error", message: dbErrorMessage(error) };
  revalidatePath("/admin/billing");
  return { status: "ok", message: `Coupon ${v.code} saved` };
});
