import { describe, expect, it } from "vitest";
import { payoutDecisionSchema, referralCode, referralCodeUpdateSchema, referralSettingsSchema, upiSchema } from "@/lib/validation/referrals";

const uuid = "11111111-1111-4111-8111-111111111111";

describe("referralCode", () => {
  it("normalises case and rejects junk", () => {
    expect(referralCode.parse(" abcd2345 ")).toBe("ABCD2345");
    expect(referralCode.safeParse("ABC").success).toBe(false);
    expect(referralCode.safeParse("ABCD-2345").success).toBe(false);
    expect(referralCode.safeParse("ABCD0145").success).toBe(false); // 0 and 1 are not used
  });
});

describe("upiSchema", () => {
  it("accepts name@bank and rejects anything else", () => {
    expect(upiSchema.parse({ upi_id: " asha.k@okhdfcbank " }).upi_id).toBe("asha.k@okhdfcbank");
    expect(upiSchema.safeParse({ upi_id: "asha" }).success).toBe(false);
    expect(upiSchema.safeParse({ upi_id: "a@b" }).success).toBe(false);
    expect(upiSchema.safeParse({ upi_id: "asha@ok bank" }).success).toBe(false);
  });
});

describe("referralSettingsSchema", () => {
  const base = { commission_pct: "20", hold_days: "14", attribution_days: "30", min_payout: "500" };
  it("turns rupees into paise", () => {
    expect(referralSettingsSchema.parse(base).min_payout).toBe(50000);
    expect(referralSettingsSchema.parse({ ...base, min_payout: "499.5" }).min_payout).toBe(49950);
  });
  it("keeps values in range", () => {
    expect(referralSettingsSchema.safeParse({ ...base, commission_pct: "91" }).success).toBe(false);
    expect(referralSettingsSchema.safeParse({ ...base, attribution_days: "0" }).success).toBe(false);
    expect(referralSettingsSchema.safeParse({ ...base, min_payout: "0.50" }).success).toBe(false);
    expect(referralSettingsSchema.safeParse({ ...base, min_payout: "1,000" }).success).toBe(false);
  });
});

describe("referralCodeUpdateSchema", () => {
  it("treats an empty rate as the default", () => {
    expect(referralCodeUpdateSchema.parse({ affiliateId: uuid, is_active: "false", commission_pct: "" })).toEqual({
      affiliateId: uuid, is_active: false, commission_pct: null,
    });
    expect(referralCodeUpdateSchema.parse({ affiliateId: uuid, is_active: "true", commission_pct: "25" }).commission_pct).toBe(25);
    expect(referralCodeUpdateSchema.safeParse({ affiliateId: uuid, is_active: "true", commission_pct: "95" }).success).toBe(false);
  });
});

describe("payoutDecisionSchema", () => {
  it("needs a reference to mark paid and a reason to reject", () => {
    expect(payoutDecisionSchema.safeParse({ payoutId: uuid, decision: "approve" }).success).toBe(true);
    expect(payoutDecisionSchema.safeParse({ payoutId: uuid, decision: "paid", reference: "" }).success).toBe(false);
    expect(payoutDecisionSchema.safeParse({ payoutId: uuid, decision: "paid", reference: "UTR123456" }).success).toBe(true);
    expect(payoutDecisionSchema.safeParse({ payoutId: uuid, decision: "reject", note: " " }).success).toBe(false);
    expect(payoutDecisionSchema.safeParse({ payoutId: uuid, decision: "send" }).success).toBe(false);
  });
});
