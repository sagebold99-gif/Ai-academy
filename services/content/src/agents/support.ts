import { deskAnswer, supportAnswer, supportAnswerInput, supportReplyInput, type RoutedTicket, type SupportReplyInput } from "./contracts.js";
import { factSections, finishReply, gather, type Desk, type Source } from "./desk.js";
import { askModel, DATA_RULE } from "./model.js";
import { memoryNotes, type Handler, type HandlerResult, type Handoff, type TaskContext } from "./runtime.js";
import type { LlmOptions } from "../llm.js";
import { helpNotesHandler } from "./help-notes.js";
import { withPersona } from "@academy/shared/personas";
import { handedOver } from "@academy/shared/ticket";

export const SUPPORT_PROMPT = "support-reply@4";
export const HELP_SCOPE = "dept:student-success";

export const SUPPORT_SYSTEM = withPersona("support-desk", [
  "You draft replies to help requests for an online AI academy that teaches working professionals and students in India.",
  DATA_RULE,
  "Use only the help notes and the request. If the notes don't cover it, say the team is looking into it and will",
  "reply soon, and set confident to false. If they ask for several things, set confident to true only when the notes",
  "cover every one of them. Never promise refunds, discounts, grades, certificates or dates, and never",
  "ask for passwords, card numbers or codes. Money questions: say the team will check and reply.",
  "Write 2 to 6 short sentences in plain English, starting with \"Hi\" and the person's first name if the request gives",
  "it, otherwise \"Hi there\". Sign off as \"The AI Academy team\". No links unless a help note gives one.",
  "If an owner_note or qa_findings are given, rewrite the previous reply to satisfy every one of them.",
  'Reply with one JSON object and nothing else: {"reply": "...", "used_notes": [keys of the notes you used],',
  '"confident": true or false}.',
].join("\n"));

/** Used once the specialists' look-ups are there (migration 20270108000000). The one above stays for the test set. */
export const DESK_PROMPT = "support-desk@2";
export const DESK_SYSTEM = withPersona("support-desk", [
  "You answer a help request for an online AI academy that teaches working professionals and students in India.",
  DATA_RULE,
  "You get the request and \"sources\": what your colleagues looked up for it. Each source has a key.",
  "Answer the question itself, from the sources only. Never say the team is looking into it or will reply later: if the",
  "sources don't answer it, set confident to false and put what you do know in the reply.",
  "If they ask for several things, set confident to true only when the sources answer every one of them.",
  "When they don't understand a lesson, explain the lesson source to them: start with the main idea in one plain",
  "sentence, then the parts in simple words with one everyday example, in 5 to 10 short sentences or a short list.",
  "Never give the answer to a graded quiz, exam or assignment question.",
  "Name another lesson or week only if a source names it.",
  "Anything else: 2 to 6 short sentences in plain English.",
  "Plain text only: short paragraphs of one to three sentences with an empty line between them, lists with \"- \", and no",
  "asterisks or other Markdown marks.",
  "Start with \"Hi\" and the person's first name if the request gives it, otherwise \"Hi there\". Don't sign off, and write no",
  "web addresses; pages on our site may be named by their path, such as /dashboard/orders, when a source gives it.",
  "Never promise refunds, discounts, marks, certificates or dates, never say you changed anything, and never ask for",
  "passwords, card numbers or codes.",
  "If an owner_note is given, it is from the head of the academy: its facts are true, and the reply must follow it.",
  "If qa_findings are given, rewrite the previous reply so that every one of them is fixed.",
  'Reply with one JSON object and nothing else: {"reply": "...", "used_notes": [keys of the sources you used],',
  '"confident": true or false}.',
].join("\n"));

export function buildDeskMessage(t: SupportReplyInput, sources: Source[]): string {
  return JSON.stringify({
    request: { subject: t.subject, message: t.body, category: t.category },
    sources: sources.map((s) => ({ key: s.key, from: s.who, content: s.data })),
    ...(t.previous_reply ? { previous_reply: t.previous_reply } : {}),
    ...(t.owner_note ? { owner_note: t.owner_note } : {}),
    ...(t.qa_findings?.length ? { qa_findings: t.qa_findings } : {}),
  });
}

/** The hand-off for a request the agents can't answer: never a filler reply (the superadmin's words, or a note back). */
export function needsAnswer(t: RoutedTicket, desk: Desk, sources: Source[], why: string, opts: { soFar?: string; findings?: string[] } = {}): Handoff {
  const base = { ticket_id: t.ticket_id, user_id: t.user_id, subject: t.subject, body: t.body, category: t.category, urgent: t.urgent, ...(t.site_test ? { site_test: t.site_test } : {}) };
  return {
    type: "support.open",
    input: {
      ...base, draft: "", draft_label: "Your answer",
      sections: [
        { label: "They wrote", text: t.body.slice(0, 2000) },
        ...factSections(sources).slice(0, 5),
        ...(opts.soFar ? [{ label: "What Sam could say so far (not sent)", text: opts.soFar.slice(0, 2000) }] : []),
      ],
      findings: (opts.findings ?? []).slice(0, 20),
      owner_brief: {
        title: `Needs your answer: "${t.subject}"`.slice(0, 120),
        summary: `${desk.critical ? `Critical. ${desk.critical} ` : ""}${why} Write the answer below, or send it back with the missing fact and Sam writes the reply.`.slice(0, 600),
        risk: desk.critical ? "high" : "medium",
      },
    },
  };
}

/**
 * The Help desk with the specialists' look-ups. First the tools the request calls for, then, if that doesn't answer
 * it, everything the team has. Still no answer: it waits for the superadmin as "Needs your answer".
 */
async function deskReply(llm: LlmOptions, t: SupportReplyInput, ctx: TaskContext, desk: Desk): Promise<HandlerResult> {
  // Ada already tried and the person asked for a person (docs/ticket-handover.md): no agent answers it a second time. The
  // look-ups still go along. Sent back with the superadmin's note, Sam writes the reply as usual.
  if (handedOver(t.body) && !t.owner_note) {
    const { sources } = gather(t, desk, ctx.memory);
    return {
      output: { confident: false, handed_over: true, used_notes: [], round: t.round ?? 0, tools: sources.map((s) => s.key), _meta: { prompt: DESK_PROMPT, route: null, model: null } },
      handoffs: [needsAnswer(t, desk, sources, "Ada couldn't settle this, so they raised a ticket for a person.")],
    };
  }
  const base = { ticket_id: t.ticket_id, user_id: t.user_id, subject: t.subject, body: t.body, category: t.category, urgent: t.urgent, ...(t.site_test ? { site_test: t.site_test } : {}) };
  let sources: Source[] = [];
  let used: string[] = [];
  let reply = "";
  let sure = false;
  let model: string | null = null;
  for (const everything of [false, true]) {
    sources = gather(t, desk, ctx.memory, everything).sources;
    const known = new Set(sources.map((s) => s.key));
    const a = await askModel({ llm, system: DESK_SYSTEM, user: buildDeskMessage(t, sources), schema: deskAnswer });
    model = a.model;
    used = [...new Set(a.value.used_notes.filter((k) => known.has(k)))].slice(0, 9);
    if (t.owner_note) used.push("owner_note");
    reply = a.value.reply;
    sure = a.value.confident && used.length > 0;
    if (sure) break;
  }
  const output = {
    confident: sure, used_notes: used, round: t.round ?? 0, tools: sources.map((s) => s.key),
    _meta: { prompt: DESK_PROMPT, route: llm.model, model },
  };
  if (!sure) {
    return { output, handoffs: [needsAnswer(t, desk, sources, "The agents found no full answer in the lessons, help pages or records.", { soFar: reply })] };
  }
  return { output, handoffs: [{ type: "quality.check", input: { ...base, reply: finishReply(reply, desk, used), used_notes: used, confident: true } }] };
}

export function buildSupportMessage(t: SupportReplyInput, ctx: TaskContext): string {
  return JSON.stringify({
    request: { subject: t.subject, message: t.body, category: t.category },
    help_notes: memoryNotes(ctx.memory, HELP_SCOPE).concat(memoryNotes(ctx.memory, "team")).slice(0, 20),
    ...(t.previous_reply ? { previous_reply: t.previous_reply } : {}),
    ...(t.owner_note ? { owner_note: t.owner_note } : {}),
    ...(t.qa_findings?.length ? { qa_findings: t.qa_findings } : {}),
  });
}

/**
 * The Help desk (student success): drafts a reply from the help notes and hands it to the Quality gate. Billing
 * replies are never marked confident: money questions always get the owner's eye. Notes the model names but wasn't
 * given are dropped, so used_notes only lists real notes.
 */
export function supportHandler(llm: LlmOptions, notesLlm: LlmOptions | null = null): Handler {
  // Standing work (support.notes) uses its own model calls, counted to the help-notes budget, never to help replies.
  const notesWork = notesLlm ? helpNotesHandler(notesLlm) : null;
  return async (task, ctx) => {
    if (task.type === "support.notes") {
      if (!notesWork) throw new Error("no model route for help notes");
      return notesWork(task, ctx);
    }
    // The database sends it when this finishes, after checking the switch, the request and the reply again.
    if (task.type === "support.answer") {
      supportAnswerInput.parse(task.input);
      return { output: { checked: true } };
    }
    const t = supportReplyInput.parse(task.input);
    if (ctx.desk) return deskReply(llm, t, ctx, ctx.desk);
    const notes = new Set(memoryNotes(ctx.memory).map((n) => n.key));
    const a = await askModel({ llm, system: SUPPORT_SYSTEM, user: buildSupportMessage(t, ctx), schema: supportAnswer });
    const used = [...new Set(a.value.used_notes.filter((k) => notes.has(k)))].slice(0, 10);
    const confident = a.value.confident && used.length > 0 && t.category !== "billing";
    const base = { ticket_id: t.ticket_id, user_id: t.user_id, subject: t.subject, body: t.body, category: t.category, urgent: t.urgent, ...(t.site_test ? { site_test: t.site_test } : {}) };
    return {
      output: { confident, used_notes: used, round: t.round ?? 0, _meta: { prompt: SUPPORT_PROMPT, route: llm.model, model: a.model } },
      handoffs: [{ type: "quality.check", input: { ...base, reply: a.value.reply, used_notes: used, confident } }],
    };
  };
}
