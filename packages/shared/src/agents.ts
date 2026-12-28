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
  "queued", "running", "done", "failed", "cancelled", "awaiting_owner", "approved", "rejected", "sent_back", "handled",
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
  handled: "Finished by the agents",
};

/** What each task type is, in words, for Admin > Approvals. Keys match ops.task_types. */
export const TASK_TYPE_LABEL: Record<string, string> = {
  "intake.help": "New help ticket",
  "support.reply": "Help desk reply draft",
  "quality.check": "Quality check",
  "support.send": "Help reply to send",
  "owner.report": "Report for you",
  // Step R4 (docs/automation/r4-agents.md).
  "safety.screen": "Trust and safety screen of a help request",
  "safety.hold": "Help request held by Trust and safety",
  "reliability.check": "Daily health check",
  "compliance.check": "Daily compliance check",
  "finance.check": "Daily finance check",
  "grading.draft": "Draft feedback for a submitted assignment",
  "grading.share": "Suggested feedback and points for the instructor",
  "assessment.exam": "Draft a final exam for a course with none",
  "assessment.quiz": "Draft questions for an empty quiz",
  "assessment.pool": "Draft more questions for a final exam's pool",
  "assessment.save": "Save drafted exam or quiz questions",
  "curriculum.review": "Review a changed draft course, or a published course on the monthly rota",
  "instructor.check": "Checklist for an instructor",
  "instructor.send": "Email a checklist to an instructor",
  "admissions.suggest": "Pick courses for a new sign-up",
  "admissions.send": "Email course suggestions to a new sign-up",
  "design.card": "Preview and check a post's image card",
  "community.pull": "Fetch new YouTube and Instagram comments",
  "community.sort": "Label a comment and draft a reply",
  "community.reply": "Reply to a public comment",
  "community.post": "Post an approved comment reply",
  "email.draft": "Write the weekly newsletter",
  "email.campaign": "Weekly newsletter to subscribers",
  // Occasion campaigns (docs/automation/campaigns.md).
  "campaign.plan": "Write the banner line and announcement for an occasion campaign",
  "campaign.launch": "Discount campaign to start",
  "campaign.announce": "Offer email to subscribers who asked for offers",
  "campaign.review": "Review a finished campaign's numbers",
  // Standing daily work (docs/automation/agents-24x7.md, "Standing work").
  "support.notes": "Draft new help notes from the course list",
  "help.notes": "New help notes for the Help desk",
  // The specialists' tools and routine answers (docs/automation/desk-tools.md).
  "support.answer": "Routine help reply, sent by the agents",
  "support.open": "Needs your answer",
  "resources.find": "Look on the web for a lesson's extra resources",
  "resources.share": "Web resources for a lesson",
  // The front office (docs/automation/operations.md).
  "payment.answer": "Answer a payment question from the person's orders",
  "onboarding.answer": "Answer a question on signing in, starting, progress or certificates",
  "mail.answer": "Answer an email from someone with no account",
  "facts.check": "Check a reply against fresh records",
  "admissions.check": "Check a course suggestion before it is emailed",
  "mail.send": "Reply to an email from someone with no account",
  "site.publish": "AI news and paper write-ups for the site",
  // Work the superadmin can hand over (docs/automation/hand-overs.md).
  "assessment.check": "Answer drafted exam questions from the lessons",
  "notes.check": "Look for new help notes' facts on the course pages",
  "discussion.answer": "Answer a course question from the lessons",
  "discussion.check": "Check Ada's answer to a course question",
  "discussion.reply": "Ada's answer to a course question",
  "fault.check": "Test a lesson's page and video",
  "fault.reply": "What to try, for a lesson that was tested",
};

/**
 * The agent whose work an outward task carries, for its name and picture on Approvals. The database has no agent for
 * outward types, because the academy carries them out, not an agent. A report can come from several, so it isn't here.
 */
export const OUTWARD_TASK_AUTHOR: Record<string, string> = {
  "support.send": "support-desk",
  "support.open": "support-desk",
  "mail.send": "admissions-advisor",
  "resources.share": "tutor",
  "discussion.reply": "tutor",
  "fault.reply": "reliability",
  "safety.hold": "trust-safety",
  "grading.share": "grading-assistant",
  "assessment.save": "assessment-designer",
  "instructor.send": "instructor-success",
  "admissions.send": "admissions-advisor",
  "community.reply": "community",
  "email.campaign": "email-marketer",
  "campaign.launch": "campaign-manager",
  "campaign.announce": "campaign-manager",
};

/** Outward types the superadmin can send back with a note (ops.task_types.revise_type is set). */
export const SEND_BACK_TYPES: ReadonlySet<string> = new Set([
  "support.send", "support.open", "safety.hold", "grading.share", "instructor.send", "admissions.send", "community.reply", "email.campaign",
  "campaign.launch", "fault.reply",
]);

/**
 * What the superadmin can hand over on Admin > Approvals > Handed over (docs/automation/hand-overs.md): the switches of
 * ops.hand_over_actions(), in the page's order. Every one is off until they turn it on.
 */
export const HAND_OVERS = [
  "owner.report", "assessment.draft", "help.notes", "instructor.send", "grading.share", "discussion.reply", "fault.reply",
] as const;
export type HandOver = (typeof HAND_OVERS)[number];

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
  // Phase A of docs/automation/agents-24x7.md: SQL runs from the clock, recorded as the Orchestrator's.
  "plan-day": { agent: "orchestrator", items: null },
  "night-top-up": { agent: "orchestrator", items: null },
  "morning-report": { agent: "orchestrator", items: null },
  "plan-week": { agent: "planner", items: null },
  "course-draft": { agent: "course-assistant", items: "drafted" },
  "tutor-answer": { agent: "tutor", items: "answered" },
  "learner-nudges": { agent: "learner-success", items: "queued" },
  "payment-answer": { agent: "finance-clerk", items: "done" },
  "onboarding-answer": { agent: "learner-success", items: "done" },
  "mail-answer": { agent: "admissions-advisor", items: "done" },
  "assessment-check": { agent: "quality-gate", items: "done" },
  "notes-check": { agent: "quality-gate", items: "done" },
  "discussion-check": { agent: "quality-gate", items: "done" },
  "discussion-answer": { agent: "tutor", items: "done" },
  "fault-check": { agent: "reliability", items: "done" },
  "facts-check": { agent: "quality-gate", items: "done" },
  "admissions-check": { agent: "quality-gate", items: "done" },
  "lesson-resources": { agent: "tutor", items: "done" },
  // Version 2 runtime (docs/automation/v2-runtime.md).
  dispatch: { agent: "dispatcher", items: "done" },
  "support-reply": { agent: "support-desk", items: "done" },
  "help-notes": { agent: "support-desk", items: "notes" },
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
  "campaign-plan": { agent: "campaign-manager", items: "done" },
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
