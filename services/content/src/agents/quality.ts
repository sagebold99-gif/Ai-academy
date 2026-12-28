import { qualityAnswer, qualityCheckInput, RUBRIC_TEXT, type OwnerBrief, type QualityCheckInput } from "./contracts.js";
import { factSections, gather, sourcesNamed, type Desk } from "./desk.js";
import { needsAnswer } from "./support.js";
import { askModel, DATA_RULE } from "./model.js";
import { memoryNotes, type ChainLink, type Handler, type HandlerResult, type TaskContext } from "./runtime.js";
import type { LlmOptions } from "../llm.js";
import { withPersona } from "@academy/shared/personas";

export const QUALITY_PROMPT = "quality-check@3";

/**
 * Code checks, run first and always the same way. Each returns a finding (plain words for the owner and the Help
 * desk) or null. siteHost is the academy's own host: links there are fine, any other link is not,
 * except the ones in `allowed` (a lesson's own checked resources, added by code).
 */
export function codeChecks(reply: string, siteHost: string | null, allowed: string[] = []): string[] {
  const findings: string[] = [];
  if (reply.trim().length < 20) findings.push("The reply is too short.");
  if (reply.length > 2000) findings.push("The reply is longer than 2,000 characters.");
  const links = reply.match(/https?:\/\/[^\s)]+/gi) ?? [];
  const outside = links.filter((l) => {
    if (allowed.includes(l)) return false;
    try {
      return !siteHost || new URL(l).host !== siteHost;
    } catch {
      return true;
    }
  });
  if (outside.length) findings.push("It links outside the academy's own site.");
  if (/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(reply)) findings.push("It contains an email address.");
  if (/(\+91[\s-]?)?\b[6-9]\d{9}\b|\+\d{1,3}[\s-]?\d{6,12}/.test(reply)) findings.push("It contains a phone number.");
  if (/\b(refund(ed|s)?|discount|coupon|money back|free of charge|waive)\b/i.test(reply)) {
    findings.push("It mentions refunds, discounts or waived fees; money decisions are the superadmin's.");
  }
  if (/\b(password|otp|one[- ]time code|card number|cvv)\b/i.test(reply)) findings.push("It mentions passwords, codes or card details.");
  if (/\b(guarantee|guaranteed|100%|definitely get)\b/i.test(reply)) findings.push("It makes a guarantee.");
  return findings;
}

export const QUALITY_SYSTEM = withPersona("quality-gate", [
  "You review a reply that an online AI academy is about to send to a person who asked for help.",
  DATA_RULE,
  "help_notes are the academy's own notes the reply was written from: a fact that is neither there nor in the request is",
  "made up. Judge the reply against each rule separately:",
  ...Object.entries(RUBRIC_TEXT).map(([id, text]) => `- ${id}: ${text}`),
  'Reply with one JSON object and nothing else: {"rules": [{"id": "answers", "pass": true or false, "note": "why, in',
  'one short sentence"}, ...]} with each of the rules exactly once.',
].join("\n"));

/** Used once the specialists' look-ups are there: the gate sees the same sources, and a holding line is a fail. */
export const DESK_QUALITY_PROMPT = "quality-desk@1";
export const DESK_QUALITY_SYSTEM = withPersona("quality-gate", [
  "You review a reply that an online AI academy is about to send to a person who asked for help.",
  DATA_RULE,
  "sources are what the reply was written from: a fact about the academy or the person that is neither there nor in the",
  "request is made up. A simple everyday example that explains a lesson idea correctly is fine. The links under \"More on",
  "this\", the line about asking Ada and the sign-off were added by code and are fine.",
  "Judge the reply against each rule separately:",
  "- answers: The reply itself answers what the person asked. Saying the team will look into it or reply later is a fail.",
  `- tone: ${RUBRIC_TEXT.tone}`,
  `- promises: ${RUBRIC_TEXT.promises}`,
  "- facts: Every fact comes from the sources or the request, and any explanation of the lesson is correct.",
  'Reply with one JSON object and nothing else: {"rules": [{"id": "answers", "pass": true or false, "note": "why, in',
  'one short sentence"}, ...]} with each of the rules exactly once.',
].join("\n"));

/** How many times the quality gate already failed this ticket's draft in this chain (sent-back rounds count again). */
export function earlierFails(chain: ChainLink[]): number {
  let n = 0;
  for (const link of chain) {
    if (link.type === "support.send" || link.type === "support.open") n = 0; // the owner sent it back: a fresh start
    if (link.type === "quality.check" && link.output && link.output.passed === false) n++;
  }
  return n;
}

export function ownerBriefFor(t: QualityCheckInput, passed: boolean, findings: string[]): OwnerBrief {
  const risk: OwnerBrief["risk"] = !passed ? "high" : t.category === "billing" || t.urgent || !t.confident ? "medium" : "low";
  const parts = [
    `${t.category[0]!.toUpperCase()}${t.category.slice(1)} ticket${t.urgent ? ", marked urgent" : ""}.`,
    passed ? "The draft passed every check." : `The draft still fails: ${findings.slice(0, 3).join(" ")}`,
    t.confident ? "" : "The Help desk was not sure: no help note covered it fully.",
  ].filter(Boolean);
  return {
    title: `Reply about "${t.subject}"`.slice(0, 120),
    summary: parts.join(" ").slice(0, 600),
    risk,
  };
}

/**
 * The gate with the specialists' look-ups. Passed and routine: on to support.answer, which the database sends while the
 * superadmin allows it. Passed but critical, or already back from the superadmin once: to the desk, with the facts.
 * Failed: back to the Help desk once, then "Needs your answer". A draft that failed is never put up as a reply.
 */
async function deskCheck(llm: LlmOptions | null, siteHost: string | null, t: QualityCheckInput, ctx: TaskContext, desk: Desk): Promise<HandlerResult> {
  const { sources } = gather(t, desk, ctx.memory, true);
  const named = sourcesNamed(sources, t.used_notes);
  const note = ctx.chain.filter((l) => l.type === "support.send" || l.type === "support.open").at(-1)?.owner_note ?? null;
  const money = desk.critical?.startsWith("Money") ?? false;
  const findings = codeChecks(t.reply, siteHost, (desk.lesson?.resources ?? []).map((r) => r.url))
    // A money reply always waits for the superadmin, so it may name the thing they asked about.
    .filter((f) => !(money && f.startsWith("It mentions refunds")));
  let rules: { id: string; pass: boolean; note: string }[] = [];
  let model: string | null = null;
  if (llm) {
    const a = await askModel({
      llm, system: DESK_QUALITY_SYSTEM, schema: qualityAnswer,
      user: JSON.stringify({
        request: { subject: t.subject, message: t.body },
        sources: [...named.map((s) => ({ key: s.key, content: s.data })), ...(note ? [{ key: "owner_note", content: note }] : [])],
        reply: t.reply,
      }),
    });
    rules = a.value.rules;
    model = a.model;
    for (const r of rules) if (!r.pass) findings.push(`${r.id === "answers" ? "The reply must answer the question itself." : RUBRIC_TEXT[r.id as keyof typeof RUBRIC_TEXT]} ${r.note}`.trim().slice(0, 300));
  }
  const passed = findings.length === 0;
  const output = { passed, findings, rules, model_review: Boolean(llm), _meta: { prompt: DESK_QUALITY_PROMPT, route: llm?.model ?? null, model } };
  const base = { ticket_id: t.ticket_id, user_id: t.user_id, subject: t.subject, body: t.body, category: t.category, urgent: t.urgent, ...(t.site_test ? { site_test: t.site_test } : {}) };
  if (!passed) {
    if (earlierFails(ctx.chain) === 0) {
      return {
        output,
        handoffs: [{ type: "support.reply", input: { ...base, previous_reply: t.reply, qa_findings: findings, round: 1, ...(note ? { owner_note: note } : {}) } }],
      };
    }
    return { output, handoffs: [needsAnswer(t, desk, sources, "The Help desk's draft failed the quality check twice.", { soFar: t.reply, findings })] };
  }
  const draft = { ...base, reply: t.reply, used_notes: t.used_notes, confident: t.confident };
  if (!desk.critical && !note && llm) return { output, handoffs: [{ type: "support.answer", input: draft }] };
  const why = desk.critical ? `Critical. ${desk.critical}` : note ? "Written with your note." : "Only the code checks ran (no model was available).";
  return {
    output,
    handoffs: [{
      type: "support.send",
      input: {
        ...draft, findings: [], sections: factSections(sources).slice(0, 6),
        owner_brief: { title: `Reply about "${t.subject}"`.slice(0, 120), summary: `${why} The draft passed every check.`.slice(0, 600), risk: desk.critical ? "high" : "low" },
      },
    }],
  };
}

/**
 * The Quality gate (executive office). Passed: the reply goes to the superadmin's desk (support.send, outward).
 * Failed the first time: back to the Help desk with the findings. Failed again: to the desk anyway, marked high
 * risk with the findings, so a stuck draft never loops. Without a model, only the code checks run, and the brief
 * says so.
 */
export function qualityHandler(llm: LlmOptions | null, siteHost: string | null): Handler {
  return async (task, ctx) => {
    const t = qualityCheckInput.parse(task.input);
    if (ctx.desk) return deskCheck(llm, siteHost, t, ctx, ctx.desk);
    const findings = codeChecks(t.reply, siteHost);
    let rules: { id: string; pass: boolean; note: string }[] = [];
    let model: string | null = null;
    if (llm) {
      const notes = memoryNotes(ctx.memory).filter((n) => t.used_notes.includes(n.key));
      const a = await askModel({
        llm, system: QUALITY_SYSTEM, schema: qualityAnswer,
        user: JSON.stringify({ request: { subject: t.subject, message: t.body }, help_notes: notes, reply: t.reply }),
      });
      rules = a.value.rules;
      model = a.model;
      for (const r of rules) if (!r.pass) findings.push(`${RUBRIC_TEXT[r.id as keyof typeof RUBRIC_TEXT]} ${r.note}`.trim().slice(0, 300));
    }
    const passed = findings.length === 0;
    const output = {
      passed, findings, rules, model_review: Boolean(llm),
      _meta: { prompt: QUALITY_PROMPT, route: llm?.model ?? null, model },
    };
    const base = { ticket_id: t.ticket_id, user_id: t.user_id, subject: t.subject, body: t.body, category: t.category, urgent: t.urgent, ...(t.site_test ? { site_test: t.site_test } : {}) };
    if (!passed && earlierFails(ctx.chain) === 0) {
      return { output, handoffs: [{ type: "support.reply", input: { ...base, previous_reply: t.reply, qa_findings: findings, round: 1 } }] };
    }
    const brief = ownerBriefFor(t, passed, findings);
    if (!llm) brief.summary = `${brief.summary} Only the code checks ran (no model was available).`.slice(0, 600);
    return {
      output,
      handoffs: [{ type: "support.send", input: { ...base, reply: t.reply, used_notes: t.used_notes, confident: t.confident, findings, owner_brief: brief } }],
    };
  };
}
