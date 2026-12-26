import { safeRunError } from "@academy/shared/agents";
import { dispatchHandler } from "./agents/dispatcher.js";
import { runHelpTests, type HelpTestRepo } from "./agents/help-tests.js";
import { qualityHandler } from "./agents/quality.js";
import { runAgent, type Handler, type TaskRepo } from "./agents/runtime.js";
import { supportHandler } from "./agents/support.js";
import { safetyHandler } from "./agents/platform/trust-safety.js";
import type { LearnRepo } from "./learn/db.js";
import { runTutor } from "./learn/jobs.js";
import { chatJson, llmForRoute, type LlmOptions } from "./llm.js";
import { asAgent, type OpsRepo } from "./ops.js";

export type { HelpTestRepo, LearnRepo, LlmOptions, OpsRepo, TaskRepo };

type Log = (m: string) => void;

/**
 * The help-ticket chain in hand-off order (Dispatcher, Trust and safety, Help desk, Quality gate). The GitHub worker (index.ts) and the website (POST /api/ops/run) both run
 * exactly this. Help tickets hold people's own words, so every model call uses hub-private or none at all.
 * `keepGoing` is asked before each agent, so a run with a time limit stops between agents, never inside a task.
 */
export async function runHelpDesk(opts: {
  tasks: TaskRepo; ops: OpsRepo; llm: LlmOptions | null; siteHost: string | null; limit: number; log: Log;
  keepGoing?: () => boolean;
}): Promise<void> {
  const { tasks, ops, llm, siteHost, limit, log } = opts;
  const keepGoing = opts.keepGoing ?? (() => true);
  const step = async (job: string, agent: string, handler: Handler) => {
    if (keepGoing()) await asAgent(ops, job, () => runAgent({ agent, repo: tasks, handler, limit, log }), log);
  };
  await step("dispatch", "dispatcher", dispatchHandler(llmForRoute(llm, "hub-private", "dispatch")));
  // Trust and safety (step R4) gets tickets only while it is on; its own words check needs the private route too.
  const safetyLlm = llmForRoute(llm, "hub-private", "safety-screen");
  if (safetyLlm) await step("safety-screen", "trust-safety", safetyHandler(safetyLlm));
  else log("safety-screen: no private LLM hub gateway is set (CONTENT_LLM_PRIVATE_GATEWAY); its tasks wait");
  const supportLlm = llmForRoute(llm, "hub-private", "support-reply");
  if (supportLlm) await step("support-reply", "support-desk", supportHandler(supportLlm, llmForRoute(llm, "hub-private", "help-notes")));
  else log("support-reply: no private LLM hub gateway is set (CONTENT_LLM_PRIVATE_GATEWAY); drafts wait");
  await step("quality-check", "quality-gate", qualityHandler(llmForRoute(llm, "hub-private", "quality-check"), siteHost));
}

/**
 * Everything learners wait for, for the website: tutor questions, then help tickets, then the help desk's test set. Stops as soon as a model call
 * fails and returns why, so an outage costs a waiting task one try, not all of them.
 */
export async function runLearnerWork(opts: {
  tasks: TaskRepo; learn: LearnRepo; ops: OpsRepo; llm: LlmOptions; siteHost: string | null; limit: number; log: Log;
  /** No agent starts after this many milliseconds. */
  budgetMs: number;
  /** The help desk's test set; runs last, so real people always come first. */
  helpTests?: HelpTestRepo;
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
