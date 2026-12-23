import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { publicEnv } from "@/lib/env";
import type { CheckoutOrder, CheckoutSession, PaymentProvider, VerifiedPayment, WebhookEvent } from "./provider";

/**
 * Cashfree Payments adapter (Rishi's pick on 2026-12-23: no setup or yearly fee, and a 0% platform-fee offer for new
 * merchants on the first ₹20 lakh of domestic sales until 31 March 2027).
 *
 * Sandbox by default. It talks to Cashfree's live API only when CASHFREE_ENV is exactly "production", so real money
 * moves only after Rishi puts production keys in Vercel on purpose.
 *
 * Env (server-only, set in Vercel, never in the repo):
 *   CASHFREE_CLIENT_ID      App ID from the Cashfree dashboard (Developers → API keys)
 *   CASHFREE_CLIENT_SECRET  Secret key. Also signs webhooks, so there is no separate webhook secret.
 *   CASHFREE_ENV            "sandbox" (default) or "production"
 *
 * Our order id (a UUID) is used as Cashfree's order_id, so one of our orders can never become two Cashfree orders.
 */
const API_VERSION = "2025-01-01";

type Env = { clientId: string; clientSecret: string; production: boolean };

function env(): Env | null {
  const clientId = process.env.CASHFREE_CLIENT_ID ?? "";
  const clientSecret = process.env.CASHFREE_CLIENT_SECRET ?? "";
  const mode = (process.env.CASHFREE_ENV ?? "sandbox").trim();
  if (mode !== "sandbox" && mode !== "production") return null;
  if (clientId.length < 8 || clientSecret.length < 8) return null;
  return { clientId, clientSecret, production: mode === "production" };
}

const base = (e: Env) => (e.production ? "https://api.cashfree.com/pg" : "https://sandbox.cashfree.com/pg");

/** Webhook: Base64(HMAC-SHA256(x-webhook-timestamp + raw body)) with the client secret, in x-webhook-signature. */
export function webhookSignatureOk(timestamp: string, rawBody: string, signature: string, secret: string): boolean {
  if (!/^\d{10,16}$/.test(timestamp) || !signature || signature.length > 200) return false;
  const expected = createHmac("sha256", secret).update(timestamp + rawBody).digest();
  let got: Buffer;
  try {
    got = Buffer.from(signature, "base64");
  } catch {
    return false;
  }
  return got.length === expected.length && timingSafeEqual(got, expected);
}

/** How old a webhook may be before it is refused (replays). Cashfree retries within minutes. */
const MAX_WEBHOOK_AGE_MS = 24 * 60 * 60 * 1000;

export function webhookFresh(timestamp: string, now = Date.now()): boolean {
  const ms = Number(timestamp.length <= 10 ? `${timestamp}000` : timestamp);
  return Number.isFinite(ms) && Math.abs(now - ms) <= MAX_WEBHOOK_AGE_MS;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CF_NUM_ID = /^[0-9]{1,30}$/;

/** Rupees as Cashfree sends them (a JSON number) to paise, without float drift. */
export const toPaise = (rupees: number) => Math.round(rupees * 100);

/** Cashfree asks for a 10-digit Indian mobile number, or the full international one. */
export function cashfreePhone(e164: string | null | undefined): string | null {
  if (!e164) return null;
  const m = /^\+91([6-9][0-9]{9})$/.exec(e164);
  if (m) return m[1];
  return /^\+[1-9][0-9]{7,14}$/.test(e164) ? e164 : null;
}

async function api<T>(e: Env, path: string, init?: RequestInit): Promise<{ status: number; body: T }> {
  const res = await fetch(`${base(e)}${path}`, {
    ...init,
    headers: {
      "x-client-id": e.clientId,
      "x-client-secret": e.clientSecret,
      "x-api-version": API_VERSION,
      "Content-Type": "application/json",
      Accept: "application/json",
      ...init?.headers,
    },
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  const body = (await res.json().catch(() => null)) as T;
  if (!res.ok && res.status !== 409) throw new Error(`Cashfree ${path.split("/")[1]} failed (${res.status})`);
  return { status: res.status, body };
}

type CfOrder = { order_id: string; order_amount: number; order_currency: string; order_status: string; payment_session_id?: string };
type CfPayment = { cf_payment_id: string | number; order_id: string; payment_status: string; payment_amount: number; payment_currency?: string };
type CfRefund = { cf_payment_id: string | number; refund_id: string; refund_amount: number; refund_status: string };

/**
 * Asks Cashfree, not the browser, what was paid for one of our orders: the order must be PAID, in INR, and have a
 * SUCCESS payment. capture_order_payment then checks the amount equals our order total.
 */
async function confirmWithCashfree(e: Env, orderId: string, cfPaymentId?: string): Promise<VerifiedPayment | null> {
  if (!UUID.test(orderId)) return null;
  const order = (await api<CfOrder>(e, `/orders/${orderId}`)).body;
  if (!order || order.order_id !== orderId || order.order_currency !== "INR" || order.order_status !== "PAID") return null;
  const payments = (await api<CfPayment[]>(e, `/orders/${orderId}/payments`)).body;
  if (!Array.isArray(payments)) return null;
  const ok = payments.find(
    (p) =>
      p.payment_status === "SUCCESS" &&
      p.order_id === orderId &&
      (p.payment_currency ?? "INR") === "INR" &&
      (!cfPaymentId || String(p.cf_payment_id) === cfPaymentId),
  );
  if (!ok || !CF_NUM_ID.test(String(ok.cf_payment_id))) return null;
  return { orderId, paymentId: String(ok.cf_payment_id), amountPaise: toPaise(ok.payment_amount) };
}

export const cashfree: PaymentProvider = {
  id: "cashfree",
  get label() {
    return env()?.production ? "Cashfree" : "Cashfree (test mode)";
  },
  get testMode() {
    return !env()?.production;
  },
  isConfigured: () => env() !== null,

  async createCheckout(o: CheckoutOrder, existing?: string | null): Promise<CheckoutSession> {
    const e = env();
    if (!e) throw new Error("Cashfree is not configured");
    if (!UUID.test(o.orderId)) throw new Error("Bad order id");
    if (existing && existing !== o.orderId) throw new Error("Cashfree order does not match");
    const phone = cashfreePhone(o.buyerPhone);
    if (!phone) throw new PhoneNeeded();

    const site = publicEnv.NEXT_PUBLIC_SITE_URL;
    const res = await api<CfOrder>(e, "/orders", {
      method: "POST",
      body: JSON.stringify({
        order_id: o.orderId,
        order_amount: o.totalPaise / 100,
        order_currency: "INR",
        customer_details: {
          customer_id: o.buyerId,
          customer_name: o.buyerName.slice(0, 100),
          customer_email: o.buyerEmail,
          customer_phone: phone,
        },
        order_note: o.courseTitle.slice(0, 200),
        // Only an https site can take Cashfree's redirect; the popup and the webhook cover the rest.
        ...(site.startsWith("https://") ? { order_meta: { return_url: `${site}/dashboard/orders/${o.orderId}` } } : {}),
      }),
    });
    // 409: the Cashfree order already exists (a second click, or a reload). Read it back instead.
    const order = res.status === 409 ? (await api<CfOrder>(e, `/orders/${o.orderId}`)).body : res.body;
    if (!order || order.order_id !== o.orderId || toPaise(order.order_amount) !== o.totalPaise || order.order_currency !== "INR") {
      throw new Error("Cashfree returned a different order");
    }
    if (order.order_status !== "ACTIVE" || !order.payment_session_id) throw new Error("Cashfree order is not open");
    return {
      provider: "cashfree",
      providerOrderId: o.orderId,
      clientPayload: { provider: "cashfree", mode: e.production ? "production" : "sandbox", session: order.payment_session_id },
    };
  },

  async verifyReturn(p: Record<string, string>): Promise<VerifiedPayment | null> {
    const e = env();
    if (!e) return null;
    return confirmWithCashfree(e, p.order_id ?? "");
  },

  async verifyWebhook(rawBody: string, headers: Headers): Promise<WebhookEvent | null> {
    const e = env();
    if (!e) return null;
    const ts = headers.get("x-webhook-timestamp") ?? "";
    const sig = headers.get("x-webhook-signature") ?? "";
    if (!webhookSignatureOk(ts, rawBody, sig, e.clientSecret) || !webhookFresh(ts)) return null;
    type Body = {
      type?: string;
      data?: {
        order?: { order_id?: string };
        payment?: { cf_payment_id?: string | number };
        refund?: { cf_refund_id?: string | number; cf_payment_id?: string | number; order_id?: string; refund_status?: string };
      };
    };
    const body = JSON.parse(rawBody) as Body;
    const type = (body.type ?? "unknown").slice(0, 100);

    if (type === "PAYMENT_SUCCESS_WEBHOOK") {
      const orderId = body.data?.order?.order_id ?? "";
      const paymentId = String(body.data?.payment?.cf_payment_id ?? "");
      const eventId = `${type}:${paymentId || "none"}`;
      if (!UUID.test(orderId) || !CF_NUM_ID.test(paymentId)) return { kind: "ignored", eventId, type };
      // Re-read from the API rather than trusting the body alone.
      const payment = await confirmWithCashfree(e, orderId, paymentId);
      return payment ? { kind: "captured", eventId, payment } : { kind: "ignored", eventId, type };
    }

    if (type === "REFUND_STATUS_WEBHOOK") {
      const r = body.data?.refund;
      const refundId = String(r?.cf_refund_id ?? "");
      const paymentId = String(r?.cf_payment_id ?? "");
      const orderId = r?.order_id ?? "";
      const eventId = `${type}:${refundId || "none"}:${r?.refund_status ?? ""}`.slice(0, 200);
      if (r?.refund_status !== "SUCCESS" || !CF_NUM_ID.test(paymentId) || !UUID.test(orderId)) {
        return { kind: "ignored", eventId, type };
      }
      // Only a full refund, confirmed with the API, changes the order. A partial one is left to an admin.
      const payments = (await api<CfPayment[]>(e, `/orders/${orderId}/payments`)).body;
      const pay = Array.isArray(payments) ? payments.find((p) => String(p.cf_payment_id) === paymentId) : undefined;
      const refunds = (await api<CfRefund[]>(e, `/orders/${orderId}/refunds`)).body;
      if (!pay || !Array.isArray(refunds)) return { kind: "ignored", eventId, type };
      const refunded = refunds
        .filter((x) => x.refund_status === "SUCCESS" && String(x.cf_payment_id) === paymentId)
        .reduce((sum, x) => sum + toPaise(x.refund_amount), 0);
      const full = toPaise(pay.payment_amount) > 0 && refunded >= toPaise(pay.payment_amount);
      return full
        ? { kind: "refunded", eventId, paymentId, reason: "Refunded in Cashfree" }
        : { kind: "ignored", eventId, type: "refund.partial" };
    }

    return { kind: "ignored", eventId: `${type}:${headers.get("x-webhook-timestamp") ?? ""}`, type };
  },
};

/** The buyer has no mobile number on their profile, which Cashfree needs. */
export class PhoneNeeded extends Error {
  constructor() {
    super("phone needed");
    this.name = "PhoneNeeded";
  }
}
