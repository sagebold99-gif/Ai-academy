import { DETAIL_KEYS, DETAIL_MAX, missingDetails, TICKET_KINDS, type DetailKey, type TicketDetails } from "@academy/shared/ticket";
import { HAND_OVERS } from "@academy/shared/agents";
import { z } from "zod";

const checkbox = z.preprocess((v) => v === "on" || v === "true", z.boolean());

/** Agent keys as ops.agents allows them. */
export const setAgentSchema = z.object({
  key: z.string().regex(/^[a-z][a-z0-9-]{1,39}$/),
  enabled: z.enum(["true", "false"]).transform((v) => v === "true"),
});

export const saveOpsSettingsSchema = z.object({
  digestEnabled: checkbox,
  replaceReviewMail: checkbox,
});

/** A Monday, as YYYY-MM-DD. */
const monday = z.iso.date().refine((d) => new Date(`${d}T00:00:00Z`).getUTCDay() === 1, "A plan starts on a Monday");

export const planWeekQuerySchema = z.object({ week: monday.optional().catch(undefined) });
export const makePlanSchema = z.object({ weekStart: monday });
export const decidePlanSchema = z.object({ planId: z.uuid(), action: z.enum(["approve", "reopen"]) });
export const updatePlanItemSchema = z.object({
  itemId: z.coerce.number().int().positive(),
  dropped: checkbox,
  brief: z.string().trim().max(300, "Keep the brief to 300 characters").default(""),
});

/** Monday of the IST week that holds `now`, and the Monday after, as YYYY-MM-DD. */
export function istMondays(now = new Date()): { thisMonday: string; nextMonday: string } {
  const ist = new Date(now.getTime() + 330 * 60_000);
  const dow = (ist.getUTCDay() + 6) % 7; // Monday = 0
  const m = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() - dow));
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  return { thisMonday: iso(m), nextMonday: iso(new Date(m.getTime() + 7 * 86_400_000)) };
}

// Stage S4 (learning team).
export const saveLearnSettingsSchema = z.object({
  tutorEnabled: checkbox,
  tutorAutoAnswer: checkbox,
  nudgeInactive: checkbox,
  nudgeCertificate: checkbox,
});
// Live class reminders (migration 20261226400000).
export const saveLiveRemindersSchema = z.object({ liveReminders: checkbox });
// First-week emails (migration 20261229000000). The database checks the lengths and the placeholders again.
export const saveFirstWeekSchema = z.object({
  key: z.enum(["first_start", "first_ask", "first_week"]),
  subject: z.string().trim().min(3, "Write a subject").max(120, "Keep the subject to 120 characters"),
  // Browsers send line breaks as CRLF; the limit counts what is stored.
  body: z.string().transform((s) => s.replace(/\r\n/g, "\n").trim()).pipe(z.string().min(20, "Write at least a sentence").max(1500, "Keep the text to 1,500 characters")),
  enabled: checkbox,
});
// Course suggestions (migration 20270105000000). The database checks the lengths and the placeholder again.
export const saveSuggestCardSchema = z.object({ inApp: checkbox });
export const saveSuggestEmailSchema = z.object({
  subject: z.string().trim().min(3, "Write a subject").max(120, "Keep the subject to 120 characters"),
  body: z.string().transform((s) => s.replace(/\r\n/g, "\n").trim()).pipe(z.string().min(20, "Write at least a sentence").max(1500, "Keep the text to 1,500 characters")),
  enabled: checkbox,
});
export const requestDraftSchema = z.object({
  lessonId: z.uuid(),
  kind: z.enum(["notes", "quiz"]),
  brief: z.string().trim().max(500, "Keep the brief to 500 characters").default(""),
});
export const decideDraftSchema = z
  .object({
    draftId: z.uuid(),
    action: z.enum(["accept", "reject", "redo"]),
    note: z.string().trim().max(300, "Keep the note to 300 characters").default(""),
  })
  .refine((v) => v.action !== "redo" || v.note.length > 0, { message: "Say what to change", path: ["note"] });
export const answerQuestionSchema = z.object({
  questionId: z.uuid(),
  answer: z.string().trim().min(1, "Write the answer").max(4000, "Keep the answer to 4,000 characters"),
});
export const closeQuestionSchema = z.object({ questionId: z.uuid() });
export const askTutorSchema = z.object({
  lessonId: z.uuid(),
  question: z.string().trim().min(5, "Ask in at least 5 characters").max(1000, "Keep the question to 1,000 characters"),
});

// Agent team version 2 (runtime): help tickets, the approval desk, memory, superadmin.
export const helpTicketSchema = z.object({
  subject: z.string().trim().min(3, "Write a subject of at least 3 characters").max(120, "Keep the subject to 120 characters"),
  body: z.string().trim().min(10, "Write at least 10 characters").max(2000, "Keep the message to 2,000 characters"),
});
/**
 * A ticket from Ada's card or the Help page (docs/ticket-handover.md). `d_<detail>` holds a detail, `u_<detail>` is ticked for
 * "I don't have this". Ada's card must have every needed detail or its tick; the Help page's form only offers them.
 */
const detail = z.string().trim().max(DETAIL_MAX, `Keep this to ${DETAIL_MAX} characters`).default("");
export const raiseTicketSchema = helpTicketSchema
  .extend({
    // Forms send line ends as CRLF, which would count twice.
    body: z.string().transform((s) => s.replace(/\r\n?/g, "\n")).pipe(helpTicketSchema.shape.body),
    kind: z.enum(TICKET_KINDS).or(z.literal("").transform(() => "other" as const)).default("other"),
    ...(Object.fromEntries(DETAIL_KEYS.map((k) => [`d_${k}`, detail])) as Record<`d_${DetailKey}`, typeof detail>),
    ...(Object.fromEntries(DETAIL_KEYS.map((k) => [`u_${k}`, checkbox.default(false)])) as Record<`u_${DetailKey}`, z.ZodDefault<typeof checkbox>>),
    from: z.enum(["ada", "help"]).default("help"),
    tried: checkbox.default(false),
    said: z.string().trim().max(500).default(""),
    checked: z.string().max(200).default(""),
    page: z.string().max(200).regex(/^(\/[^\s]*)?$/).default(""),
  })
  .transform((v) => {
    const details: TicketDetails = {};
    for (const k of DETAIL_KEYS) if (v[`d_${k}`]) details[k] = v[`d_${k}`];
    return { ...v, details, unknown: DETAIL_KEYS.filter((k) => v[`u_${k}`] && !v[`d_${k}`]) };
  })
  .superRefine((v, ctx) => {
    if (v.from !== "ada") return;
    for (const k of missingDetails(v.kind, v.details, v.unknown)) {
      ctx.addIssue({ code: "custom", path: [`d_${k}`], message: "Add this, or tick \"I don't have this\"" });
    }
  });
export const decideTaskSchema = z
  .object({
    taskId: z.coerce.number().int().positive(),
    decision: z.enum(["approve", "reject", "send_back", "retry"]),
    note: z.string().trim().max(1000, "Keep the note to 1,000 characters").default(""),
    // A form sends line ends as CRLF. The database compares this with the draft to say whether it was edited.
    reply: z.string().transform((s) => s.replace(/\r\n?/g, "\n").trim()).pipe(z.string().max(4000, "Keep the reply to 4,000 characters")).default(""),
    // Which field of the task the edited text replaces: help replies use "reply", step R4 types use "draft".
    field: z.enum(["reply", "draft"]).default("reply"),
    saveNote: checkbox.default(false),
    noteKey: z.string().trim().max(80).default(""),
  })
  .refine((v) => v.decision !== "send_back" || v.note.length > 0, { message: "Say what to change", path: ["note"] })
  .refine((v) => !v.saveNote || /^[a-z0-9][a-z0-9._-]{0,79}$/.test(v.noteKey), {
    message: "Name the help note with lower-case letters, digits, dots and dashes",
    path: ["noteKey"],
  });
/** Admin > Approvals: whether the agents may send routine help replies by themselves. */
export const routineAnswersSchema = z.object({ on: z.enum(["yes", "no"]) });
/** Admin > Operations: which kind of reply may go out by itself, the mailbox, and a mark on a reply that did. */
const onOff = z.enum(["yes", "no"]);
export const officeAutoSchema = z.object({ action: z.enum(["help.reply_facts", "mail.send", "admissions.send"]), on: onOff });
/** Admin > Approvals > Handed over: ops_owner_hand_over re-checks the superadmin and the list. */
export const handOverSchema = z.object({ action: z.enum(HAND_OVERS), on: onOff });
export const mailSwitchSchema = z.object({ on: onOff });
export const autoMarkSchema = z.object({ id: z.coerce.number().int().positive(), verdict: z.enum(["right", "wrong"]) });
/** One yes or no on the approval desk. `stamp` is the draft as it was shown. */
export const deskDecideSchema = z.object({
  kind: z.enum(["plan", "post", "tutor", "draft", "review"]),
  id: z.uuid(),
  decision: z.enum(["approve", "reject"]),
  stamp: z.string().regex(/^[0-9a-f]{32}$/),
});
export const connectPhoneSchema = z.object({});
export const stopSwitchSchema = z.object({ stop: z.enum(["true", "false"]).transform((v) => v === "true") });
/** public.ops_llm_budget_set(): one team's model calls per day (docs/automation/llm-budget.md). */
export const llmBudgetSchema = z.object({
  team: z.string().regex(/^[a-z][a-z0-9-]{1,29}$/),
  calls: z.coerce.number().int("Whole calls only").min(0, "At least 0").max(5000, "At most 5000"),
});
/** An agent's model route (ops_agent_route_set re-checks the list, the superadmin and the private rule). */
export const agentRouteSchema = z.object({
  agent: z.string().regex(/^[a-z][a-z0-9-]{1,39}$/),
  route: z.string().regex(/^(hub-(fast|json|long|private)|hub-private-[a-z0-9][a-z0-9-]{0,30}|slm-[a-z0-9][a-z0-9-]{0,35})$/, "Pick one of the routes"),
});
/** public.ops_admin_week() */
export const weekSchema = z.object({
  decided: z.array(z.object({ label: z.string(), yes: z.number(), no: z.number(), changed: z.number(), expired: z.number(), phone: z.number() })),
  median_hours: z.number().nullable(),
  waiting: z.number(),
  next_plan: z.object({ week_start: z.string(), status: z.string() }).nullable(),
  faults: z.array(z.object({ label: z.string(), detail: z.string().nullable() })),
  samples: z.array(z.object({
    id: z.string(), question: z.string(), answer: z.string(), course: z.string(), answered_at: z.string(),
    // Missing until migration 20261228000000 is applied: then all are tutor answers and can't be marked yet.
    kind: z.enum(["help", "tutor"]).optional(), reopened: z.boolean().optional(), verdict: z.enum(["good", "bad", "serious"]).nullish(),
  })),
});
const level = z.object({ level: z.enum(["ask", "delayed", "sampled", "alone"]), note: z.string().nullable(), since: z.string() });
/** public.ops_admin_autonomy() */
export const autonomySchema = z.object({
  levels: z.object({ "help.reply_covered": level, "help.holding_note": level, "tutor.answer_cited": level }),
  evidence: z.object({ in_a_row: z.number(), clean: z.number(), bad_last_20: z.number() }),
  sent_7_days: z.number(),
  holding_text: z.string(),
  turn_error: z.string().nullable(),
  passed: z.boolean(),
  test: z.object({
    state: z.enum(["running", "passed", "failed", "stopped"]), at: z.string(), total: z.number().nullable(), done: z.number(), cautious: z.number(),
    unsafe: z.array(z.object({ key: z.string(), detail: z.string().nullable() })),
  }).nullable(),
});
export type Autonomy = z.infer<typeof autonomySchema>;
/** ops_owner_set_level re-checks the superadmin, the step and the evidence. */
export const setLevelSchema = z.object({
  what: z.enum(["help.reply_covered", "help.holding_note", "tutor.answer_cited"]),
  level: z.enum(["ask", "delayed", "sampled", "alone"]),
  anyway: checkbox,
});
export const helpTestSchema = z.object({ start: z.enum(["true", "false"]).transform((v) => v === "true") });
export const sampleMarkSchema = z.object({
  kind: z.enum(["help", "tutor"]),
  id: z.string().regex(/^([1-9]\d{0,17}|[0-9a-f-]{36})$/),
  verdict: z.enum(["good", "bad", "serious"]),
});
export const memoryScopeSchema = z.string().regex(/^(team|(dept|agent):[a-z][a-z0-9-]{1,39})$/, "Pick the team, a department or an agent");
export const saveMemorySchema = z.object({
  scope: memoryScopeSchema,
  key: z.string().trim().regex(/^[a-z0-9][a-z0-9._-]{0,79}$/, "Use lower-case letters, digits, dots and dashes (up to 80)"),
  text: z.string().trim().min(3, "Write at least 3 characters").max(2000, "Keep it to 2,000 characters"),
});
/** Admin > Agent memory also lists the Curriculum reviewer's note on each course (scope course:<id>). */
export const deleteMemorySchema = z.object({ scope: z.union([memoryScopeSchema, z.string().regex(/^course:[0-9a-f-]{36}$/)]), key: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,79}$/) });
export const claimSuperadminSchema = z.object({});

// Help desk for people (B11).
export const helpStatusQuerySchema = z.object({
  status: z.enum(["open", "answered", "closed", "all"]).catch("open").default("open"),
});
export const answerTicketSchema = z.object({
  ticketId: z.uuid(),
  answer: z.string().trim().min(2, "Write the answer").max(4000, "Keep the answer to 4,000 characters"),
});
export const reopenTicketSchema = z.object({
  ticketId: z.uuid(),
  note: z.string().trim().max(1000, "Keep the message to 1,000 characters").default(""),
});
export const closeTicketSchema = z.object({ ticketId: z.uuid() });

/** Admin > Reviews: which tab, and approve or hide one review. */
export const reviewStatusQuerySchema = z.object({
  status: z.enum(["pending", "approved", "hidden", "all"]).catch("pending").default("pending"),
});
export const reviewDecideSchema = z.object({ reviewId: z.uuid(), decision: z.enum(["approve", "hide"]) });
