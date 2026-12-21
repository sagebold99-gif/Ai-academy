import type pg from "pg";
import { agentForJob, itemsDone, safeRunError } from "@academy/shared/agents";

/** The orchestrator's side of every worker job (stage S1), through ops.* functions only. */
export interface OpsRepo {
  /** False while the ops migration isn't applied: jobs then run as before, untracked. */
  available(): Promise<boolean>;
  /** A run id, or null when the agent is switched off or stopped. */
  start(agent: string, job: string): Promise<number | null>;
  finish(run: number, ok: boolean, items: number | null, error: string | null): Promise<void>;
  sendDigest(): Promise<number>;
  /** Next week's plan (stage S2); 0 when it exists already. */
  planWeek(): Promise<number>;
}

export function pgOpsRepo(pool: pg.Pool): OpsRepo {
  let ready: boolean | undefined;
  return {
    async available() {
      if (ready === undefined) {
        const r = await pool.query<{ ok: boolean }>("select to_regprocedure('ops.run_start(text,text)') is not null as ok");
        ready = r.rows[0]?.ok === true;
      }
      return ready;
    },
    async start(agent, job) {
      const r = await pool.query<{ id: string | null }>("select ops.run_start($1, $2) as id", [agent, job]);
      const id = r.rows[0]?.id;
      return id == null ? null : Number(id);
    },
    async finish(run, ok, items, error) {
      await pool.query("select ops.run_finish($1, $2, $3, $4)", [run, ok, items, error]);
    },
    async sendDigest() {
      const r = await pool.query<{ n: number }>("select ops.send_digest() as n");
      return r.rows[0]?.n ?? 0;
    },
    async planWeek() {
      const r = await pool.query<{ n: number }>("select ops.plan_week() as n");
      return r.rows[0]?.n ?? 0;
    },
  };
}

/**
 * Runs one job as its agent: skipped while the agent is off or stopped, recorded otherwise.
 * The job's own error is re-thrown so the workflow run still shows red.
 */
export async function asAgent<T>(
  ops: OpsRepo | null, job: string, fn: () => Promise<T>, log: (m: string) => void,
): Promise<{ ran: boolean; result?: T }> {
  const map = agentForJob(job);
  let run: number | null = null;
  if (ops && map) {
    try {
      if (await ops.available()) {
        run = await ops.start(map.agent, job);
        if (run === null) {
          log(`${job}: agent ${map.agent} is switched off or stopped (Admin > Agent team); skipped`);
          return { ran: false };
        }
      }
    } catch (e) {
      // The orchestrator never blocks the work itself.
      log(`${job}: could not record the run (${safeRunError(e)}); running anyway`);
    }
  }
  const finish = async (ok: boolean, items: number | null, error: string | null) => {
    if (run === null || !ops) return;
    try {
      await ops.finish(run, ok, items, error);
    } catch (e) {
      log(`${job}: could not record the run's end (${safeRunError(e)})`);
    }
  };
  try {
    const result = await fn();
    await finish(true, itemsDone(job, result), null);
    return { ran: true, result };
  } catch (e) {
    await finish(false, null, safeRunError(e));
    throw e;
  }
}

/** Orchestrator job: the daily digest email (sent through the notifications outbox). */
export async function runDigest(ops: OpsRepo, log: (m: string) => void): Promise<number> {
  if (!(await ops.available())) {
    log("ops-digest: the agent team migration isn't applied yet; nothing to do");
    return 0;
  }
  const n = await ops.sendDigest();
  log(n > 0 ? `ops-digest: queued ${n} digest email(s)` : "ops-digest: digest is switched off or already sent today");
  return n;
}

/** Planner job (stage S2): drafts next week's plan for the owner to approve on Admin > Weekly plan. */
export async function runPlanWeek(ops: OpsRepo, log: (m: string) => void): Promise<number> {
  if (!(await ops.available())) {
    log("plan-week: the agent team migration isn't applied yet; nothing to do");
    return 0;
  }
  const n = await ops.planWeek();
  log(n > 0 ? `plan-week: planned ${n} slots for next week; waiting for approval` : "plan-week: next week is planned already");
  return n;
}
