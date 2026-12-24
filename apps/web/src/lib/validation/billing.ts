import { z } from "zod";
import { toIso, tzOffset } from "@/lib/validation/builder";

const slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(120);

export const COUPON_RE = /^[A-Z0-9][A-Z0-9_-]{2,31}$/;
export const couponCode = z
  .string()
  .trim()
  .toUpperCase()
  .regex(COUPON_RE, "Coupon codes are 3 to 32 letters, digits, - or _");

/** Optional coupon box: "" means none. */
export const optCoupon = z.union([z.literal(""), couponCode]).optional().default("").transform((v) => (v === "" ? null : v));

export const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

export const checkoutSchema = z.object({
  courseId: z.uuid(),
  courseSlug: slug,
  coupon: optCoupon,
  tier: z.enum(["self_paced", "cohort"]).default("self_paced"),
});
export const orderIdSchema = z.object({ orderId: z.uuid() });

const gatewayId = z.string().trim().max(100).regex(/^[A-Za-z0-9_]*$/, "Bad id");
/**
 * What the payment window hands back. Razorpay sends its three fields; Cashfree sends nothing, because the server
 * asks Cashfree about our order directly. Either way nothing here is trusted until the gateway confirms it.
 */
export const paymentReturnSchema = z.object({
  orderId: z.uuid(),
  razorpay_order_id: gatewayId.optional().default(""),
  razorpay_payment_id: gatewayId.optional().default(""),
  razorpay_signature: z.string().trim().max(200).regex(/^[0-9a-f]*$/i, "Bad signature").optional().default(""),
});

export const manualPaymentSchema = z.object({
  orderId: z.uuid(),
  reference: z.string().trim().min(4, "Enter the UPI or bank reference").max(64, "At most 64 characters"),
});

export const refundSchema = z.object({
  orderId: z.uuid(),
  reason: z.string().trim().min(3, "Give a reason").max(500, "At most 500 characters"),
});

const intIn = (min: number, max: number, label: string) =>
  z.coerce.number({ message: `${label} must be a number` }).int(`${label} must be a whole number`).min(min, `${label}: at least ${min}`).max(max, `${label}: at most ${max}`);
const blankToNull = (v: string) => (v === "" ? null : v);

export const billingSettingsSchema = z
  .object({
    seller_name: z.string().trim().min(1, "Enter the business name").max(160),
    seller_gstin: z
      .string()
      .trim()
      .toUpperCase()
      .refine((v) => v === "" || GSTIN_RE.test(v), "That doesn't look like a GSTIN")
      .transform(blankToNull),
    seller_state_code: z.union([z.literal(""), z.string().regex(/^[0-9]{2}$/, "Pick a state")]).transform(blankToNull),
    seller_address: z.string().trim().max(500).transform(blankToNull),
    gst_rate: intIn(0, 28, "GST rate"),
    order_ttl_minutes: intIn(5, 1440, "Payment window"),
  })
  .refine((v) => !v.seller_gstin || !v.seller_state_code || v.seller_gstin.startsWith(v.seller_state_code), {
    path: ["seller_gstin"],
    message: "The GSTIN must start with the state code",
  });

const localDateTime = z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Pick a date and time")]);

export const couponSchema = z
  .object({
    code: couponCode,
    kind: z.enum(["percent", "flat"]),
    /** Percent (1 to 100) or rupees for a flat discount. */
    value: z.string().trim().regex(/^\d{1,7}(\.\d{1,2})?$/, "Enter a number"),
    course_id: z.union([z.literal(""), z.uuid()]).transform(blankToNull),
    max_redemptions: z
      .string()
      .trim()
      .optional()
      .default("")
      .transform((v) => (v === "" ? null : Number(v)))
      .pipe(z.number().int("Uses must be a whole number").min(1, "At least 1 use").max(1_000_000).nullable()),
    valid_from: localDateTime,
    valid_until: localDateTime,
    tz: tzOffset,
    is_active: z.enum(["true", "false"]).transform((v) => v === "true"),
    note: z.string().trim().max(200).optional().default("").transform(blankToNull),
  })
  .transform((v, ctx) => {
    const n = Number(v.value);
    let value: number;
    if (v.kind === "percent") {
      if (!Number.isInteger(n) || n < 1 || n > 100) {
        ctx.addIssue({ code: "custom", path: ["value"], message: "Percent must be a whole number from 1 to 100" });
        return z.NEVER;
      }
      value = n;
    } else {
      value = Math.round(n * 100);
      if (value < 100) {
        ctx.addIssue({ code: "custom", path: ["value"], message: "A flat discount is at least Rs 1" });
        return z.NEVER;
      }
    }
    const from = v.valid_from ? toIso(v.valid_from, v.tz) : null;
    const until = v.valid_until ? toIso(v.valid_until, v.tz) : null;
    if (from && until && until <= from) {
      ctx.addIssue({ code: "custom", path: ["valid_until"], message: "The end must be after the start" });
      return z.NEVER;
    }
    return { code: v.code, kind: v.kind, value, course_id: v.course_id, max_redemptions: v.max_redemptions,
             valid_from: from, valid_until: until, is_active: v.is_active, note: v.note };
  });

export const ORDER_STATUSES = ["created", "paid", "cancelled", "refunded"] as const;
export const orderFilterSchema = z.object({
  status: z.enum(ORDER_STATUSES).optional().catch(undefined),
});
