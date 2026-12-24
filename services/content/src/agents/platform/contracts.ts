import { z } from "zod";
import { routedFields } from "../contracts.js";

/**
 * Contracts of the platform operations and finance agents (step R4, W1). The scanners (SQL) build these inputs;
 * handlers have no database access, so everything they need is here.
 */

// ---------------------------------------------------------------------------
// Trust and safety
// ---------------------------------------------------------------------------

/** safety.screen: the ticket as the Dispatcher routed it. */
export const safetyScreenInput = routedFields;
export type SafetyScreenInput = z.infer<typeof safetyScreenInput>;

export const SAFETY_LABELS = ["ok", "spam", "abuse", "self_harm", "other_risk"] as const;
export type SafetyLabel = (typeof SAFETY_LABELS)[number];

/** The model only picks a label from the fixed list. */
export const safetyAnswer = z.object({ label: z.enum(SAFETY_LABELS) });

// ---------------------------------------------------------------------------
// Reports for the superadmin (owner.report)
// ---------------------------------------------------------------------------

export const SEVERITIES = ["high", "medium", "low"] as const;
export type Severity = (typeof SEVERITIES)[number];
export type Finding = { severity: Severity; area: string; text: string };
export type Section = { label: string; text: string };

// ---------------------------------------------------------------------------
// Ops and reliability
// ---------------------------------------------------------------------------

const shortText = z.string().max(300).nullable().optional();
const isoish = z.string().max(40);

export const reliabilityInput = z.object({
  /** The ISO week (weekly checks before migration 20261226700000) or the IST date (daily checks). */
  week: z.string().max(20),
  period: z.enum(["day", "week"]).optional(),
  health: z.array(z.object({ key: z.string().max(40), label: z.string().max(120), ok: z.boolean(), detail: shortText })).max(40),
  agents: z.array(z.object({
    key: z.string().max(40), name: z.string().max(60), stopped: z.boolean(), failures: z.number().int(), last_error: shortText,
  })).max(40),
  clock_jobs: z.array(z.object({ key: z.string().max(40), last_error: shortText })).max(40),
  scanners: z.array(z.object({ key: z.string().max(40), agent: z.string().max(40), last_error: shortText })).max(40),
  dead_emails: z.array(z.object({ template: z.string().max(60), n: z.number().int() })).max(40),
  failed_tasks: z.array(z.object({ type: z.string().max(60), n: z.number().int() })).max(60),
  beats: z.array(z.object({
    key: z.string().max(40), present: z.boolean(), ok: z.boolean().nullable().optional(),
    age_minutes: z.number().int().nullable().optional(), ok_age_minutes: z.number().int().nullable().optional(),
  })).max(10),
  tokens: z.array(z.object({
    kind: z.enum(["channel", "memory"]), name: z.string().max(80), expires: isoish, days_left: z.number().int(),
  })).max(40),
});
export type ReliabilityInput = z.infer<typeof reliabilityInput>;

// ---------------------------------------------------------------------------
// Compliance officer
// ---------------------------------------------------------------------------

export const INVOICE_PROBLEMS = ["tax", "igst_in_state", "cgst_sgst_out_of_state", "total"] as const;

export const complianceInput = z.object({
  week: z.string().max(20),
  billing: z.object({
    seller_name: z.string().max(200),
    gstin_set: z.boolean(),
    gstin_format_ok: z.boolean(),
    gstin_matches_state: z.boolean(),
    state_code: z.string().max(4).nullable(),
    address_set: z.boolean(),
    sac_code: z.string().max(10).nullable(),
    gst_rate: z.number().int().nullable(),
  }),
  invoice_errors: z.array(z.object({
    number: z.string().max(40), kind: z.string().max(20),
    taxable_paise: z.number().int(), gst_rate: z.number().int(),
    cgst_paise: z.number().int(), sgst_paise: z.number().int(), igst_paise: z.number().int(), total_paise: z.number().int(),
    intra_state: z.boolean(),
    problems: z.array(z.enum(INVOICE_PROBLEMS)).max(4),
  })).max(20),
  numbering: z.array(z.object({
    series: z.string().max(20), kind: z.string().max(20), issued: z.number().int(), highest: z.number().int(),
    counter: z.number().int(), missing: z.array(z.number().int()).max(20), repeated: z.number().int(),
  })).max(20),
  paid_without_invoice: z.number().int(),
  refunded_without_credit_note: z.number().int(),
  marketing_emails_30d: z.number().int(),
});
export type ComplianceInput = z.infer<typeof complianceInput>;

// ---------------------------------------------------------------------------
// Sales and finance clerk
// ---------------------------------------------------------------------------

const orderRef = z.string().max(12);
const paise = z.number().int();

export const financeInput = z.object({
  ist_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  first_of_month: z.boolean(),
  paid_without_invoice: z.array(z.object({ order: orderRef, course: z.string().max(80), total_paise: paise, paid_at: isoish.nullable() })).max(20),
  stuck_orders: z.array(z.object({ order: orderRef, provider: z.string().max(20).nullable(), total_paise: paise, expired_at: isoish })).max(20),
  payment_events: z.array(z.object({
    id: z.number().int(), provider: z.string().max(20), type: z.string().max(60), order: orderRef.nullable(),
    received_at: isoish, error: z.string().max(200).nullable(),
  })).max(20),
  manual_orders: z.array(z.object({
    order: orderRef, course: z.string().max(80), total_paise: paise, created_at: isoish, same_amount: z.number().int(),
  })).max(30),
  gst_export: z.array(z.object({
    period: z.string().max(20), kind: z.string().max(20), buyer_state: z.string().max(10), count: z.number().int(),
    taxable_paise: paise, cgst_paise: paise, sgst_paise: paise, igst_paise: paise, total_paise: paise,
  })).max(200),
  payouts: z.array(z.object({
    affiliate_id: z.string().max(40), payout_status: z.enum(["requested", "approved"]).nullable(),
    payout_paise: paise.nullable(), requested_at: isoish.nullable(), available_paise: paise,
  })).max(100),
  min_payout_paise: paise.nullable(),
});
export type FinanceInput = z.infer<typeof financeInput>;
