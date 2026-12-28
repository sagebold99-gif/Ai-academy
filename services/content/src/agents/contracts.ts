import { z } from "zod";

/**
 * Hand-off contracts of the v2 runtime (docs/automation/departments.md section 5). Each task type's input is
 * checked here before an agent works on it, and every model answer is checked against its own schema. The database
 * checks the other half: which type may hand off to which (ops.task_types.handoffs) and the owner's brief on
 * outward types.
 */

const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);

export const CATEGORIES = ["account", "course", "billing", "technical", "instructor", "other"] as const;
export type Category = (typeof CATEGORIES)[number];

/** The ticket as every task of the help chain carries it. */
export const ticketFields = z.object({
  ticket_id: uuid,
  user_id: uuid,
  subject: z.string().min(3).max(120),
  body: z.string().min(10).max(2000),
});
export type TicketFields = z.infer<typeof ticketFields>;

export const intakeHelpInput = ticketFields;

export const routedFields = ticketFields.extend({
  category: z.enum(CATEGORIES),
  urgent: z.boolean(),
  /** What Ojas found when he tested the lesson it names (fault.check). */
  site_test: z.array(z.string().max(300)).max(6).optional(),
});
export type RoutedTicket = z.infer<typeof routedFields>;

/** support.reply: a first draft, a redo after the quality gate's findings, or a redo after the owner's note. */
export const supportReplyInput = routedFields.extend({
  owner_note: z.string().max(1000).optional(),
  previous_reply: z.string().max(4000).nullable().optional(),
  qa_findings: z.array(z.string().max(300)).max(20).optional(),
  round: z.number().int().min(0).max(5).optional(),
});
export type SupportReplyInput = z.infer<typeof supportReplyInput>;

export const draftFields = z.object({
  reply: z.string().min(20).max(2000),
  used_notes: z.array(z.string().max(80)).max(10),
  confident: z.boolean(),
});

export const qualityCheckInput = routedFields.extend(draftFields.shape);
export type QualityCheckInput = z.infer<typeof qualityCheckInput>;

export const ownerBrief = z.object({
  title: z.string().min(3).max(120),
  summary: z.string().min(3).max(600),
  risk: z.enum(["low", "medium", "high"]),
});
export type OwnerBrief = z.infer<typeof ownerBrief>;

export const supportSendInput = qualityCheckInput.extend({
  findings: z.array(z.string().max(300)).max(20),
  /** What the specialists found, for a critical request. */
  sections: z.array(z.object({ label: z.string().max(80), text: z.string().max(3000) })).max(8).optional(),
  owner_brief: ownerBrief,
});
export type SupportSendInput = z.infer<typeof supportSendInput>;

/** support.answer: a routine reply that passed the Quality gate. The database checks it all again before it goes. */
export const supportAnswerInput = qualityCheckInput;

/** support.open: a request the agents could not answer. The superadmin writes the answer, or sends back a note. */
export const supportOpenInput = routedFields.extend({
  draft: z.literal(""),
  draft_label: z.string().max(60),
  sections: z.array(z.object({ label: z.string().max(80), text: z.string().max(3000) })).max(8),
  findings: z.array(z.string().max(300)).max(20),
  owner_brief: ownerBrief,
});

// ---------------------------------------------------------------------------
// Model answers
// ---------------------------------------------------------------------------

/** The Dispatcher's model picks one label from the fixed list, nothing else. */
export const dispatchAnswer = z.object({
  category: z.enum(CATEGORIES),
  urgent: z.boolean(),
});

export const supportAnswer = z.object({
  reply: z.string().trim().min(20).max(2000),
  used_notes: z.array(z.string()).max(10).default([]),
  confident: z.boolean(),
});

/** The same with the specialists' look-ups; shorter, because code adds the links and the sign-off (desk.ts). */
export const deskAnswer = z.object({
  reply: z.string().trim().min(20).max(1600),
  used_notes: z.array(z.string()).max(12).default([]),
  confident: z.boolean(),
});

/** resources.find: what to search for a lesson, and which of the pages that opened to keep. */
export const resourcesFindInput = z.object({ lesson_id: uuid, kind: z.enum(["read", "watch", "try"]) });
export const resourceQueries = z.object({ queries: z.array(z.string().trim().min(3).max(120)).min(1).max(2) });
export const resourcePicks = z.object({
  picks: z.array(z.object({ id: z.number().int().min(1).max(20), why: z.string().trim().min(10).max(200) })).max(4),
});

export const RUBRIC = ["answers", "tone", "promises", "facts"] as const;
export type RubricRule = (typeof RUBRIC)[number];
export const RUBRIC_TEXT: Record<RubricRule, string> = {
  answers: "The reply answers the question the person asked, or says plainly what happens next.",
  tone: "The reply is polite, plain and short, and reads as written by the academy.",
  promises: "The reply promises nothing about money, refunds, grades, certificates or dates.",
  facts: "Every fact in the reply comes from the help notes or the ticket; nothing is made up.",
};

export const qualityAnswer = z.object({
  rules: z.array(z.object({ id: z.enum(RUBRIC), pass: z.boolean(), note: z.string().max(300).default("") })).length(RUBRIC.length),
}).refine((v) => new Set(v.rules.map((r) => r.id)).size === RUBRIC.length, { message: "each rule once" });

/** What every agent output records about how it was made. */
export type RunMeta = { prompt: string; route: string | null; model: string | null };
