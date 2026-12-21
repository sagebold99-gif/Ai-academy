// Agent team (docs/automation/agent-team.md), stage S1. Keys match ops.agents in
// supabase/migrations/20261222200000_ops_s1_orchestrator.sql.

export const SQUADS = ["control", "marketing", "learning", "business"] as const;
export type Squad = (typeof SQUADS)[number];
export const SQUAD_LABEL: Record<Squad, string> = {
  control: "Control",
  marketing: "Marketing and content studio",
  learning: "Learning team",
  business: "Business operations",
};

/**
 * Which agent each worker job belongs to, and which number in the job's result counts as "items done".
 * A job missing here runs without the orchestrator (for example video-sample, which needs no database).
 */
export const AGENT_JOBS = {
  ingest: { agent: "scout", items: "new" },
  summarise: { agent: "writer", items: "saved" },
  "brand-draft": { agent: "writer", items: "drafted" },
  "brand-publish": { agent: "publisher", items: "published" },
  "video-render": { agent: "video-producer", items: "rendered" },
  "video-publish": { agent: "publisher", items: "published" },
  "youtube-publish": { agent: "publisher", items: "posted" },
  "video-insights": { agent: "analyst", items: "measured" },
  "video-cleanup": { agent: "publisher", items: null },
  "ops-digest": { agent: "orchestrator", items: null },
  "plan-week": { agent: "planner", items: null },
  "course-draft": { agent: "course-assistant", items: "drafted" },
  "tutor-answer": { agent: "tutor", items: "answered" },
  "learner-nudges": { agent: "learner-success", items: "queued" },
} as const satisfies Record<string, { agent: string; items: string | null }>;
export type AgentJob = keyof typeof AGENT_JOBS;

export function agentForJob(job: string): { agent: string; items: string | null } | null {
  return Object.prototype.hasOwnProperty.call(AGENT_JOBS, job) ? AGENT_JOBS[job as AgentJob] : null;
}

/** The count a run reports: a number result as is, or the job's named field of a stats object. */
export function itemsDone(job: string, result: unknown): number | null {
  const n = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);
  if (typeof result === "number") return n(result);
  const field = agentForJob(job)?.items;
  if (!field || result === null || typeof result !== "object") return null;
  return n((result as Record<string, unknown>)[field]);
}

/** Inbox row kinds, in the order the inbox shows them. */
export const INBOX_KINDS = ["approve", "todo", "problem"] as const;
export type InboxKind = (typeof INBOX_KINDS)[number];
export const INBOX_KIND_LABEL: Record<InboxKind, string> = {
  approve: "Waiting for your approval",
  todo: "Work only you can do",
  problem: "Needs a look",
};

/** Error text that goes into ops.agent_runs: one line, no URLs or long tokens, at most 300 characters. */
export function safeRunError(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e);
  return raw
    .replace(/https?:\/\/\S+/g, "[link]")
    .replace(/[A-Za-z0-9_\-.]{40,}/g, "[hidden]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300) || "failed";
}
