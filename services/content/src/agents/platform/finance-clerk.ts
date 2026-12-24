import type { Handler } from "../runtime.js";
import { financeInput, type FinanceInput, type Finding, type Section } from "./contracts.js";
import { fitLines, inr, reportResult, rupees } from "./report.js";

/**
 * Sales and finance clerk (finance and compliance): the daily money check, by fixed rules, with no model. It
 * suggests; it never marks money as received or paid. Payments are recorded only by a person in Admin > Billing and
 * payouts in Admin > Referrals. It reports when something needs a look, and on the first IST day of a month (the GST
 * export for the month that ended).
 */

/** YYYY-MM-DD in India's time. */
export function istDate(iso: string | null): string {
  if (!iso) return "?";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

export function financeFindings(f: FinanceInput): Finding[] {
  const out: Finding[] = [];
  for (const o of f.paid_without_invoice) {
    out.push({ severity: "high", area: "Invoices", text: `Order ${o.order} (${o.course}, ${inr(o.total_paise)}) is paid but has no invoice.` });
  }
  for (const o of f.stuck_orders) {
    out.push({
      severity: "medium", area: "Gateway orders",
      text: `Order ${o.order} (${o.provider ?? "gateway"}, ${inr(o.total_paise)}) is still open after its window closed on ${istDate(o.expired_at)}: check the gateway before anything else.`,
    });
  }
  for (const e of f.payment_events) {
    out.push(e.error
      ? { severity: "high", area: "Payment events", text: `Event ${e.id} (${e.provider} ${e.type}${e.order ? `, order ${e.order}` : ""}) failed: ${e.error}.` }
      : { severity: "medium", area: "Payment events", text: `Event ${e.id} (${e.provider} ${e.type}${e.order ? `, order ${e.order}` : ""}) has waited over an hour unprocessed.` });
  }
  if (f.manual_orders.length > 0) {
    const ambiguous = f.manual_orders.filter((o) => o.same_amount > 1).length;
    out.push({
      severity: "low", area: "Direct payments",
      text: `${f.manual_orders.length} direct UPI or bank order(s) wait to be matched${ambiguous ? `; ${ambiguous} share an amount with another order, so match those by order number` : ""}.`,
    });
  }
  const open = f.payouts.filter((p) => p.payout_status);
  if (open.length > 0) {
    const total = open.reduce((n, p) => n + (p.payout_paise ?? 0), 0);
    out.push({ severity: "medium", area: "Payouts", text: `${open.length} payout request(s) wait, ${inr(total)} in all.` });
  }
  if (f.first_of_month) {
    out.push({ severity: "low", area: "Monthly export", text: `The GST export for the month that ended is ready (${f.gst_export.length} row(s)).` });
  }
  return out;
}

export function matchesSection(f: FinanceInput): Section | null {
  if (f.manual_orders.length === 0) return null;
  const lines = [
    "Look for these amounts in the UPI or bank statement. People quote the order number. Record a payment only in Admin > Billing, against that order.",
    ...f.manual_orders.map((o) =>
      `- ${o.order}: ${inr(o.total_paise)}, ${o.course}, placed ${istDate(o.created_at)}${o.same_amount > 1 ? ` (${o.same_amount} open orders have this amount: match by order number only)` : ""}`),
  ];
  return { label: "Payments to match", text: fitLines(lines) };
}

export const GST_HEADER = "period,kind,buyer_state,count,taxable_inr,cgst_inr,sgst_inr,igst_inr,total_inr";

export function gstCsv(f: FinanceInput): string {
  const rows = f.gst_export.map((r) => [
    r.period, r.kind, r.buyer_state, String(r.count),
    rupees(r.taxable_paise), rupees(r.cgst_paise), rupees(r.sgst_paise), rupees(r.igst_paise), rupees(r.total_paise),
  ].map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(","));
  return fitLines([GST_HEADER, ...rows]);
}

export function payoutSection(f: FinanceInput): Section | null {
  if (f.payouts.length === 0) return null;
  const min = f.min_payout_paise;
  const lines = [
    "A suggestion only: pay outside the app, then mark each payout paid in Admin > Referrals with the bank reference.",
    ...f.payouts.map((p) => {
      if (p.payout_status === "approved") return `- ${p.affiliate_id}: pay ${inr(p.payout_paise ?? 0)} (approved ${istDate(p.requested_at)})`;
      if (p.payout_status === "requested") return `- ${p.affiliate_id}: approve, then pay ${inr(p.payout_paise ?? 0)} (asked ${istDate(p.requested_at)})`;
      return `- ${p.affiliate_id}: ${inr(p.available_paise)} available, not asked for yet${min !== null && p.available_paise < min ? ` (below the ${inr(min)} minimum)` : ""}`;
    }),
  ];
  const batch = f.payouts.filter((p) => p.payout_status).reduce((n, p) => n + (p.payout_paise ?? 0), 0);
  if (batch > 0) lines.push(`Batch total for the open requests: ${inr(batch)}.`);
  return { label: "Payout batch (by affiliate)", text: fitLines(lines) };
}

export function financeHandler(): Handler {
  return async (task) => {
    const f = financeInput.parse(task.input);
    const findings = financeFindings(f);
    const extra: Section[] = [];
    const m = matchesSection(f);
    if (m) extra.push(m);
    if (f.gst_export.length > 0) extra.push({ label: "GST export (CSV, last month and this month to date)", text: gstCsv(f) });
    const p = payoutSection(f);
    if (p) extra.push(p);
    return reportResult({
      findings, title: `Finance check ${f.ist_date}`, extraSections: extra,
      output: { ist_date: f.ist_date, first_of_month: f.first_of_month, gst_rows: f.gst_export.length },
    });
  };
}
