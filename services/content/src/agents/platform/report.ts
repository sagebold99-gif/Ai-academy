import type { OwnerBrief } from "../contracts.js";
import type { HandlerResult } from "../runtime.js";
import type { Finding, Section, Severity } from "./contracts.js";

/** Shared by the platform and finance checks: findings become one owner.report for the superadmin. */

export const MAX_SECTIONS = 8;
export const MAX_SECTION_TEXT = 3000;

const RANK: Record<Severity, number> = { high: 3, medium: 2, low: 1 };

export function topSeverity(findings: Finding[]): Severity {
  return findings.reduce<Severity>((top, f) => (RANK[f.severity] > RANK[top] ? f.severity : top), "low");
}

/** Lines that fit one section; what doesn't fit is counted on a last line. */
export function fitLines(lines: string[], max = MAX_SECTION_TEXT): string {
  const out: string[] = [];
  let used = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const reserve = i < lines.length - 1 ? 30 : 0;
    if (used + line.length + 1 + reserve > max) {
      out.push(`(${lines.length - i} more not shown)`);
      break;
    }
    out.push(line);
    used += line.length + 1;
  }
  return out.join("\n").slice(0, max);
}

/** One section per area (in first-seen order), worst first inside each, at most `max` (the rest go in "Other"). */
export function sectionsFor(findings: Finding[], max = MAX_SECTIONS): Section[] {
  const areas: string[] = [];
  for (const f of findings) if (!areas.includes(f.area)) areas.push(f.area);
  const sections = areas.map((area) => ({
    label: area.slice(0, 80),
    text: fitLines(findings
      .filter((f) => f.area === area)
      .sort((a, b) => RANK[b.severity] - RANK[a.severity])
      .map((f) => `- [${f.severity}] ${f.text}`)),
  }));
  if (sections.length <= max) return sections;
  const kept = sections.slice(0, max - 1);
  const rest = sections.slice(max - 1);
  kept.push({ label: "Other", text: fitLines(rest.flatMap((s) => [`${s.label}:`, ...s.text.split("\n")])) });
  return kept;
}

export function counts(findings: Finding[]): { findings: number; high: number; medium: number; low: number } {
  return {
    findings: findings.length,
    high: findings.filter((f) => f.severity === "high").length,
    medium: findings.filter((f) => f.severity === "medium").length,
    low: findings.filter((f) => f.severity === "low").length,
  };
}

/** The finished task: owner.report when there is at least one finding, otherwise {fine: true, ...counts}. */
export function reportResult(opts: {
  findings: Finding[];
  title: string;
  extraSections?: Section[];
  output?: Record<string, unknown>;
}): HandlerResult {
  const { findings, title } = opts;
  const c = counts(findings);
  if (findings.length === 0) return { output: { fine: true, ...c, ...opts.output } };
  const risk: OwnerBrief["risk"] = topSeverity(findings);
  const brief: OwnerBrief = {
    title: `${title}: ${c.findings} to look at`.slice(0, 120),
    summary: [
      `${c.findings} finding${c.findings === 1 ? "" : "s"}`,
      c.high ? `${c.high} high` : "",
      c.medium ? `${c.medium} medium` : "",
      c.low ? `${c.low} low` : "",
    ].filter(Boolean).join(", ").concat(". Approving marks the report read; nothing leaves the academy.").slice(0, 600),
    risk,
  };
  const extra = (opts.extraSections ?? []).slice(0, MAX_SECTIONS - 2);
  const sections = [...sectionsFor(findings, MAX_SECTIONS - extra.length), ...extra];
  return {
    output: { fine: false, ...c, ...opts.output },
    handoffs: [{ type: "owner.report", input: { owner_brief: brief, sections, to: "The superadmin" } }],
  };
}

/** ₹ with two decimals from paise, Indian grouping. */
export function inr(paise: number): string {
  return `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Plain rupees for CSV (no symbol, no grouping). */
export function rupees(paise: number): string {
  const sign = paise < 0 ? "-" : "";
  const p = Math.abs(paise);
  return `${sign}${Math.floor(p / 100)}.${String(p % 100).padStart(2, "0")}`;
}
