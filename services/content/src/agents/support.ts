import { supportAnswer, supportReplyInput, type SupportReplyInput } from "./contracts.js";
import { askModel, DATA_RULE } from "./model.js";
import { memoryNotes, type Handler, type TaskContext } from "./runtime.js";
import type { LlmOptions } from "../llm.js";
import { helpNotesHandler } from "./help-notes.js";
import { withPersona } from "@academy/shared/personas";

export const SUPPORT_PROMPT = "support-reply@3";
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
    const t = supportReplyInput.parse(task.input);
    const notes = new Set(memoryNotes(ctx.memory).map((n) => n.key));
    const a = await askModel({ llm, system: SUPPORT_SYSTEM, user: buildSupportMessage(t, ctx), schema: supportAnswer });
    const used = [...new Set(a.value.used_notes.filter((k) => notes.has(k)))].slice(0, 10);
    const confident = a.value.confident && used.length > 0 && t.category !== "billing";
    const base = { ticket_id: t.ticket_id, user_id: t.user_id, subject: t.subject, body: t.body, category: t.category, urgent: t.urgent };
    return {
      output: { confident, used_notes: used, round: t.round ?? 0, _meta: { prompt: SUPPORT_PROMPT, route: llm.model, model: a.model } },
      handoffs: [{ type: "quality.check", input: { ...base, reply: a.value.reply, used_notes: used, confident } }],
    };
  };
}
