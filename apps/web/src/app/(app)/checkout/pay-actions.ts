"use server";
import { revalidatePath } from "next/cache";
import { LIMITS, action, dbErrorMessage } from "@/lib/action";
import type { Order } from "@/lib/lms/billing";
import { PhoneNeeded } from "@/lib/payments/cashfree";
import { activePaymentProvider } from "@/lib/payments/provider";
import { createClient } from "@/lib/supabase/server";
import { serviceDb } from "@/lib/supabase/service";
import { orderIdSchema, paymentReturnSchema } from "@/lib/validation/billing";

const NOT_ON = "Online payment isn't switched on yet.";

/** The buyer's own open order, read as the buyer (so nobody can pay into someone else's order). */
async function ownOpenOrder(orderId: string, userId: string): Promise<Order | null> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("get_order", { _order_id: orderId });
  const o = data as unknown as Order | null;
  return o && o.user_id === userId ? o : null;
}

/** Makes (or reuses) the gateway order and returns what the payment window needs. */
export const startPayment = action({ schema: orderIdSchema, rateLimit: LIMITS.money }, async (v, user) => {
  const provider = activePaymentProvider();
  const db = serviceDb();
  if (!provider || !db) return { status: "error", message: NOT_ON };
  const o = await ownOpenOrder(v.orderId, user!.id);
  if (!o) return { status: "error", message: "Order not found" };
  if (o.status !== "created" || o.expired) return { status: "error", message: "This order is closed. Start a new one from the course page." };
  if (o.provider_order_id && o.provider !== provider.id) return { status: "error", message: "This order is linked to another payment method." };
  // Cashfree needs the buyer's mobile number; it comes from their own profile, read as them.
  const supabase = await createClient();
  const { data: me } = await supabase.from("profiles").select("phone_e164").eq("id", user!.id).maybeSingle();
  let session;
  try {
    session = await provider.createCheckout(
      {
        orderId: o.id, totalPaise: o.total_paise, currency: "INR", courseTitle: o.course_title,
        buyerId: user!.id, buyerName: o.buyer_name, buyerEmail: o.buyer_email, buyerPhone: me?.phone_e164 ?? null,
      },
      o.provider_order_id,
    );
  } catch (err) {
    if (err instanceof PhoneNeeded) {
      return { status: "error", message: "Add your mobile number on your profile page, then pay. The payment page needs it." };
    }
    return { status: "error", message: "We couldn't reach the payment gateway. Please try again." };
  }
  if (!o.provider_order_id) {
    const { error } = await db.rpc("set_order_provider_ref", { _order_id: o.id, _provider: provider.id, _provider_order_id: session.providerOrderId });
    if (error) return { status: "error", message: dbErrorMessage(error) };
  }
  return { status: "ok", data: session.clientPayload };
});

/** Called after the payment window closes with a payment. The gateway is asked directly before the order is fulfilled. */
export const confirmPayment = action({ schema: paymentReturnSchema, rateLimit: LIMITS.money }, async (v, user) => {
  const provider = activePaymentProvider();
  const db = serviceDb();
  if (!provider || !db) return { status: "error", message: NOT_ON };
  const o = await ownOpenOrder(v.orderId, user!.id);
  if (!o) return { status: "error", message: "Order not found" };
  if (o.status === "paid") return { status: "ok", data: { slug: o.course_slug } };
  let paid;
  try {
    if (o.provider && o.provider !== provider.id) throw new Error("other gateway");
    paid = await provider.verifyReturn({
      order_id: o.id,
      razorpay_order_id: v.razorpay_order_id,
      razorpay_payment_id: v.razorpay_payment_id,
      razorpay_signature: v.razorpay_signature,
    });
  } catch {
    paid = null;
  }
  if (!paid || paid.orderId !== o.id) {
    return { status: "error", message: "We couldn't confirm this payment yet. If money left your account, this order updates by itself within a few minutes." };
  }
  const { error } = await db.rpc("capture_order_payment", {
    _order_id: o.id, _provider: provider.id, _payment_id: paid.paymentId, _amount_paise: paid.amountPaise,
  });
  if (error) return { status: "error", message: dbErrorMessage(error) };
  revalidatePath(`/dashboard/orders/${o.id}`);
  revalidatePath("/dashboard/orders");
  return { status: "ok", data: { slug: o.course_slug } };
});
