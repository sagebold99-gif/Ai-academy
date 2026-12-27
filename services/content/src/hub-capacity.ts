import { z } from "zod";
import { DEFAULT_LIVE_RESERVE } from "./budget.js";
import { onHubDashboard, withoutTrailingSlashes, type LlmOptions } from "./llm.js";

/**
 * The LLM hub's capacity check (GET /v1/capacity, rushipanchal2/llm-hub dashboard/src/capacity.ts; see
 * docs/automation/agents-24x7.md, "Capacity check"). One call at the start of a run says how many calls the academy's
 * app has left today, how many of them background work may still use, how much the free providers behind each route
 * have left, and whether a route is failing. The worker uses it to size and hold bulk work; live work (tutor, help
 * desk and their checks) is never held or shrunk.
 *
 * Only through the hub dashboard (a hubk_ key). Older hubs answer 404: then the answer is null and everything works
 * as before. The key and the person's email are never logged or kept (the email is dropped when parsing).
 */

const num = z.number().finite();
const count = num.catch(0);
const spend = z.object({ used: count, limit: count, left: count });

/** Parses each item on its own, so one odd item doesn't drop the list. */
const lenientList = <T extends z.ZodTypeAny>(item: T, max: number) =>
  z.array(z.unknown()).catch([]).transform((xs) =>
    xs.flatMap((x) => {
      const p = item.safeParse(x);
      return p.success ? [p.data as z.output<T>] : [];
    }).slice(0, max));

const provider = z.object({
  provider: z.string().max(60),
  model: z.string().max(120),
  routes: z.array(z.string().max(60)).max(20).catch([]),
  paid_from: z.string().max(20).catch("free tier"),
  requests_today: num.nullable().catch(null),
  requests_left: num.nullable().catch(null),
  tokens_left: num.nullable().catch(null),
  used_share: num.nullable().catch(null),
});

const route = z.object({
  route: z.string().max(60),
  calls_24h: count,
  failed_24h: count,
  fell_back_24h: count,
  failed_last_15_min: count,
  calls_last_15_min: count,
});

export const capacitySchema = z.object({
  object: z.literal("hub.capacity"),
  day: z.string().max(20).catch(""),
  // Only the counts: the person's email is not kept.
  person: spend.nullable().catch(null),
  app: spend.nullable().catch(null),
  background: z.object({ share: num.nullable().catch(null), stops_at: count, used_by_jobs_today: count, left: num }).nullable().catch(null),
  providers: lenientList(provider, 40),
  analytics_error: z.unknown().transform((v) => (typeof v === "string" && v ? v.slice(0, 200) : null)),
  routes: lenientList(route, 20),
  warnings: lenientList(z.string().transform((s) => s.slice(0, 300)), 20),
});
export type HubCapacity = z.infer<typeof capacitySchema>;
export type ProviderRoom = HubCapacity["providers"][number];

let memo: Promise<HubCapacity | null> | null = null;

/** Forgets the memoized answer (tests). */
export function resetCapacityMemo(): void {
  memo = null;
}

/**
 * The hub's capacity, once per process run (memoized). Null when the worker doesn't talk to the hub dashboard, or on
 * any error (404 from an older hub, a timeout, an answer that doesn't parse): callers then behave as before.
 */
export function fetchCapacity(llm: LlmOptions | null, opts: { timeoutMs?: number } = {}): Promise<HubCapacity | null> {
  if (!llm || !onHubDashboard(llm)) return Promise.resolve(null);
  return (memo ??= readCapacity(llm, opts.timeoutMs ?? 10_000));
}

async function readCapacity(llm: LlmOptions, timeoutMs: number): Promise<HubCapacity | null> {
  try {
    const doFetch = llm.fetchImpl ?? fetch;
    const headers: Record<string, string> = { authorization: `Bearer ${llm.apiKey}`, "user-agent": "ai-academy-content/1.0" };
    if (llm.idToken) headers["x-serverless-authorization"] = `Bearer ${await llm.idToken()}`;
    const res = await doFetch(`${withoutTrailingSlashes(llm.baseUrl)}/capacity`, { method: "GET", headers, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return null;
    const parsed = capacitySchema.safeParse(await res.json());
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Sizing and holding
// ---------------------------------------------------------------------------

/** Jobs that serve a person waiting for an answer, and the checks on that chain: never held or shrunk. */
export const LIVE_JOBS: ReadonlySet<string> = new Set([
  "tutor-answer", "tutor-instant", "support-reply", "dispatch", "quality-check", "safety-screen", "health-probe",
]);

/** Model-calling work that is not live (the marketing, learning and other teams of ops.llm_jobs): sized by capacity. */
export const BULK_JOBS: ReadonlySet<string> = new Set([
  "summarise", "research-plan", "brand-draft", "video-render", "community", "email-draft", "campaign-plan",
  "course-draft", "assessment-draft", "curriculum-review", "grading-draft", "instructor-check",
  "admissions-suggest",
]);

/**
 * Non-urgent work that waits a run when the hub says its route is failing or its free providers are nearly used:
 * the learning backlog (lesson drafts and the filler, exam question pools, the review rota, which the night top-up
 * also feeds) and marketing drafting (social post drafts, research picks).
 */
export const HOLDABLE_JOBS: ReadonlySet<string> = new Set([
  "course-draft", "assessment-draft", "curriculum-review", "brand-draft", "research-plan",
]);

export { DEFAULT_LIVE_RESERVE };

/** A provider counts as nearly used at this share of its free daily limit (the hub warns at 0.8). */
export const NEAR_LIMIT = 0.9;

/** A route counts as failing when this share of its last 15 minutes failed, over at least FAILING_MIN_CALLS calls. */
export const FAILING_SHARE = 0.2;
export const FAILING_MIN_CALLS = 5;

/**
 * Calls background or bulk work may still make today: at most background.left, and never more than what the app
 * (and the key's person) has left less the live reserve. Infinity when there is no capacity answer.
 */
export function bulkRoom(cap: HubCapacity | null, liveReserve: number): number {
  if (!cap) return Infinity;
  const appLeft = Math.min(cap.app?.left ?? Infinity, cap.person?.left ?? Infinity);
  const bg = cap.background?.left ?? Infinity;
  const room = Math.min(bg, appLeft - Math.max(0, liveReserve));
  return Number.isFinite(room) ? Math.max(0, Math.floor(room)) : Infinity;
}

const nearlyUsed = (p: ProviderRoom): boolean =>
  (p.requests_left !== null && p.requests_left <= 0) ||
  (p.tokens_left !== null && p.tokens_left <= 0) ||
  (p.used_share !== null && p.used_share >= NEAR_LIMIT);

/**
 * Why non-urgent work on `route` should wait this run, or null: the hub's call log shows the route failing, or every
 * free-tier provider behind it is nearly used (providers paid from a credit, such as Cerebras's trial and Nebius,
 * are not counted on for big batches, so they don't keep a route open).
 */
export function holdReason(cap: HubCapacity | null, route: string | null): string | null {
  if (!cap || !route) return null;
  const r = cap.routes.find((x) => x.route === route);
  if (r && r.calls_last_15_min >= FAILING_MIN_CALLS && r.failed_last_15_min / r.calls_last_15_min >= FAILING_SHARE) {
    return `hub warns route ${route} is failing (${r.failed_last_15_min} of its last ${r.calls_last_15_min} calls in 15 minutes)`;
  }
  if (cap.warnings.some((w) => w.startsWith(`${route} failed `))) return `hub warns route ${route} is failing`;
  const free = cap.providers.filter((p) => p.routes.includes(route) && p.paid_from !== "credit");
  if (free.length > 0 && free.every(nearlyUsed)) {
    return `the free providers on route ${route} have nearly used today's limit (${free.map((p) => p.provider).join(", ")})`;
  }
  return null;
}

export type CapacityGate = {
  /** The hub's answer for this run, or null (no hub dashboard, an older hub, an error). */
  readonly capacity: HubCapacity | null;
  /** The bulk room left in this run: bulkRoom less the calls this run has made since the check. */
  room(): number;
  /** How many calls a job may make now: its team's share left, and for bulk work also the hub's room. Live: unchanged. */
  allow(job: string, teamLeft: number): number;
  /** Why a non-urgent job waits this run, or null. Live and other urgent work: always null. */
  hold(job: string, route: string | null): string | null;
  /** Counts calls this run hands the hub (all of them: live calls use the app's day too). */
  spent(n: number): void;
};

/** The gate for one run, from the hub's answer and the live reserve (ops.llm_live_reserve(), or 150). */
export function capacityGate(capacity: HubCapacity | null, liveReserve: number = DEFAULT_LIVE_RESERVE): CapacityGate {
  const start = bulkRoom(capacity, liveReserve);
  let used = 0;
  const room = () => (Number.isFinite(start) ? Math.max(0, start - used) : Infinity);
  return {
    capacity,
    room,
    allow(job, teamLeft) {
      if (LIVE_JOBS.has(job) || !BULK_JOBS.has(job)) return teamLeft;
      return Math.max(0, Math.min(teamLeft, room()));
    },
    hold(job, route) {
      if (!HOLDABLE_JOBS.has(job)) return null;
      return holdReason(capacity, route);
    },
    spent(n) {
      if (n > 0) used += n;
    },
  };
}

/** A gate that changes nothing (no capacity answer). */
export const openGate = (): CapacityGate => capacityGate(null);

// ---------------------------------------------------------------------------
// The snapshot for the morning report and Admin > Agent team
// ---------------------------------------------------------------------------

/** What the worker keeps of an answer (ops.hub_capacity_save): counts, providers' room, warnings. No email, no key. */
export type CapacitySnapshot = {
  day: string;
  app: { used: number; limit: number; left: number } | null;
  background: { left: number; stops_at: number; used_by_jobs_today: number } | null;
  bulk_left: number | null;
  live_reserve: number;
  providers: { provider: string; model: string; routes: string[]; paid_from: string; requests_left: number | null; tokens_left: number | null; used_share: number | null }[];
  warnings: string[];
  analytics_error: boolean;
};

export function capacitySnapshot(cap: HubCapacity, liveReserve: number): CapacitySnapshot {
  const room = bulkRoom(cap, liveReserve);
  return {
    day: cap.day,
    app: cap.app ? { used: cap.app.used, limit: cap.app.limit, left: cap.app.left } : null,
    background: cap.background ? { left: cap.background.left, stops_at: cap.background.stops_at, used_by_jobs_today: cap.background.used_by_jobs_today } : null,
    bulk_left: Number.isFinite(room) ? room : null,
    live_reserve: liveReserve,
    providers: cap.providers.slice(0, 30).map((p) => ({
      provider: p.provider, model: p.model, routes: p.routes.slice(0, 8), paid_from: p.paid_from,
      requests_left: p.requests_left, tokens_left: p.tokens_left, used_share: p.used_share,
    })),
    warnings: cap.warnings.slice(0, 10),
    analytics_error: cap.analytics_error !== null,
  };
}

/** One log line for a run: counts only. */
export function capacityLine(cap: HubCapacity, room: number): string {
  const app = cap.app ? `app ${cap.app.used} of ${cap.app.limit} used today` : "no app on the key";
  const bg = cap.background ? `, background ${cap.background.left} left` : "";
  const bulk = Number.isFinite(room) ? `, bulk work may use ${room}` : "";
  return `hub capacity: ${app}${bg}${bulk}, ${cap.warnings.length} warning(s)`;
}
