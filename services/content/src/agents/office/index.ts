import { llmForRoute, type LlmOptions } from "../../llm.js";
import { admissionsHandler, ADMISSIONS_ROUTE } from "../academics/admissions-advisor.js";
import { financeHandler } from "../platform/finance-clerk.js";
import { discussionCheckHandler } from "../handed/discussion.js";
import { examCheckHandler } from "../handed/exam-check.js";
import { faultHandler } from "../handed/fault-check.js";
import { notesCheckHandler } from "../handed/notes-check.js";
import { reliabilityHandler } from "../platform/reliability.js";
import { qualityHandler } from "../quality.js";
import type { Handler } from "../runtime.js";
import { admissionsCheckHandler } from "./admissions-check.js";
import { factsCheckHandler, mailHandler, ticketHandler } from "./handlers.js";

/**
 * One agent, several kinds of task: the runtime claims by agent, so each agent has one handler that looks at the type.
 * Used by the website's clock and by the GitHub agents job alike. People's own words go to the private route only.
 */
const NO_ROUTE = "no private model route (hub-private)";
export function byType(handlers: Record<string, Handler | null>): Handler {
  return (task, ctx) => {
    const h = handlers[task.type];
    if (!h) throw new Error(h === null ? NO_ROUTE : `no handler for ${task.type}`);
    return h(task, ctx);
  };
}
const with_ = (llm: LlmOptions | null, tag: string, make: (l: LlmOptions) => Handler): Handler | null => {
  const l = llmForRoute(llm, "hub-private", tag);
  return l ? make(l) : null;
};
/** Emails need full addresses; the same one everywhere, so a reply filled twice is the same. */
export const siteFor = (host: string | null): string | null => (host ? `https://${host}` : null);

export const financeClerk = (llm: LlmOptions | null): Handler =>
  byType({ "finance.check": financeHandler(), "payment.answer": with_(llm, "payment-answer", (l) => ticketHandler(l, "finance-clerk")) });

export const learnerSuccess = (llm: LlmOptions | null): Handler =>
  byType({ "onboarding.answer": with_(llm, "onboarding-answer", (l) => ticketHandler(l, "learner-success")) });

export function admissionsAll(llm: LlmOptions | null, host: string | null): Handler {
  const suggest = llmForRoute(llm, ADMISSIONS_ROUTE, "admissions-suggest");
  return byType({
    "admissions.suggest": suggest ? admissionsHandler(suggest) : null,
    "mail.answer": with_(llm, "mail-answer", (l) => mailHandler(l, siteFor(host))),
  });
}

/** Ojas: the daily health check, and the lesson a help request says doesn't work. */
export const reliability = (host: string | null): Handler =>
  byType({ "reliability.check": reliabilityHandler(), "fault.check": faultHandler(siteFor(host)) });

export const qualityGate = (llm: LlmOptions | null, host: string | null): Handler =>
  byType({
    "quality.check": qualityHandler(llmForRoute(llm, "hub-private", "quality-check"), host),
    "facts.check": with_(llm, "facts-check", (l) => factsCheckHandler(l, siteFor(host))),
    "admissions.check": with_(llm, "admissions-check", admissionsCheckHandler),
    // Work the superadmin handed over (docs/automation/hand-overs.md).
    "assessment.check": with_(llm, "assessment-check", examCheckHandler),
    "notes.check": with_(llm, "notes-check", (l) => notesCheckHandler(l, host)),
    "discussion.check": with_(llm, "discussion-check", (l) => discussionCheckHandler(l, host)),
  });
