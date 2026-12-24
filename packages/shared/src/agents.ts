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

/** Agent team version 2 (docs/automation/departments.md). Keys match ops.departments. */
export const DEPARTMENTS = [
  "executive", "academics", "student-success", "instructor-relations", "marketing", "finance", "platform-ops",
] as const;
export type Department = (typeof DEPARTMENTS)[number];
export const DEPARTMENT_LABEL: Record<Department, string> = {
  executive: "Executive office",
  academics: "Academics",
  "student-success": "Student success",
  "instructor-relations": "Instructor relations",
  marketing: "Marketing and growth",
  finance: "Finance and compliance",
  "platform-ops": "Platform operations",
};

/** Task states of the v2 runtime (ops.tasks), and the words the admin pages use for them. */
export const TASK_STATES = [
  "queued", "running", "done", "failed", "cancelled", "awaiting_owner", "approved", "rejected", "sent_back",
] as const;
export type TaskState = (typeof TASK_STATES)[number];
export const TASK_STATE_LABEL: Record<TaskState, string> = {
  queued: "Waiting for its agent",
  running: "Being worked on",
  done: "Done",
  failed: "Failed",
  cancelled: "Cancelled",
  awaiting_owner: "Waiting for you",
  approved: "Approved and carried out",
  rejected: "Rejected",
  sent_back: "Sent back",
};

/** What each task type is, in words, for Admin > Approvals. Keys match ops.task_types. */
export const TASK_TYPE_LABEL: Record<string, string> = {
  "intake.help": "New help ticket",
  "support.reply": "Help desk reply draft",
  "quality.check": "Quality check",
  "support.send": "Help reply to send",
  "owner.report": "Report for you",
  // Step R4: each group adds its types below.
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
  // Version 2 runtime (docs/automation/v2-runtime.md).
  dispatch: { agent: "dispatcher", items: "done" },
  "support-reply": { agent: "support-desk", items: "done" },
  "quality-check": { agent: "quality-gate", items: "done" },
  audit: { agent: "auditor", items: null },
  // Step R4 (docs/automation/r4-agents.md).
  "safety-screen": { agent: "trust-safety", items: "done" },
  "reliability-check": { agent: "reliability", items: "done" },
  "compliance-check": { agent: "compliance", items: "done" },
  "finance-check": { agent: "finance-clerk", items: "done" },
  "assessment-draft": { agent: "assessment-designer", items: "done" },
  "curriculum-review": { agent: "curriculum-reviewer", items: "done" },
  "instructor-check": { agent: "instructor-success", items: "done" },
  "grading-draft": { agent: "grading-assistant", items: "done" },
  "admissions-suggest": { agent: "admissions-advisor", items: "done" },
  "design-card": { agent: "designer", items: "done" },
  community: { agent: "community", items: "done" },
  "email-draft": { agent: "email-marketer", items: "done" },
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
