"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { LIMITS, action, dbErrorMessage } from "@/lib/action";
import { createClient } from "@/lib/supabase/server";
import { checkoutSchema, orderIdSchema } from "@/lib/validation/billing";

/** Creates (or reuses) the open order. A 100% coupon enrolls at once and goes straight to the course. */
export const placeOrder = action({ schema: checkoutSchema, rateLimit: LIMITS.money }, async (v) => {
  const supabase = await createClient();
  // The live cohort goes through create_order_tier (migration 20261226300000); self-paced keeps the original call.
  const { data, error } = v.tier === "cohort"
    ? await supabase.rpc("create_order_tier", { _course_id: v.courseId, _coupon_code: v.coupon, _tier: "cohort" })
    : await supabase.rpc("create_order", { _course_id: v.courseId, _coupon_code: v.coupon });
  if (error) return { status: "error", message: dbErrorMessage(error) };
  const res = data as { order_id: string; status: string };
  if (res.status === "paid") redirect(`/learn/${v.courseSlug}`);
  redirect(`/dashboard/orders/${res.order_id}`);
});

export const cancelOrder = action({ schema: orderIdSchema }, async (v) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_order", { _order_id: v.orderId });
  if (error) return { status: "error", message: dbErrorMessage(error) };
  revalidatePath("/dashboard/orders");
  revalidatePath(`/dashboard/orders/${v.orderId}`);
  return { status: "ok", message: "Order cancelled" };
});
