import { safeRunError } from "@academy/shared/agents";
import type { ImageHost } from "../brand/image.js";
import type { LlmOptions } from "../llm.js";
import { asAgent, type OpsRepo } from "../ops.js";
import { runAgent, type Handler, type TaskRepo } from "./runtime.js";
import { platformAgents } from "./platform/index.js";
import { academicsAgents } from "./academics/index.js";
import { marketingAgents } from "./marketing/index.js";

/**
 * Agent team step R4 (docs/automation/r4-agents.md): the agents built after the help desk, one department group per
 * folder. Each group exports a list of AgentSpec in hand-off order; this file runs them all, one after another, in
 * the GitHub agents job. Tasks reach them through the scanners (SQL, ops.scanners) and through hand-offs.
 */

export type YoutubeCreds = { clientId: string; clientSecret: string; refreshToken: string };
export type InstagramCreds = { token: string; userId: string; version: string };

/** What an agent may need besides the task: the model, the site's address, image hosting, the social accounts. */
export type R4Deps = {
  llm: LlmOptions | null;
  siteUrl: string | null;
  images: ImageHost | null;
  youtube: YoutubeCreds | null;
  instagram: InstagramCreds | null;
  fetchImpl: typeof fetch;
  now: () => Date;
  log: (m: string) => void;
};

export type AgentSpec = {
  /** ops.agents key. */
  agent: string;
  /** Job name for the agent's run history (packages/shared/src/agents.ts AGENT_JOBS). */
  job: string;
  /** The handler, or why it can't run now (missing model route or account): its tasks then wait in the queue. */
  make: (d: R4Deps) => Handler | string;
};

export const R4_AGENTS: AgentSpec[] = [...platformAgents, ...academicsAgents, ...marketingAgents];

/**
 * Runs the scanners that are due, then every R4 agent's queue. One agent's failure never stops the others; the run
 * history records it, and three failed runs in a row stop that agent (S1).
 */
export async function runR4Agents(opts: {
  tasks: TaskRepo; ops: OpsRepo; deps: R4Deps; limit: number; specs?: AgentSpec[]; log: (m: string) => void;
  /**
   * Model calls the job's team has left today (docs/automation/llm-budget.md). Each agent takes at most that many
   * tasks; at 0 its tasks wait in the queue for tomorrow. Unset = no budget (as before).
   */
  left?: (job: string) => Promise<number>;
  /**
   * Why a job's non-urgent work waits this run (the hub's capacity check says its route is failing or its free
   * providers are nearly used; docs/automation/agents-24x7.md, "Capacity check"), or null. Unset = never held.
   */
  hold?: (job: string) => Promise<string | null>;
}): Promise<void> {
  const { tasks, ops, deps, limit, log } = opts;
  if (!(await tasks.available())) {
    log("agents: the v2 runtime migration isn't applied yet; nothing to do");
    return;
  }
  if (tasks.scan) {
    try {
      const made = await tasks.scan(false);
      const n = Object.values(made).reduce((a, b) => a + b, 0);
      log(`scanners: ${Object.keys(made).length} ran, ${n} new task(s)`);
    } catch (e) {
      log(`scanners failed (${safeRunError(e)})`);
    }
  }
  // What an agent waits for goes on its row, so the morning report can list it (docs/automation/agents-24x7.md A4).
  const waits = async (agent: string, reason: string | null) => {
    try {
      await tasks.waits?.(agent, reason);
    } catch (e) {
      log(`${agent}: couldn't record what it waits for (${safeRunError(e)})`);
    }
  };
  for (const spec of opts.specs ?? R4_AGENTS) {
    const handler = spec.make(deps);
    if (typeof handler === "string") {
      log(`${spec.job}: waits (${handler})`);
      await waits(spec.agent, handler);
      continue;
    }
    await waits(spec.agent, null);
    if (opts.hold) {
      let why: string | null = null;
      try {
        why = await opts.hold(spec.job);
      } catch (e) {
        log(`${spec.job}: couldn't check the hub's capacity (${safeRunError(e)})`);
      }
      if (why) {
        log(`${spec.job}: held, ${why}; next run tries again`);
        continue;
      }
    }
    let take = limit;
    if (opts.left) {
      try {
        take = Math.max(0, Math.min(limit, Math.floor(await opts.left(spec.job))));
      } catch (e) {
        // The budget couldn't be read: carry on as before rather than stop the team.
        log(`${spec.job}: couldn't read today's model budget (${safeRunError(e)})`);
      }
      if (take === 0) {
        log(`${spec.job}: today's model budget is used; waits for tomorrow`);
        continue;
      }
    }
    try {
      await asAgent(ops, spec.job, () => runAgent({ agent: spec.agent, repo: tasks, handler, limit: take, log }), log);
    } catch (e) {
      log(`${spec.job}: ${safeRunError(e)}`);
    }
  }
}
