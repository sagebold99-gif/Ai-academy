import { askModel } from "../model.js";
import type { Handler, HandlerResult, Handoff, TaskContext } from "../runtime.js";
import type { LlmOptions } from "../../llm.js";
import type { PersonaKey } from "@academy/shared/personas";
import { factsCheckInput, mailInput, officeInput, type MailInput, type OfficeInput } from "./contracts.js";
import type { AnswerFacts } from "./facts.js";
import { ASK_TEXT, ASKS_PROMPT, asksAnswer, asksSystem, SECOND_LOOK_PROMPT, SECOND_LOOK_SYSTEM, secondLook, type Ask } from "./intents.js";
import { recordSections, renderReply } from "./replies.js";
import { hardStop, stopReason } from "./stops.js";

/**
 * The front office (docs/automation/operations.md): the Finance clerk answers payment questions, Learner success the
 * onboarding ones and the Admissions advisor emails from people with no account. The model only names what is asked; the
 * reply is filled from the records, and the Quality gate checks it with fresh records before the database sends it.
 */
export type Decision =
  | { kind: "reply"; asks: Ask[]; reply: string }
  | { kind: "person"; asks: Ask[]; why: string }
  | { kind: "pass"; asks: Ask[] };

type Request = { subject: string; body: string; from_name?: string | null | undefined };

/** Everything after the model named the asks. Pure, so the accuracy test (evals/office) runs exactly this. */
export function decide(asks: readonly Ask[], request: Request, a: AnswerFacts, opts: { site: string | null; mail: boolean }): Decision {
  const wanted = [...new Set(asks)];
  const stop = a.stop ?? stopReason(`${request.subject}\n${request.body}`);
  if (hardStop(stop)) return { kind: "person", asks: wanted, why: stop! };
  if (wanted.includes("needs_person")) return { kind: "person", asks: wanted, why: "It needs a person to act or decide." };
  if (wanted.includes("other")) return opts.mail ? { kind: "person", asks: wanted, why: "It asks something the public pages don't settle." } : { kind: "pass", asks: wanted };
  if (wanted.length > 3) return { kind: "person", asks: wanted, why: "It asks many things at once." };
  const r = renderReply(wanted, request, a.facts, { name: request.from_name ?? null, site: opts.mail ? opts.site : null });
  return "reply" in r ? { kind: "reply", asks: wanted, reply: r.reply } : { kind: "person", asks: wanted, why: r.person };
}

export async function nameAsks(llm: LlmOptions, agent: PersonaKey, request: Request): Promise<{ asks: Ask[]; model: string | null }> {
  const r = await askModel({ llm, system: asksSystem(agent), schema: asksAnswer, user: JSON.stringify({ subject: request.subject, message: request.body }) });
  return { asks: r.value.asks, model: r.model };
}

/** The Quality gate's own look: does the reply answer everything they ask, and do they only ask? */
export async function lookAgain(llm: LlmOptions, request: Request, reply: string): Promise<{ findings: string[]; model: string | null }> {
  const r = await askModel({
    llm, system: SECOND_LOOK_SYSTEM, schema: secondLook,
    user: JSON.stringify({ request: { subject: request.subject, message: request.body }, reply }),
  });
  const findings = r.value.missing.map((m) => `Not answered: ${m}`.slice(0, 300));
  if (r.value.wants_action) findings.push("They may want something done, not only an answer.");
  return { findings, model: r.model };
}

const cap = (s: string) => `"${s}"`;
const facts = (ctx: TaskContext): AnswerFacts => {
  if (!ctx.facts) throw new Error("the records for this request could not be read");
  return ctx.facts;
};

/** A help request only the superadmin can answer: an empty box, the facts beside it (support.open). */
function openTicket(t: OfficeInput, a: AnswerFacts, why: string): Handoff {
  return {
    type: "support.open",
    input: {
      ticket_id: t.ticket_id, user_id: t.user_id, subject: t.subject, body: t.body, category: t.category, urgent: t.urgent,
      draft: "", draft_label: "Your answer", findings: [],
      sections: [{ label: "They wrote", text: t.body.slice(0, 2000) }, ...recordSections(a.facts)],
      owner_brief: {
        title: `Needs your answer: ${cap(t.subject)}`.slice(0, 120),
        summary: `${why} Their records are below. Write the answer, or send it back with the missing fact and the Help desk writes the reply.`.slice(0, 600),
        risk: hardStop(why) ? "high" : "medium",
      },
    },
  };
}

/** The same for an email from someone with no account (mail.send). `draft` is empty when no agent could write one. */
function openMail(t: MailInput, why: string, draft = "", findings: string[] = []): Handoff {
  return {
    type: "mail.send",
    input: {
      mail_id: t.mail_id, subject: t.subject, body: t.body, from_name: t.from_name ?? null, from_email: t.from_email ?? null,
      draft, draft_label: draft ? "Reply" : "Your answer", findings,
      to: t.from_name || "Someone with no account",
      sections: [
        ...(t.from_email ? [{ label: "From", text: t.from_email }] : []),
        { label: "They wrote", text: `${t.subject}\n\n${t.body}`.slice(0, 3000) },
        ...(findings.length ? [{ label: "What the Quality gate found", text: findings.join("\n").slice(0, 2000) }] : []),
      ],
      owner_brief: {
        title: `${draft ? "Email reply about" : "Needs your answer:"} ${cap(t.subject)}`.slice(0, 120),
        summary: `${why} ${draft ? "Approving emails the reply." : "Write the answer below and approve to email it, or reject to leave it."}`.slice(0, 600),
        risk: "medium",
      },
    },
  };
}

/** Lekha (payment.answer) and Kiran (onboarding.answer) on a help request. */
export function ticketHandler(llm: LlmOptions, agent: "finance-clerk" | "learner-success"): Handler {
  return async (task, ctx) => {
    const t = officeInput.parse(task.input);
    const a = facts(ctx);
    const early = hardStop(a.stop);
    const named = early ? { asks: [] as Ask[], model: null } : await nameAsks(llm, agent, t);
    const d: Decision = early ? { kind: "person", asks: [], why: a.stop! } : decide(named.asks, t, a, { site: null, mail: false });
    const output = {
      decision: d.kind, asks: d.asks, ...(d.kind === "person" ? { why: d.why } : {}),
      _meta: { prompt: ASKS_PROMPT, route: early ? null : llm.model, model: named.model },
    };
    const base = { ticket_id: t.ticket_id, user_id: t.user_id, subject: t.subject, body: t.body, category: t.category, urgent: t.urgent };
    if (d.kind === "pass") return { output, handoffs: [{ type: "support.reply", input: base }] };
    if (d.kind === "person") return { output, handoffs: [openTicket(t, a, d.why)] };
    return { output, handoffs: [{ type: "facts.check", input: { ...base, asks: d.asks, reply: d.reply } }] };
  };
}

/** Neha on an email from someone with no account: public facts only. */
export function mailHandler(llm: LlmOptions, site: string | null): Handler {
  return async (task, ctx) => {
    const t = mailInput.parse(task.input);
    const a = facts(ctx);
    const early = hardStop(a.stop);
    const named = early ? { asks: [] as Ask[], model: null } : await nameAsks(llm, "admissions-advisor", t);
    const d: Decision = early ? { kind: "person", asks: [], why: a.stop! } : decide(named.asks, t, a, { site, mail: true });
    const output = {
      decision: d.kind, asks: d.asks, ...(d.kind === "person" ? { why: d.why } : {}),
      _meta: { prompt: ASKS_PROMPT, route: early ? null : llm.model, model: named.model },
    };
    if (d.kind !== "reply") return { output, handoffs: [openMail(t, d.kind === "person" ? d.why : "No agent has the facts for this.")] };
    return { output, handoffs: [{ type: "facts.check", input: { ...t, asks: d.asks, reply: d.reply } }] };
  };
}

/**
 * Vera on a filled reply (facts.check): fills it again from records read this minute, then asks the model whether it
 * answers everything. Passed: the database sends it, or lets it wait for the superadmin (ops.done_facts_check). Not
 * passed: it goes to the superadmin with what is wrong.
 */
export function factsCheckHandler(llm: LlmOptions, site: string | null): Handler {
  return async (task, ctx): Promise<HandlerResult> => {
    const t = factsCheckInput.parse(task.input);
    const a = facts(ctx);
    const mail = "mail_id" in t;
    const d = decide(t.asks, t, a, { site, mail });
    if (d.kind !== "reply") {
      const why = d.kind === "person" ? d.why : "No agent has the facts for this.";
      const output = { passed: false, findings: [why], model_review: false, _meta: { prompt: SECOND_LOOK_PROMPT, route: null, model: null } };
      return { output, handoffs: [mail ? openMail(t, why) : openTicket(t, a, why)] };
    }
    const look = await lookAgain(llm, t, d.reply);
    const passed = look.findings.length === 0;
    const output = {
      passed, findings: look.findings, model_review: true, reply: d.reply, facts_md5: a.md5, refreshed: d.reply !== t.reply,
      _meta: { prompt: SECOND_LOOK_PROMPT, route: llm.model, model: look.model },
    };
    if (passed) return { output };
    if (mail) return { output, handoffs: [openMail(t, "The facts are right, but the reply may not answer everything.", d.reply, look.findings)] };
    return {
      output,
      handoffs: [{
        type: "support.send",
        input: {
          ticket_id: t.ticket_id, user_id: t.user_id, subject: t.subject, body: t.body, category: t.category, urgent: t.urgent,
          reply: d.reply, used_notes: [], confident: true, findings: look.findings, sections: recordSections(a.facts),
          owner_brief: {
            title: `Reply about ${cap(t.subject)}`.slice(0, 120),
            summary: `The facts come from their records, but the reply may not answer everything: ${t.asks.map((k) => ASK_TEXT[k]).join("; ")}.`.slice(0, 600),
            risk: "medium",
          },
        },
      }],
    };
  };
}
