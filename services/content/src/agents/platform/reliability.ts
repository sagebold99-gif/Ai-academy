import type { Handler } from "../runtime.js";
import { reliabilityInput, type Finding, type ReliabilityInput, type Severity } from "./contracts.js";
import { reportResult } from "./report.js";

/**
 * Ops and reliability (platform operations): the daily health check (weekly before migration 20261226700000). The
 * scanner (ops.scan_reliability) collects the facts; this turns them into findings by fixed rules, with no model, and
 * hands a report to the superadmin when there is at least one.
 */

/** Health checks that the beats and agent facts below already cover in more detail. */
const COVERED = new Set(["clock", "backup", "restore", "private-model", "agents"]);

const hours = (m: number) => Math.round(m / 60);
const days = (m: number) => Math.round(m / 1440);

function beatFinding(b: ReliabilityInput["beats"][number]): Finding | null {
  const okAge = b.ok_age_minutes ?? null;
  switch (b.key) {
    case "clock":
      if (!b.present) return { severity: "medium", area: "Clock and backups", text: "The clock has never ticked: scheduled work only runs from GitHub's slow schedule." };
      if ((b.age_minutes ?? 0) > 15) return { severity: "high", area: "Clock and backups", text: `The clock last ticked ${hours(b.age_minutes ?? 0)} hour(s) ago.` };
      return null;
    case "backup":
      if (!b.present || okAge === null) return { severity: "high", area: "Clock and backups", text: "No backup has ever been saved." };
      if (okAge > 26 * 60) return { severity: "high", area: "Clock and backups", text: `The last good backup is ${hours(okAge)} hours old.` };
      return null;
    case "restore":
      if (!b.present || okAge === null) return { severity: "medium", area: "Clock and backups", text: "A backup has never been restored and checked." };
      if (okAge > 35 * 1440) return { severity: "medium", area: "Clock and backups", text: `The last restore test was ${days(okAge)} days ago.` };
      return null;
    case "route:hub-private":
      if (!b.present || okAge === null) return { severity: "low", area: "Models", text: "The private model route has not been tested yet." };
      if (okAge > 7 * 60) return { severity: "medium", area: "Models", text: `The private model route last answered ${hours(okAge)} hours ago.` };
      return null;
    default:
      return null;
  }
}

export function reliabilityFindings(f: ReliabilityInput): Finding[] {
  const out: Finding[] = [];
  const when = f.period === "day" ? "in the last day" : "this week";
  for (const b of f.beats) {
    const x = beatFinding(b);
    if (x) out.push(x);
  }
  for (const a of f.agents) {
    out.push(a.stopped
      ? { severity: "high", area: "Agents", text: `${a.name} stopped after failing${a.last_error ? `: ${a.last_error}` : "."}` }
      : { severity: "medium", area: "Agents", text: `${a.name} failed ${a.failures} runs in a row${a.last_error ? `: ${a.last_error}` : "."}` });
  }
  for (const h of f.health) {
    if (!h.ok && !COVERED.has(h.key)) {
      out.push({ severity: "medium", area: "Health checks", text: `${h.label}: failing${h.detail ? ` (${h.detail})` : ""}.` });
    }
  }
  for (const j of f.clock_jobs) out.push({ severity: "medium", area: "Jobs", text: `The clock could not start ${j.key}: ${j.last_error ?? "no reason given"}.` });
  for (const s of f.scanners) out.push({ severity: "medium", area: "Jobs", text: `Scanner ${s.key} (${s.agent}) failed: ${s.last_error ?? "no reason given"}.` });
  const dead = f.dead_emails.reduce((n, d) => n + d.n, 0);
  if (dead > 0) {
    out.push({
      severity: "medium", area: "Email",
      text: `${dead} email(s) gave up ${when}: ${f.dead_emails.map((d) => `${d.template} ${d.n}`).join(", ")}.`,
    });
  }
  for (const t of f.failed_tasks) {
    const sev: Severity = t.n >= 5 ? "medium" : "low";
    out.push({ severity: sev, area: "Agent tasks", text: `${t.n} ${t.type} task(s) failed ${when}.` });
  }
  for (const t of f.tokens) {
    const what = t.kind === "channel" ? `The ${t.name} sign-in` : `Token ${t.name}`;
    const sev: Severity = t.days_left <= 3 ? "high" : "medium";
    out.push({
      severity: sev, area: "Sign-ins and tokens",
      text: t.days_left < 0 ? `${what} ended on ${t.expires}.` : `${what} ends on ${t.expires} (${t.days_left} day(s) left).`,
    });
  }
  return out;
}

export function reliabilityHandler(): Handler {
  return async (task) => {
    const f = reliabilityInput.parse(task.input);
    const findings = reliabilityFindings(f);
    const title = f.period === "day" ? `Daily health check ${f.week}` : `Weekly health check ${f.week}`;
    return reportResult({ findings, title, output: { week: f.week, period: f.period ?? "week" } });
  };
}
