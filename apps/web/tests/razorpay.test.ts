import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { checkoutSignatureOk, razorpay, safeEqualHex, webhookSignatureOk } from "@/lib/payments/razorpay";
import { paymentReturnSchema } from "@/lib/validation/billing";

const sign = (secret: string, msg: string) => createHmac("sha256", secret).update(msg).digest("hex");
const uuid = "11111111-1111-4111-8111-111111111111";

describe("safeEqualHex", () => {
  it("compares hex strings of the same length only", () => {
    expect(safeEqualHex("abcd", "abcd")).toBe(true);
    expect(safeEqualHex("abcd", "ABCD")).toBe(true);
    expect(safeEqualHex("abcd", "abce")).toBe(false);
    expect(safeEqualHex("abcd", "abcdef")).toBe(false);
    expect(safeEqualHex("", "")).toBe(false);
    expect(safeEqualHex("zz", "zz")).toBe(false);
  });
});

describe("checkoutSignatureOk", () => {
  const secret = "test_secret_123";
  it("accepts Razorpay's order|payment signature and nothing else", () => {
    const sig = sign(secret, "order_ABC123|pay_XYZ789");
    expect(checkoutSignatureOk("order_ABC123", "pay_XYZ789", sig, secret)).toBe(true);
    expect(checkoutSignatureOk("order_ABC124", "pay_XYZ789", sig, secret)).toBe(false);
    expect(checkoutSignatureOk("order_ABC123", "pay_XYZ780", sig, secret)).toBe(false);
    expect(checkoutSignatureOk("order_ABC123", "pay_XYZ789", sig, "another_secret")).toBe(false);
    expect(checkoutSignatureOk("order_ABC123", "pay_XYZ789", "", secret)).toBe(false);
  });
});

describe("webhookSignatureOk", () => {
  const secret = "whsec_test_456";
  it("signs the raw body exactly", () => {
    const body = '{"event":"payment.captured","payload":{}}';
    const sig = sign(secret, body);
    expect(webhookSignatureOk(body, sig, secret)).toBe(true);
    expect(webhookSignatureOk(body + " ", sig, secret)).toBe(false);
    expect(webhookSignatureOk(body, sig, "whsec_other")).toBe(false);
  });
});

describe("razorpay switch", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("stays off without keys and refuses live keys", () => {
    vi.stubEnv("RAZORPAY_KEY_ID", "");
    expect(razorpay.isConfigured()).toBe(false);
    vi.stubEnv("RAZORPAY_KEY_ID", "rzp_live_abcdefgh");
    vi.stubEnv("RAZORPAY_KEY_SECRET", "secret_abcdefgh");
    vi.stubEnv("RAZORPAY_WEBHOOK_SECRET", "webhook_abcdefgh");
    expect(razorpay.isConfigured()).toBe(false);
    vi.stubEnv("RAZORPAY_KEY_ID", "rzp_test_abcdefgh");
    expect(razorpay.isConfigured()).toBe(true);
  });
  it("rejects a webhook with a bad signature without calling Razorpay", async () => {
    vi.stubEnv("RAZORPAY_KEY_ID", "rzp_test_abcdefgh");
    vi.stubEnv("RAZORPAY_KEY_SECRET", "secret_abcdefgh");
    vi.stubEnv("RAZORPAY_WEBHOOK_SECRET", "webhook_abcdefgh");
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const body = '{"event":"payment.captured","payload":{"payment":{"entity":{"id":"pay_ABC123"}}}}';
    const h = new Headers({ "x-razorpay-signature": sign("wrong_secret", body) });
    expect(await razorpay.verifyWebhook(body, h)).toBeNull();
    const ok = new Headers({ "x-razorpay-signature": sign("webhook_abcdefgh", '{"event":"refund.created"}'), "x-razorpay-event-id": "evt_1" });
    expect(await razorpay.verifyWebhook('{"event":"refund.created"}', ok)).toEqual({ kind: "ignored", eventId: "evt_1", type: "refund.created" });
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});

describe("paymentReturnSchema", () => {
  it("takes only gateway-shaped ids and a hex signature", () => {
    const ok = { orderId: uuid, razorpay_order_id: "order_ABC123", razorpay_payment_id: "pay_XYZ789", razorpay_signature: "ab12" };
    expect(paymentReturnSchema.safeParse(ok).success).toBe(true);
    expect(paymentReturnSchema.safeParse({ ...ok, orderId: "x" }).success).toBe(false);
    expect(paymentReturnSchema.safeParse({ ...ok, razorpay_payment_id: "../payments" }).success).toBe(false);
    expect(paymentReturnSchema.safeParse({ ...ok, razorpay_signature: "not-hex!" }).success).toBe(false);
  });
});
