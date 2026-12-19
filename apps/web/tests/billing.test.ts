import { describe, expect, it } from "vitest";
import { canAccess, isProtectedPath } from "@academy/shared/rbac";
import { documentHref, statusKey } from "@/lib/lms/billing";
import {
  billingSettingsSchema,
  checkoutSchema,
  couponCode,
  couponSchema,
  manualPaymentSchema,
  orderFilterSchema,
  refundSchema,
} from "@/lib/validation/billing";

const uuid = "11111111-1111-4111-8111-111111111111";

describe("couponCode", () => {
  it("upper-cases and checks the shape", () => {
    expect(couponCode.parse(" launch20 ")).toBe("LAUNCH20");
    expect(couponCode.safeParse("AB").success).toBe(false);
    expect(couponCode.safeParse("-ABC").success).toBe(false);
    expect(couponCode.safeParse("NEW YEAR").success).toBe(false);
  });
});

describe("checkoutSchema", () => {
  it("treats a blank coupon as none", () => {
    expect(checkoutSchema.parse({ courseId: uuid, courseSlug: "agents-101", coupon: "" }).coupon).toBeNull();
    expect(checkoutSchema.parse({ courseId: uuid, courseSlug: "agents-101" }).coupon).toBeNull();
    expect(checkoutSchema.parse({ courseId: uuid, courseSlug: "agents-101", coupon: "save10" }).coupon).toBe("SAVE10");
    expect(checkoutSchema.safeParse({ courseId: uuid, courseSlug: "../x" }).success).toBe(false);
  });
});

describe("couponSchema", () => {
  const base = { code: "save10", kind: "percent", value: "10", course_id: "", max_redemptions: "", valid_from: "", valid_until: "", tz: "-330", is_active: "true", note: "" };
  it("keeps percent as a whole number and turns rupees into paise", () => {
    expect(couponSchema.parse(base)).toMatchObject({ code: "SAVE10", value: 10, course_id: null, max_redemptions: null, valid_from: null, note: null });
    expect(couponSchema.parse({ ...base, kind: "flat", value: "499.50" }).value).toBe(49950);
  });
  it("rejects out-of-range amounts", () => {
    expect(couponSchema.safeParse({ ...base, value: "0" }).success).toBe(false);
    expect(couponSchema.safeParse({ ...base, value: "101" }).success).toBe(false);
    expect(couponSchema.safeParse({ ...base, value: "12.5" }).success).toBe(false);
    expect(couponSchema.safeParse({ ...base, kind: "flat", value: "0.5" }).success).toBe(false);
  });
  it("reads dates in the admin's time zone and needs the end after the start", () => {
    const v = couponSchema.parse({ ...base, valid_from: "2027-01-01T00:00", valid_until: "2027-01-31T23:59" });
    expect(v.valid_from).toBe("2026-12-31T18:30:00.000Z");
    expect(couponSchema.safeParse({ ...base, valid_from: "2027-01-02T00:00", valid_until: "2027-01-01T00:00" }).success).toBe(false);
  });
});

describe("billingSettingsSchema", () => {
  const base = { seller_name: "AI Academy LLP", seller_gstin: "24abcde1234f1z5", seller_state_code: "24", seller_address: "", gst_rate: "18", order_ttl_minutes: "30" };
  it("normalises and matches the GSTIN to the state", () => {
    expect(billingSettingsSchema.parse(base)).toMatchObject({ seller_gstin: "24ABCDE1234F1Z5", seller_address: null });
    expect(billingSettingsSchema.safeParse({ ...base, seller_state_code: "27" }).success).toBe(false);
    expect(billingSettingsSchema.safeParse({ ...base, seller_gstin: "NOTAGSTIN" }).success).toBe(false);
    expect(billingSettingsSchema.parse({ ...base, seller_gstin: "", seller_state_code: "" })).toMatchObject({ seller_gstin: null, seller_state_code: null });
  });
  it("keeps rates in range", () => {
    expect(billingSettingsSchema.safeParse({ ...base, gst_rate: "40" }).success).toBe(false);
    expect(billingSettingsSchema.safeParse({ ...base, order_ttl_minutes: "1" }).success).toBe(false);
  });
});

describe("admin forms", () => {
  it("need a reference or a reason", () => {
    expect(manualPaymentSchema.safeParse({ orderId: uuid, reference: "ab" }).success).toBe(false);
    expect(manualPaymentSchema.parse({ orderId: uuid, reference: " UTR123456 " }).reference).toBe("UTR123456");
    expect(refundSchema.safeParse({ orderId: uuid, reason: " " }).success).toBe(false);
  });
  it("ignore an unknown order filter", () => {
    expect(orderFilterSchema.parse({ status: "paid" }).status).toBe("paid");
    expect(orderFilterSchema.parse({ status: "bogus" }).status).toBeUndefined();
  });
});

describe("billing helpers", () => {
  it("links invoice numbers with slashes", () => {
    expect(documentHref("INV/2026-27/000001")).toBe("/dashboard/invoices/INV/2026-27/000001");
  });
  it("shows an expired open order as closed", () => {
    expect(statusKey({ status: "created", expired: true })).toBe("expired");
    expect(statusKey({ status: "paid", expired: false })).toBe("paid");
  });
  it("puts checkout behind sign-in for every role", () => {
    expect(isProtectedPath("/checkout/agents-101")).toBe(true);
    expect(canAccess("/checkout/agents-101", ["student"])).toBe(true);
    expect(canAccess("/admin/billing", ["student"])).toBe(false);
  });
});
