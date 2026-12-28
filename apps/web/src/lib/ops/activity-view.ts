import { OUTWARD_TASK_AUTHOR, TASK_STATE_LABEL, TASK_TYPE_LABEL } from "@academy/shared/agents";
import { persona } from "@academy/shared/personas";
import type { Activity, ActivityAgent, Json, Trace, TraceStep } from "@/lib/database.types";

/** Admin > Agent activity in words (docs/automation/agent-activity.md). Pure, so the tests cover it without a page. */

export const PERIODS = [
  { days: 1, label: "24 hours" },
  { days: 7, label: "7 days" },
  { days: 30, label: "30 days" },
] as const;
export const periodOf = (v: unknown): number => PERIODS.find((p) => String(p.days) === v)?.days ?? 7;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Seconds in the largest unit that keeps it short: "3 sec", "2 min", "1.5 hours", "2 days". */
export function span(s: number | null | undefined): string | null {
  if (s === null || s === undefined || !Number.isFinite(s) || s < 0) return null;
  if (s < 1) return "under 1 sec";
  if (s < 90) return `${Math.round(s)} sec`;
  if (s < 90 * 60) return `${Math.round(s / 60)} min`;
  const h = s / 3600;
  if (h < 36) return `${h < 10 ? Math.round(h * 10) / 10 : Math.round(h)} hours`;
  return plural(Math.round(h / 24), "day");
}
export const between = (a: string | null, b: string | null): number | null => (a && b ? (Date.parse(b) - Date.parse(a)) / 1000 : null);

/** Who is at either end of a hand-off. The superadmin reads the page, so "owner" is "You" for them. */
export function partyName(key: string, isOwner: boolean): string {
  if (key === "person") return "Someone writes in";
  if (key === "schedule") return "The schedule";
  if (key === "owner") return isOwner ? "You" : "The superadmin";
  return persona(key)?.name ?? key;
}

const STUCK: Record<Activity["stuck"][number]["reason"], (name: string) => string> = {
  failed: () => "used up its tries. Try it again, or leave it, on Approvals",
  claim_over: (n) => `was started and never came back. ${n} takes it up again at the next run`,
  agent_stopped: (n) => `waits: ${n} stopped after failing 3 runs in a row`,
  agent_off: (n) => `waits: ${n} is switched off`,
  agent_waits: (n) => `waits: ${n} can't work yet`,
  stop_switch: () => "is held by the stop switch",
  slow: (n) => `has waited over an hour for ${n}`,
};
export function stuckText(s: Activity["stuck"][number]): string {
  return `${TASK_TYPE_LABEL[s.type] ?? s.type} ${STUCK[s.reason](persona(s.agent)?.name ?? s.agent)}.`;
}

export type KindRow = { type: string; came: number; asIs: number; edited: number; sentBack: number; rejected: number; waiting: number; handled: number };
/** What reached the superadmin, by kind of work, most first. */
export function byKind(decided: Activity["decided"]): KindRow[] {
  const out = new Map<string, KindRow>();
  for (const d of decided) {
    const k = out.get(d.type) ?? { type: d.type, came: 0, asIs: 0, edited: 0, sentBack: 0, rejected: 0, waiting: 0, handled: 0 };
    k.asIs += d.as_is; k.edited += d.edited; k.sentBack += d.sent_back; k.rejected += d.rejected; k.waiting += d.waiting; k.handled += d.handled ?? 0;
    k.came = k.asIs + k.edited + k.sentBack + k.rejected + k.waiting;
    out.set(d.type, k);
  }
  return [...out.values()].sort((a, b) => b.came - a.came || b.handled - a.handled || a.type.localeCompare(b.type));
}

export type Verdict = { asIs: number; edited: number; rejected: number; sentBack: number; waiting: number };
/** What the superadmin decided about each agent's work. The type names the author; a report is by whoever handed it over. */
export function verdicts(decided: Activity["decided"]): Map<string, Verdict> {
  const out = new Map<string, Verdict>();
  for (const d of decided) {
    // Approving a report only marks it read, so it says nothing about the work.
    if (d.type === "owner.report") continue;
    const key = OUTWARD_TASK_AUTHOR[d.type] ?? d.giver;
    const v = out.get(key) ?? { asIs: 0, edited: 0, rejected: 0, sentBack: 0, waiting: 0 };
    v.asIs += d.as_is; v.edited += d.edited; v.rejected += d.rejected; v.sentBack += d.sent_back; v.waiting += d.waiting;
    out.set(key, v);
  }
  return out;
}
export function verdictText(v: Verdict | undefined): string | null {
  if (!v) return null;
  const parts = [
    v.asIs && `${v.asIs} approved as written`, v.edited && `${v.edited} changed first`, v.sentBack && `${v.sentBack} sent back`,
    v.rejected && `${v.rejected} rejected`, v.waiting && `${v.waiting} waiting`,
  ].filter(Boolean);
  return parts.length ? parts.join(", ") : null;
}

/** Agents with tasks in the period first, then the rest with a line on what they did instead. */
export function splitAgents(agents: ActivityAgent[]): { busy: ActivityAgent[]; quiet: ActivityAgent[] } {
  const tasks = (a: ActivityAgent) => (a.work ? a.work.done + a.work.failed + a.work.open : 0);
  return { busy: agents.filter((a) => tasks(a) > 0).sort((a, b) => tasks(b) - tasks(a)), quiet: agents.filter((a) => tasks(a) === 0) };
}
export function quietText(a: ActivityAgent): string {
  if (a.stopped_at) return "Stopped after failing 3 runs in a row.";
  if (!a.on) return "Switched off.";
  if (a.waiting_on) return `Can't work yet: ${a.waiting_on}.`;
  if (!a.runs) return "No runs in this time.";
  return `${plural(a.runs.runs, "run")}${a.runs.items ? `, ${plural(a.runs.items, "item")} done` : ", nothing to do"}${a.runs.failed ? `, ${a.runs.failed} failed` : ""}.`;
}

const SCOPE: Record<string, string> = {
  team: "team notes", "dept:student-success": "Student success notes", "dept:marketing": "Marketing notes", "course:@course": "the course's review", "learner:@user": "the learner's notes",
};
export const scopeName = (s: string): string => SCOPE[s] ?? s;

// ---------------------------------------------------------------------------
// One piece of work, step by step
// ---------------------------------------------------------------------------
const LOOKED_AT: Record<string, string> = {
  lesson: "the lesson", learning: "their courses and progress", certificates: "their certificates", orders: "their orders", catalogue: "the course list", site: "site faults",
};
/** The look-ups a step used, each named once. Help pages and help notes are counted, not listed. */
export function lookedAt(tools: Json | undefined): string | null {
  const keys = strings(tools);
  const pages = keys.filter((k) => k.startsWith("page:")).length;
  const notes = keys.filter((k) => /^(help|faq)\./.test(k)).length;
  const parts = [...keys.filter((k) => k in LOOKED_AT).map((k) => LOOKED_AT[k]!), pages && plural(pages, "help page"), notes && plural(notes, "help note")].filter(Boolean);
  return parts.length ? parts.join(", ") : null;
}
const strings = (v: Json | undefined): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** What came of a step, in a sentence without its subject ("Passed every check"). */
export function stepResult(s: TraceStep, isOwner: boolean): string {
  const r = s.result;
  const you = isOwner ? "You" : "The superadmin";
  if (s.outward) {
    if (s.state === "handled") return s.type === "owner.report" ? "Filed: nothing new in it" : `Finished without ${isOwner ? "you" : "the superadmin"}`;
    if (s.state === "awaiting_owner") {
      const why = typeof r.waits === "string" ? `: ${r.waits.replace(/\.$/, "")}` : "";
      return `${isOwner ? "Waiting for you" : "Waiting for the superadmin"}${why}`;
    }
    if (s.state === "approved") return s.type === "owner.report" ? `${you} read it` : r.edited === true ? `${you} changed it, then approved` : `${you} approved it`;
    if (s.state === "sent_back") return `${you} sent it back with a note`;
    if (s.state === "rejected") return `${you} rejected it`;
  }
  if (s.state !== "done") return TASK_STATE_LABEL[s.state];
  if (typeof r.skipped === "string") return `Skipped. ${r.skipped}`;
  if (s.type === "intake.help") return `Sorted as ${String(r.category ?? "other")}${r.urgent === true ? ", urgent" : ""}${r.method === "rule" ? ", by the fixed rules" : ""}`;
  if (s.type === "safety.screen") return r.held === true ? "Held it for a person" : "Cleared it";
  if (s.type === "support.answer") return r.sent === true ? `Sent it without ${isOwner ? "you" : "the superadmin"}` : "Put it on Approvals";
  if (typeof r.tested === "string") return `Tested the lesson${typeof r.why === "string" ? `. ${r.why.replace(/\.$/, "")}` : ""}`;
  if (typeof r.covered === "boolean") return r.covered ? "Answered it from the lessons" : "Left it to the instructor";
  if (r.handed_over === true) return "Passed it to a person: Ada had tried already";
  if (typeof r.decision === "string") {
    if (r.decision === "reply") return "Filled a reply from the records";
    if (r.decision === "pass") return "Not theirs, so it went to the Help desk";
    return `Left it to a person${typeof r.why === "string" ? `: ${r.why.replace(/\.$/, "")}` : ""}`;
  }
  if (typeof r.passed === "boolean") {
    if (r.passed) return s.type === "curriculum.review" ? "Nothing to fix" : "Passed every check";
    if (typeof r.findings === "number") return `Found ${plural(r.findings, "thing")} to fix`;
    return "Did not pass";
  }
  if (typeof r.questions === "number") return `Wrote ${plural(r.questions, "question")}`;
  if (typeof r.confident === "boolean") return r.confident ? "Wrote a reply" : s.type === "support.reply" ? "Found no full answer" : "Done";
  return "Done";
}
export const stepFindings = (s: TraceStep): string[] => (s.result.passed === false ? strings(s.result.findings) : []);

/** How a step went: the wait before it, the time on it, tries, model and prompt. */
export function stepFacts(s: TraceStep): string[] {
  const wait = span(between(s.created_at, s.outward ? s.ended_at : s.started_at));
  const took = s.outward ? null : span(between(s.started_at, s.ended_at));
  return [
    wait && `waited ${wait}`, s.tries > 1 ? plural(s.tries, "try", "tries") : null, took && (s.tries > 1 ? `took ${took} in all` : `took ${took}`),
    s.model ? `model ${s.model.replace(/^@cf\//, "").split("/").at(-1)}` : s.outward || !s.started_at ? null : "no model",
    s.model && s.prompt ? `prompt ${s.prompt}` : null, s.persona ? `persona ${s.persona}` : null,
  ].filter((x): x is string => Boolean(x));
}

export type TraceState = { label: string; tone: "default" | "secondary" | "destructive" };
export function traceState(t: Trace, isOwner: boolean): TraceState {
  const has = (...st: TraceStep["state"][]) => t.steps.some((s) => st.includes(s.state));
  if (has("failed")) return { label: "Failed", tone: "destructive" };
  if (has("queued", "running")) return { label: "In progress", tone: "default" };
  if (has("awaiting_owner")) return { label: isOwner ? "Waiting for you" : "Waiting for the superadmin", tone: "default" };
  return { label: "Finished", tone: "secondary" };
}
export function traceTitle(t: Trace): string {
  const first = t.steps[0];
  const what = first ? (TASK_TYPE_LABEL[first.type] ?? first.type) : "Work";
  return t.course ? `${what}: ${t.course}` : what;
}
/** "Disha, Raksha, Sam, Vera, Sam": the agents in the order they had it, and the superadmin where it reached them. */
export function tracePath(t: Trace, isOwner: boolean): string {
  const names = t.steps.map((s) => (s.outward ? (isOwner ? "you" : "the superadmin") : (persona(s.agent ?? "")?.name ?? s.agent ?? "?")));
  return names.filter((n, i) => n !== names[i - 1]).join(", ");
}
