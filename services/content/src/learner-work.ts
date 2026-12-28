import { safeRunError } from "@academy/shared/agents";
import { dispatchHandler } from "./agents/dispatcher.js";
import { runHelpTests, type HelpTestRepo } from "./agents/help-tests.js";
import { discussionHandler } from "./agents/handed/discussion.js";
import { admissionsAll, byType, financeClerk, learnerSuccess, qualityGate, reliability } from "./agents/office/index.js";
import { runAgent, type Handler, type TaskRepo } from "./agents/runtime.js";
import { canSearch, resourcesHandler, type WebOptions } from "./agents/resources.js";
import { supportHandler } from "./agents/support.js";
import { safetyHandler } from "./agents/platform/trust-safety.js";
import type { LearnRepo } from "./learn/db.js";
import { runTutor } from "./learn/jobs.js";
import { chatJson, llmForRoute, type LlmOptions } from "./llm.js";
import { asAgent, type OpsRepo } from "./ops.js";

export type { HelpTestRepo, LearnRepo, LlmOptions, OpsRepo, TaskRepo, WebOptions };
export { canSearch };
export { runMailIntake, type MailRepo } from "./mail/intake.js";
export type { ZohoConfig } from "./mail/zoho.js";

type Log = (m: string) => void;

/**
 * The help-ticket chain in hand-off order (Dispatcher, Trust and safety, the front office, Help desk, Quality gate). The GitHub worker (index.ts) and the website (POST /api/ops/run) both run
 * exactly this. Help tickets hold people's own words, so every model call uses hub-private or none at all.
 * `keepGoing` is asked before each agent, so a run with a time limit stops between agents, never inside a task.
 * What the Quality gate hands back to the Help desk (a draft to redo, or a passed reply to send) is worked on in the same
 * run, so the person doesn't wait for the clock's next turn at each hand-off.
 */
export async function runHelpDesk(opts: {
  tasks: TaskRepo; ops: OpsRepo; llm: LlmOptions | null; siteHost: string | null; limit: number; log: Log;
  keepGoing?: () => boolean;
}): Promise<void> {
  const { tasks, ops, llm, siteHost, limit, log } = opts;
  const keepGoing = opts.keepGoing ?? (() => true);
  const step = async (job: string, agent: string, handler: Handler) => {
    if (!keepGoing()) return [];
    return (await asAgent(ops, job, () => runAgent({ agent, repo: tasks, handler, limit, log }), log)).result?.handedTo ?? [];
  };
  const routed = await step("dispatch", "dispatcher", dispatchHandler(llmForRoute(llm, "hub-private", "dispatch")));
  // Trust and safety (step R4) gets tickets only while it is on; its own words check needs the private route too.
  const safetyLlm = llmForRoute(llm, "hub-private", "safety-screen");
  if (safetyLlm) routed.push(...await step("safety-screen", "trust-safety", safetyHandler(safetyLlm)));
  else log("safety-screen: no private LLM hub gateway is set (CONTENT_LLM_PRIVATE_GATEWAY); its tasks wait");
  // Lesson faults, while the superadmin has handed them over (docs/automation/hand-overs.md).
  if (routed.includes("fault.check")) await step("fault-check", "reliability", reliability(siteHost));
  // The front office (docs/automation/operations.md): payment and onboarding questions, and emails from strangers.
  const office = llmForRoute(llm, "hub-private", "payment-answer") !== null && ((await tasks.office?.()) ?? false);
  if (office) {
    await step("payment-answer", "finance-clerk", financeClerk(llm));
    await step("onboarding-answer", "learner-success", learnerSuccess(llm));
    await step("mail-answer", "admissions-advisor", admissionsAll(llm, siteHost));
  }
  const supportLlm = llmForRoute(llm, "hub-private", "support-reply");
  const draft = supportLlm
    ? () => step("support-reply", "support-desk", supportHandler(supportLlm, llmForRoute(llm, "hub-private", "help-notes")))
    : null;
  const check = () => step("quality-check", "quality-gate", qualityGate(llm, siteHost));
  if (draft) await draft();
  else log("support-reply: no private LLM hub gateway is set (CONTENT_LLM_PRIVATE_GATEWAY); drafts wait");
  let back = await check();
  // First draft, one redo, then sending: two rounds settle every request. Anything left waits for the next run.
  for (let round = 0; draft && round < 2 && back.some((t) => t === "support.reply" || t === "support.answer"); round++) {
    const next = await draft();
    back = next.includes("quality.check") ? await check() : [];
  }
}

/**
 * Ada's web searches for lessons (resources.find) and her answers in course discussions (discussion.answer). Outside asAgent on purpose: three failed runs in a row stop an
 * agent, and a website's outage must never stop the tutor. The task itself keeps the error.
 */
export async function runResources(opts: { tasks: TaskRepo; llm: LlmOptions | null; web: WebOptions; limit: number; log: Log }): Promise<string[]> {
  const llm = llmForRoute(opts.llm, "hub-private", "lesson-resources");
  const answers = llmForRoute(opts.llm, "hub-private", "discussion-answer");
  if (!llm || !answers) {
    opts.log("lesson-resources: no private LLM hub gateway is set; searches wait");
    return [];
  }
  const handler = byType({ "resources.find": resourcesHandler(llm, opts.web, opts.log), "discussion.answer": discussionHandler(answers) });
  return (await runAgent({ agent: "tutor", repo: opts.tasks, handler, limit: opts.limit, log: opts.log })).handedTo;
}

/**
 * Everything learners wait for, for the website: tutor questions, help tickets, lesson resources, then the help desk's test set. Stops as soon as a model call
 * fails and returns why, so an outage costs a waiting task one try, not all of them.
 */
export async function runLearnerWork(opts: {
  tasks: TaskRepo; learn: LearnRepo; ops: OpsRepo; llm: LlmOptions; siteHost: string | null; limit: number; log: Log;
  /** No agent starts after this many milliseconds. */
  budgetMs: number;
  /** The help desk's test set; runs last, so real people always come first. */
  helpTests?: HelpTestRepo;
  /** The web search for lesson resources. */
  web?: WebOptions;
}): Promise<{ modelError: string | null }> {
  const { tasks, learn, ops, siteHost, limit, log } = opts;
  const started = Date.now();
  let modelError: string | null = null;
  const doFetch = opts.llm.fetchImpl ?? fetch;
  const llm: LlmOptions = {
    ...opts.llm,
    fetchImpl: async (url, init) => {
      if (modelError) throw new Error(modelError);
      try {
        const res = await doFetch(url, init);
        if (!res.ok) modelError = `model endpoint answered HTTP ${res.status}`;
        return res;
      } catch (e) {
        modelError = `model endpoint did not answer (${safeRunError(e)})`;
        throw e;
      }
    },
  };
  const keepGoing = () => modelError === null && Date.now() - started < opts.budgetMs;
  const quietly = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (e) {
      // Recorded on the agent's run already; the other agents still get their turn.
      log(safeRunError(e));
    }
  };
  await quietly(() => asAgent(ops, "tutor-answer", () => runTutor({ repo: learn, llm: llmForRoute(llm, "hub-private", "tutor-answer"), limit, log }), log));
  await quietly(() => runHelpDesk({ tasks, ops, llm, siteHost, limit, log, keepGoing }));
  if (keepGoing()) {
    await quietly(async () => {
      const next = await runResources({ tasks, llm, web: opts.web ?? {}, limit: 1, log });
      // Vera checks Ada's answer in the same run, so the class doesn't wait for the clock's next turn.
      if (next.includes("discussion.check") && keepGoing()) {
        await asAgent(ops, "quality-check", () => runAgent({ agent: "quality-gate", repo: tasks, handler: qualityGate(llm, siteHost), limit: 1, log }), log);
      }
    });
  }
  // Same routes and prompts as real requests, under their own tag.
  const support = llmForRoute(llm, "hub-private", "support-reply");
  const quality = llmForRoute(llm, "hub-private", "quality-check");
  if (opts.helpTests && support && quality) {
    const tagged = (o: LlmOptions): LlmOptions => ({ ...o, tags: ["help-test"] });
    await quietly(() => runHelpTests({ repo: opts.helpTests!, support: tagged(support), quality: tagged(quality), siteHost, limit: 2, keepGoing, log }));
  }
  return { modelError };
}

/** One tiny call to the private route, to learn whether it answers. Null = it did; otherwise why not. */
export async function probePrivateRoute(llm: LlmOptions): Promise<string | null> {
  const route = llmForRoute(llm, "hub-private", "health-probe");
  if (!route) return "the private route is not set up";
  try {
    await chatJson('Reply with the JSON object {"ok": true} and nothing else.', "ping", route, 0);
    return null;
  } catch (e) {
    return safeRunError(e);
  }
}
