import { z } from "zod";

export { REF_COOKIE, REF_COOKIE_DAYS } from "@/lib/referral-cookie";

export const referralCode = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z2-9]{6,12}$/, "Not a referral code");

export const UPI_RE = /^[a-zA-Z0-9.\-_]{2,128}@[a-zA-Z][a-zA-Z0-9]{1,63}$/;
export const upiSchema = z.object({
  upi_id: z.string().trim().max(200).regex(UPI_RE, "Enter a UPI ID like name@bank"),
});

const intIn = (min: number, max: number, label: string) =>
  z.coerce.number({ message: `${label} must be a number` }).int(`${label} must be a whole number`).min(min, `${label}: at least ${min}`).max(max, `${label}: at most ${max}`);

/** "500" or "499.50" rupees → paise. */
export const rupeesToPaise = z
  .string()
  .trim()
  .regex(/^\d{1,7}(\.\d{1,2})?$/, "Enter an amount in rupees, like 500 or 499.50")
  .transform((v) => Math.round(Number(v) * 100));

export const referralSettingsSchema = z.object({
  commission_pct: intIn(0, 90, "Commission"),
  hold_days: intIn(0, 120, "Refund window"),
  attribution_days: intIn(1, 365, "Link window"),
  min_payout: rupeesToPaise.pipe(z.number().int().min(100, "Minimum payout is at least Rs 1")),
});

export const referralCodeUpdateSchema = z.object({
  affiliateId: z.uuid(),
  is_active: z.enum(["true", "false"]).transform((v) => v === "true"),
  commission_pct: z
    .string()
    .trim()
    .optional()
    .default("")
    .transform((v) => (v === "" ? null : Number(v)))
    .pipe(z.number().int("Commission must be a whole number").min(0).max(90, "Commission: at most 90").nullable()),
});

export const payoutDecisionSchema = z
  .object({
    payoutId: z.uuid(),
    decision: z.enum(["approve", "reject", "paid"]),
    reference: z.string().trim().max(64).optional().default(""),
    note: z.string().trim().max(500).optional().default(""),
  })
  .refine((v) => v.decision !== "paid" || v.reference.length >= 4, { path: ["reference"], message: "Enter the UPI or bank reference" })
  .refine((v) => v.decision !== "reject" || v.note.length > 0, { path: ["note"], message: "Give a reason" });
