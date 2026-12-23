import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cashfree, cashfreePhone, PhoneNeeded, toPaise, webhookFresh, webhookSignatureOk } from "@/lib/payments/cashfree";
import { activePaymentProvider } from "@/lib/payments/provider";
import { paymentReturnSchema } from "@/lib/validation/billing";

const SECRET = "cfsk_test_secret_123";
const sign = (ts: string, body: string, secret = SECRET) => createHmac("sha256", secret).update(ts + body).digest("base64");
const ORDER = "11111111-1111-4111-8111-111111111111";
const now = () => String(Date.now());

function keys(mode?: string) {
  vi.stubEnv("CASHFREE_CLIENT_ID", "TEST_app_id_123");
  vi.stubEnv("CASHFREE_CLIENT_SECRET", SECRET);
  if (mode !== undefined) vi.stubEnv("CASHFREE_ENV", mode);
}

/** Fakes Cashfree's API by path; records each call. */
function fakeApi(replies: Record<string, { status?: number; body: unknown }>) {
  const calls: { url: string; method: string; body?: string }[] = [];
  const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    const u = String(url);
    calls.push({ url: u, method: init?.method ?? "GET", body: init?.body as string | undefined });
    const path = u.replace(/^https:\/\/(sandbox|api)\.cashfree\.com\/pg/, "");
    const key = `${init?.method ?? "GET"} ${path}`;
    const r = replies[key];
    return new Response(JSON.stringify(r?.body ?? { message: "not found" }), { status: r ? (r.status ?? 200) : 404 });
  });
  return { calls, spy };
}

describe("webhookSignatureOk", () => {
  it("signs timestamp + raw body, base64", () => {
    const ts = "1766462400000";
    const body = '{"type":"PAYMENT_SUCCESS_WEBHOOK"}';
    expect(webhookSignatureOk(ts, body, sign(ts, body), SECRET)).toBe(true);
    expect(webhookSignatureOk(ts, body + " ", sign(ts, body), SECRET)).toBe(false);
    expect(webhookSignatureOk("1766462400001", body, sign(ts, body), SECRET)).toBe(false);
    expect(webhookSignatureOk(ts, body, sign(ts, body, "other"), SECRET)).toBe(false);
    expect(webhookSignatureOk("", body, sign("", body), SECRET)).toBe(false);
    expect(webhookSignatureOk(ts, body, "", SECRET)).toBe(false);
  });
  it("refuses old timestamps", () => {
    const t = Date.UTC(2026, 11, 23);
    expect(webhookFresh(String(t), t + 60_000)).toBe(true);
    expect(webhookFresh(String(t / 1000), t + 60_000)).toBe(true);
    expect(webhookFresh(String(t), t + 3 * 24 * 3600_000)).toBe(false);
  });
});

describe("helpers", () => {
  it("turns rupees into paise without drift", () => {
    expect(toPaise(177000)).toBe(17700000);
    expect(toPaise(10.01)).toBe(1001);
    expect(toPaise(0.1 + 0.2)).toBe(30);
  });
  it("formats phone numbers for Cashfree", () => {
    expect(cashfreePhone("+919876543210")).toBe("9876543210");
    expect(cashfreePhone("+447700900123")).toBe("+447700900123");
    expect(cashfreePhone(null)).toBeNull();
    expect(cashfreePhone("98765")).toBeNull();
  });
  it("lets a Cashfree return through with only the order id", () => {
    const r = paymentReturnSchema.safeParse({ orderId: ORDER });
    expect(r.success).toBe(true);
    expect(r.data?.razorpay_payment_id).toBe("");
  });
});

describe("cashfree switch", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("stays off without keys, defaults to sandbox, and takes only known modes", () => {
    vi.stubEnv("CASHFREE_CLIENT_ID", "");
    vi.stubEnv("CASHFREE_CLIENT_SECRET", "");
    vi.stubEnv("CASHFREE_ENV", "");
    expect(cashfree.isConfigured()).toBe(false);
    keys("sandbox");
    expect(cashfree.isConfigured()).toBe(true);
    expect(cashfree.testMode).toBe(true);
    expect(cashfree.label).toBe("Cashfree (test mode)");
    keys("live");
    expect(cashfree.isConfigured()).toBe(false);
    keys("production");
    expect(cashfree.testMode).toBe(false);
    expect(cashfree.label).toBe("Cashfree");
  });
  it("is picked ahead of Razorpay when both have keys", () => {
    keys("sandbox");
    vi.stubEnv("RAZORPAY_KEY_ID", "rzp_test_abcdefgh");
    vi.stubEnv("RAZORPAY_KEY_SECRET", "secret_abcdefgh");
    vi.stubEnv("RAZORPAY_WEBHOOK_SECRET", "webhook_abcdefgh");
    expect(activePaymentProvider()?.id).toBe("cashfree");
  });
});

describe("cashfree checkout", () => {
  beforeEach(() => keys("sandbox"));
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });
  const order = {
    orderId: ORDER, totalPaise: 17700000, currency: "INR" as const, courseTitle: "Shipping RAG to Production",
    buyerId: "22222222-2222-4222-8222-222222222222", buyerName: "Test Buyer", buyerEmail: "buyer@example.com", buyerPhone: "+919876543210",
  };

  it("needs a phone number before calling Cashfree", async () => {
    const { spy } = fakeApi({});
    await expect(cashfree.createCheckout({ ...order, buyerPhone: null })).rejects.toBeInstanceOf(PhoneNeeded);
    expect(spy).not.toHaveBeenCalled();
  });

  it("creates the order with our id and amount in rupees, on the sandbox", async () => {
    const { calls } = fakeApi({
      "POST /orders": { body: { order_id: ORDER, order_amount: 177000, order_currency: "INR", order_status: "ACTIVE", payment_session_id: "session_abc" } },
    });
    const s = await cashfree.createCheckout(order);
    expect(s).toEqual({ provider: "cashfree", providerOrderId: ORDER, clientPayload: { provider: "cashfree", mode: "sandbox", session: "session_abc" } });
    expect(calls[0].url).toBe("https://sandbox.cashfree.com/pg/orders");
    const sent = JSON.parse(calls[0].body!);
    expect(sent.order_id).toBe(ORDER);
    expect(sent.order_amount).toBe(177000);
    expect(sent.customer_details.customer_phone).toBe("9876543210");
  });

  it("reads back an order that already exists, and refuses one with another amount", async () => {
    const replies: Record<string, { status?: number; body: unknown }> = {
      "POST /orders": { status: 409, body: { code: "order_already_exists" } },
      [`GET /orders/${ORDER}`]: { body: { order_id: ORDER, order_amount: 177000, order_currency: "INR", order_status: "ACTIVE", payment_session_id: "session_again" } },
    };
    fakeApi(replies);
    expect((await cashfree.createCheckout(order, ORDER)).clientPayload.session).toBe("session_again");
    replies[`GET /orders/${ORDER}`] = { body: { order_id: ORDER, order_amount: 1, order_currency: "INR", order_status: "ACTIVE", payment_session_id: "x" } };
    await expect(cashfree.createCheckout(order, ORDER)).rejects.toThrow();
  });

  it("confirms a return only when Cashfree says the order is paid", async () => {
    const replies: Record<string, { status?: number; body: unknown }> = {
      [`GET /orders/${ORDER}`]: { body: { order_id: ORDER, order_amount: 177000, order_currency: "INR", order_status: "PAID" } },
      [`GET /orders/${ORDER}/payments`]: {
        body: [
          { cf_payment_id: 111, order_id: ORDER, payment_status: "FAILED", payment_amount: 177000, payment_currency: "INR" },
          { cf_payment_id: 222, order_id: ORDER, payment_status: "SUCCESS", payment_amount: 177000, payment_currency: "INR" },
        ],
      },
    };
    fakeApi(replies);
    expect(await cashfree.verifyReturn({ order_id: ORDER })).toEqual({ orderId: ORDER, paymentId: "222", amountPaise: 17700000 });
    expect(await cashfree.verifyReturn({ order_id: "../orders" })).toBeNull();
    replies[`GET /orders/${ORDER}`] = { body: { order_id: ORDER, order_amount: 177000, order_currency: "INR", order_status: "ACTIVE" } };
    expect(await cashfree.verifyReturn({ order_id: ORDER })).toBeNull();
  });
});

describe("cashfree webhook", () => {
  beforeEach(() => keys("sandbox"));
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });
  const headers = (body: string, ts = now(), secret = SECRET) =>
    new Headers({ "x-webhook-timestamp": ts, "x-webhook-signature": sign(ts, body, secret) });

  it("rejects a bad signature without calling Cashfree", async () => {
    const { spy } = fakeApi({});
    const body = JSON.stringify({ type: "PAYMENT_SUCCESS_WEBHOOK", data: { order: { order_id: ORDER }, payment: { cf_payment_id: 222 } } });
    expect(await cashfree.verifyWebhook(body, headers(body, now(), "wrong"))).toBeNull();
    expect(await cashfree.verifyWebhook(body, headers(body, "1500000000000"))).toBeNull();
    expect(spy).not.toHaveBeenCalled();
  });

  it("captures a payment after re-reading it from the API", async () => {
    fakeApi({
      [`GET /orders/${ORDER}`]: { body: { order_id: ORDER, order_amount: 177000, order_currency: "INR", order_status: "PAID" } },
      [`GET /orders/${ORDER}/payments`]: { body: [{ cf_payment_id: 222, order_id: ORDER, payment_status: "SUCCESS", payment_amount: 177000, payment_currency: "INR" }] },
    });
    const body = JSON.stringify({ type: "PAYMENT_SUCCESS_WEBHOOK", data: { order: { order_id: ORDER }, payment: { cf_payment_id: 222 } } });
    expect(await cashfree.verifyWebhook(body, headers(body))).toEqual({
      kind: "captured", eventId: "PAYMENT_SUCCESS_WEBHOOK:222", payment: { orderId: ORDER, paymentId: "222", amountPaise: 17700000 },
    });
  });

  it("records only a full refund, checked with the API", async () => {
    const replies: Record<string, { status?: number; body: unknown }> = {
      [`GET /orders/${ORDER}/payments`]: { body: [{ cf_payment_id: 222, order_id: ORDER, payment_status: "SUCCESS", payment_amount: 177000 }] },
      [`GET /orders/${ORDER}/refunds`]: { body: [{ cf_payment_id: 222, refund_id: "r1", refund_amount: 177000, refund_status: "SUCCESS" }] },
    };
    fakeApi(replies);
    const body = JSON.stringify({ type: "REFUND_STATUS_WEBHOOK", data: { refund: { cf_refund_id: 9, cf_payment_id: 222, order_id: ORDER, refund_status: "SUCCESS" } } });
    expect(await cashfree.verifyWebhook(body, headers(body))).toEqual({ kind: "refunded", eventId: "REFUND_STATUS_WEBHOOK:9:SUCCESS", paymentId: "222", reason: "Refunded in Cashfree" });
    replies[`GET /orders/${ORDER}/refunds`] = { body: [{ cf_payment_id: 222, refund_id: "r1", refund_amount: 1000, refund_status: "SUCCESS" }] };
    expect(await cashfree.verifyWebhook(body, headers(body))).toEqual({ kind: "ignored", eventId: "REFUND_STATUS_WEBHOOK:9:SUCCESS", type: "refund.partial" });
  });

  it("ignores other events", async () => {
    const { spy } = fakeApi({});
    const body = JSON.stringify({ type: "PAYMENT_FAILED_WEBHOOK", data: {} });
    const ev = await cashfree.verifyWebhook(body, headers(body));
    expect(ev?.kind).toBe("ignored");
    expect(spy).not.toHaveBeenCalled();
  });
});
