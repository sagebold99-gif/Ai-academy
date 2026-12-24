import type { Handler } from "../runtime.js";
import { complianceInput, type ComplianceInput, type Finding, type Section } from "./contracts.js";
import { inr, reportResult } from "./report.js";

/**
 * Compliance officer (finance and compliance): the daily check (weekly before migration 20261226800000), by fixed rules, with no model. The scanner
 * (ops.scan_compliance) brings billing settings, GST maths, invoice numbering and consent facts; this handler also
 * looks at the policy pages on the live site. A page that answers "not found" is a finding; a page it could not
 * reach is only noted ("could not check"), never reported as missing.
 */

/** The policy pages the academy needs before paid launch (docs/RELEASE-PLAN.md 3.3). None is built yet. */
export const POLICY_PAGES: { path: string; label: string }[] = [
  { path: "/terms", label: "Terms of use" },
  { path: "/privacy", label: "Privacy policy" },
  { path: "/refunds", label: "Refund and cancellation policy" },
  { path: "/contact", label: "Contact page (address, phone, email, grievance officer)" },
];

export type PageCheck = { path: string; label: string; state: "ok" | "missing" | "unknown"; why?: string };

export async function checkPolicyPages(siteUrl: string | null, fetchImpl: typeof fetch, timeoutMs = 10_000): Promise<PageCheck[]> {
  if (!siteUrl) return POLICY_PAGES.map((p) => ({ ...p, state: "unknown", why: "the site's address is not set" }));
  const out: PageCheck[] = [];
  for (const p of POLICY_PAGES) {
    try {
      const res = await fetchImpl(new URL(p.path, siteUrl).toString(), {
        method: "GET", redirect: "follow", signal: AbortSignal.timeout(timeoutMs),
        headers: { "user-agent": "ai-academy-compliance-check" },
      });
      if (res.status >= 200 && res.status < 300) out.push({ ...p, state: "ok" });
      else if (res.status === 404 || res.status === 410) out.push({ ...p, state: "missing" });
      else out.push({ ...p, state: "unknown", why: `the site answered HTTP ${res.status}` });
    } catch {
      out.push({ ...p, state: "unknown", why: "the site did not answer" });
    }
  }
  return out;
}

const PROBLEM_TEXT: Record<ComplianceInput["invoice_errors"][number]["problems"][number], string> = {
  tax: "the tax is not the GST rate of the taxable amount",
  igst_in_state: "it charges IGST to a buyer in the seller's state",
  cgst_sgst_out_of_state: "it splits CGST and SGST for a buyer in another state",
  total: "the total is not the taxable amount plus tax",
};

export function complianceFindings(f: ComplianceInput, pages: PageCheck[]): Finding[] {
  const out: Finding[] = [];
  const b = f.billing;
  const area = "Billing details";
  if (!b.seller_name.trim()) out.push({ severity: "high", area, text: "The seller name is empty." });
  if (!b.gstin_set) out.push({ severity: "high", area, text: "No seller GSTIN is saved: paid checkout stays closed and invoices can't charge GST." });
  else if (!b.gstin_format_ok) out.push({ severity: "high", area, text: "The seller GSTIN is not in the GSTIN format." });
  else if (!b.gstin_matches_state) out.push({ severity: "high", area, text: "The GSTIN does not start with the seller's state code." });
  if (!b.state_code) out.push({ severity: "high", area, text: "The seller's state code is not saved (it decides CGST + SGST or IGST)." });
  if (!b.address_set) out.push({ severity: "medium", area, text: "The seller's address is missing; every GST invoice must show it." });
  if (!b.sac_code || !/^99\d{4}$/.test(b.sac_code)) out.push({ severity: "medium", area, text: `The SAC code "${b.sac_code ?? ""}" is not a 6-digit services code.` });

  for (const i of f.invoice_errors) {
    const expected = Math.round((i.taxable_paise * i.gst_rate) / 100);
    const tax = i.cgst_paise + i.sgst_paise + i.igst_paise;
    const why = i.problems.map((p) => PROBLEM_TEXT[p]).join("; ");
    out.push({
      severity: "high", area: "Invoice GST maths",
      text: `${i.number}: ${why} (taxable ${inr(i.taxable_paise)}, tax ${inr(tax)} where ${i.gst_rate}% is ${inr(expected)}, total ${inr(i.total_paise)}).`,
    });
  }
  for (const n of f.numbering) {
    if (n.repeated > 0) out.push({ severity: "high", area: "Invoice numbers", text: `${n.series}: ${n.repeated} number(s) used twice.` });
    if (n.missing.length > 0) {
      out.push({
        severity: "medium", area: "Invoice numbers",
        text: `${n.series}: numbers missing in the series (${n.missing.join(", ")}${n.missing.length >= 20 ? " and maybe more" : ""}); GST invoices should run without gaps.`,
      });
    }
  }
  if (f.paid_without_invoice > 0) {
    out.push({ severity: "high", area: "Orders", text: `${f.paid_without_invoice} paid order(s) have no invoice.` });
  }
  if (f.refunded_without_credit_note > 0) {
    out.push({ severity: "high", area: "Orders", text: `${f.refunded_without_credit_note} refunded order(s) have no credit note.` });
  }
  if (f.marketing_emails_30d > 0) {
    out.push({
      severity: "medium", area: "Email consent",
      text: `${f.marketing_emails_30d} reminder email(s) to quiet learners went out in 30 days without an unsubscribe link.`,
    });
  }
  for (const p of pages) {
    if (p.state === "missing") out.push({ severity: "medium", area: "Policy pages", text: `${p.label} (${p.path}) is not on the site.` });
  }
  return out;
}

export function complianceHandler(deps: { siteUrl: string | null; fetchImpl: typeof fetch }): Handler {
  return async (task) => {
    const f = complianceInput.parse(task.input);
    const pages = await checkPolicyPages(deps.siteUrl, deps.fetchImpl);
    const unknown = pages.filter((p) => p.state === "unknown");
    const findings = complianceFindings(f, pages);
    const extra: Section[] = unknown.length
      ? [{ label: "Could not check", text: unknown.map((p) => `- ${p.label} (${p.path}): ${p.why ?? "no answer"}`).join("\n") }]
      : [];
    return reportResult({
      findings, title: `Compliance check ${f.week}`, extraSections: extra,
      output: { week: f.week, pages_ok: pages.filter((p) => p.state === "ok").length, could_not_check: unknown.map((p) => p.path) },
    });
  };
}
