import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { publicEnv } from "@/lib/env";
import type { CheckoutOrder, CheckoutSession, PaymentProvider, VerifiedPayment, WebhookEvent } from "./provider";

/**
 * Razorpay adapter, TEST MODE ONLY. It refuses to switch on unless the key id starts with rzp_test_,
 * so live money can't move until a later change says so on purpose.
 *
 * Env (server-only, set in Vercel, never in the repo):
 *   RAZORPAY_KEY_ID          rzp_test_...   (also shown to the browser; it is public)
 *   RAZORPAY_KEY_SECRET      API secret     (signs the checkout return)
 *   RAZORPAY_WEBHOOK_SECRET  webhook secret (signs webhook bodies)
 */
const API = "https://api.razorpay.com/v1";

type Env = { keyId: string; keySecret: string; webhookSecret: string };

function env(): Env | null {
  const keyId = process.env.RAZORPAY_KEY_ID ?? "";
  const keySecret = process.env.RAZORPAY_KEY_SECRET ?? "";
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET ?? "";
  if (!keyId.startsWith("rzp_test_") || keySecret.length < 8 || webhookSecret.length < 8) return null;
  return { keyId, keySecret, webhookSecret };
}

/** Constant-time compare of two hex HMACs. */
export function safeEqualHex(a: string, b: string): boolean {
  if (!/^[0-9a-f]+$/i.test(a) || !/^[0-9a-f]+$/i.test(b) || a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}

export const hmacHex = (secret: string, message: string) => createHmac("sha256", secret).update(message).digest("hex");

/** Checkout return: HMAC-SHA256(order_id + "|" + payment_id) with the API secret. */
export function checkoutSignatureOk(orderId: string, paymentId: string, signature: string, secret: string): boolean {
  return safeEqualHex(hmacHex(secret, `${orderId}|${paymentId}`), signature);
}

/** Webhook: HMAC-SHA256 of the raw body with the webhook secret, in X-Razorpay-Signature. */
export function webhookSignatureOk(rawBody: string, signature: string, secret: string): boolean {
  return safeEqualHex(hmacHex(secret, rawBody), signature);
}

const RZP_ID = /^[a-z]+_[A-Za-z0-9]{6,40}$/;

async function api<T>(e: Env, path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      Authorization: `Basic ${Buffer.from(`${e.keyId}:${e.keySecret}`).toString("base64")}`,
      "Content-Type": "application/json",
      ...init?.headers,
    },
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Razorpay ${path.split("/")[1]} failed (${res.status})`);
  return (await res.json()) as T;
}

type RzpOrder = { id: string; amount: number; currency: string; receipt: string | null; status: string };
type RzpPayment = { id: string; order_id: string | null; amount: number; currency: string; status: string; amount_refunded?: number };
type RzpRefund = { id: string; payment_id: string; amount: number; status: string };

/**
 * Asks Razorpay, not the browser, what was paid. Returns the payment only when it is captured, in INR,
 * for a Razorpay order whose receipt is one of our order ids.
 */
async function confirmWithRazorpay(e: Env, paymentId: string, expectedRzpOrderId?: string): Promise<VerifiedPayment | null> {
  if (!RZP_ID.test(paymentId)) return null;
  const pay = await api<RzpPayment>(e, `/payments/${paymentId}`);
  if (pay.status !== "captured" || pay.currency !== "INR" || !pay.order_id) return null;
  if (expectedRzpOrderId && pay.order_id !== expectedRzpOrderId) return null;
  const order = await api<RzpOrder>(e, `/orders/${pay.order_id}`);
  if (!order.receipt || !/^[0-9a-f-]{36}$/.test(order.receipt)) return null;
  return { orderId: order.receipt, paymentId: pay.id, amountPaise: pay.amount };
}

export const razorpay: PaymentProvider = {
  id: "razorpay",
  label: "Razorpay (test mode)",
  testMode: true,
  isConfigured: () => env() !== null,

  async createCheckout(o: CheckoutOrder, existing?: string | null): Promise<CheckoutSession> {
    const e = env();
    if (!e) throw new Error("Razorpay is not configured");
    let rzpOrderId: string;
    if (existing) {
      if (!RZP_ID.test(existing)) throw new Error("Bad Razorpay order id");
      const order = await api<RzpOrder>(e, `/orders/${existing}`);
      if (order.receipt !== o.orderId || order.amount !== o.totalPaise) throw new Error("Razorpay order does not match");
      rzpOrderId = order.id;
    } else {
      const order = await api<RzpOrder>(e, "/orders", {
        method: "POST",
        body: JSON.stringify({
          amount: o.totalPaise,
          currency: "INR",
          receipt: o.orderId, // 36 characters; Razorpay allows 40
          payment_capture: true,
          notes: { order_id: o.orderId },
        }),
      });
      if (order.amount !== o.totalPaise || order.receipt !== o.orderId) throw new Error("Razorpay returned a different order");
      rzpOrderId = order.id;
    }
    const site = publicEnv.NEXT_PUBLIC_SITE_URL.replace(/\/+$/, "");
    return {
      provider: "razorpay",
      providerOrderId: rzpOrderId,
      clientPayload: {
        provider: "razorpay",
        key: e.keyId,
        order_id: rzpOrderId,
        amount: o.totalPaise,
        currency: "INR",
        name: "Ship AI Academy",
        // The Prompt Sail logo in Razorpay's checkout window; Razorpay wants an https address.
        ...(site.startsWith("https://") ? { image: `${site}/brand/prompt-sail-tile-256.png` } : {}),
        description: o.courseTitle.slice(0, 250),
        prefill_name: o.buyerName.slice(0, 100),
        prefill_email: o.buyerEmail,
      },
    };
  },

  async verifyReturn(p: Record<string, string>): Promise<VerifiedPayment | null> {
    const e = env();
    if (!e) return null;
    const { razorpay_order_id: rzpOrder = "", razorpay_payment_id: paymentId = "", razorpay_signature: sig = "" } = p;
    if (!RZP_ID.test(rzpOrder) || !checkoutSignatureOk(rzpOrder, paymentId, sig, e.keySecret)) return null;
    return confirmWithRazorpay(e, paymentId, rzpOrder);
  },

  async verifyWebhook(rawBody: string, headers: Headers): Promise<WebhookEvent | null> {
    const e = env();
    if (!e) return null;
    const sig = headers.get("x-razorpay-signature") ?? "";
    if (!webhookSignatureOk(rawBody, sig, e.webhookSecret)) return null;
    const eventId = headers.get("x-razorpay-event-id") ?? "";
    const body = JSON.parse(rawBody) as { event?: string; payload?: { payment?: { entity?: { id?: string } } } };
    const type = body.event ?? "unknown";
    const id = eventId || `${type}:${body.payload?.payment?.entity?.id ?? "none"}`;
    if (type === "refund.processed") {
      // Only a full refund, confirmed with the API, changes the order. A partial one is left to an admin.
      const refundId = (body as { payload?: { refund?: { entity?: { id?: string } } } }).payload?.refund?.entity?.id ?? "";
      if (!RZP_ID.test(refundId)) return { kind: "ignored", eventId: id, type };
      const refund = await api<RzpRefund>(e, `/refunds/${refundId}`);
      if (refund.status !== "processed" || !RZP_ID.test(refund.payment_id)) return { kind: "ignored", eventId: id, type };
      const pay = await api<RzpPayment>(e, `/payments/${refund.payment_id}`);
      const full = (pay.amount_refunded ?? 0) >= pay.amount && pay.amount > 0;
      return full
        ? { kind: "refunded", eventId: id, paymentId: pay.id, reason: "Refunded in Razorpay" }
        : { kind: "ignored", eventId: id, type: "refund.partial" };
    }
    if (type === "payment.captured" || type === "order.paid") {
      const paymentId = body.payload?.payment?.entity?.id ?? "";
      // Re-read from the API rather than trusting the body alone.
      const payment = await confirmWithRazorpay(e, paymentId);
      return payment ? { kind: "captured", eventId: id, payment } : { kind: "ignored", eventId: id, type };
    }
    return { kind: "ignored", eventId: id, type };
  },
};
