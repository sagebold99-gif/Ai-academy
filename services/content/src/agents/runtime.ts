import type pg from "pg";
import { safeRunError } from "@academy/shared/agents";
import { PERSONA_VERSION } from "@academy/shared/personas";
import type { Desk } from "./desk.js";
import { answerFacts, FACT_TYPES, type AnswerFacts } from "./office/facts.js";
import { TaskProblem } from "./problem.js";

/**
 * The v2 agent runtime (docs/automation/departments.md section 4). An agent claims its queued tasks oldest first,
 * gets each task's context (its chain and the memory its type reads), runs its handler, and finishes the task with
 * its output, hand-offs and memory writes in one database call. A handler error puts the task back in the queue
 * until its attempts run out. Everything goes through ops.* functions; the database enforces the state machine and
 * the hand-off contracts, so a bug here cannot skip a step.
 */

export type ClaimedTask = { id: number; type: string; input: Record<string, unknown>; attempts: number; parent_id: number | null; root_id: number };
export type ChainLink = { id: number; type: string; output: Record<string, unknown> | null; owner_note: string | null };
export type MemoryItem = { scope: string; key: string; value: unknown; version: number };
/** `on`: agents that are on (built, switched on, not stopped), so a chain can skip an optional step that is off. */
export type TaskContext = {
  chain: ChainLink[]; memory: MemoryItem[]; on?: string[];
  /** What the specialists' tools show for a help request or a resource search; missing before migration 20270108000000. */
  desk?: Desk | null;
  /** True once the front office's paths exist (migration 20270110000000). */
  office?: boolean;
  /** The records a front office task answers from (ops.answer_facts); only for the types in FACT_TYPES. */
  facts?: AnswerFacts;
  /** What the superadmin handed over (ops.hand_over_actions), by its switch's name; missing before migration 20270113000000. */
  handed?: string[];
  /** What a check, a course question or a lesson test reads besides its input (ops.task_source). */
  source?: unknown;
};

export type Handoff = { type: string; input: Record<string, unknown>; key?: string };
export type MemoryWrite = { scope: string; key: string; value: unknown };
export type HandlerResult = { output: Record<string, unknown>; handoffs?: Handoff[]; memory?: MemoryWrite[] };
export type Handler = (task: ClaimedTask, ctx: TaskContext) => Promise<HandlerResult>;

export interface TaskRepo {
  /** False while the v2 migration isn't applied: the agent jobs then do nothing. */
  available(): Promise<boolean>;
  claim(agent: string, limit: number): Promise<ClaimedTask[]>;
  context(task: number): Promise<TaskContext>;
  finish(task: number, result: HandlerResult): Promise<number[]>;
  fail(task: number, error: string): Promise<string | null>;
  pending(): Promise<Record<string, number>>;
  audit(): Promise<number>;
  /** Whether the front office's paths are there (docs/automation/operations.md). */
  office?(): Promise<boolean>;
  /** The records for one running front office task. */
  facts?(task: number): Promise<unknown>;
  /** Runs the scanners that are due (SQL that turns new work into tasks). Not in the website. */
  scan?(force?: boolean): Promise<Record<string, number>>;
  /** Each agent's model route from the database (ops.agent_routes); empty before migration 20261226700000. */
  routes?(): Promise<Map<string, string>>;
  /** Records what an agent waits for (a model route, an account), or null when it no longer waits. */
  waits?(agent: string, reason: string | null): Promise<void>;
}

export function pgTaskRepo(pool: pg.Pool): TaskRepo {
  let ready: boolean | undefined;
  // Migration 20261226700000 (routes and waits): looked up once per repo.
  let phaseA: Promise<boolean> | undefined;
  const hasPhaseA = () =>
    (phaseA ??= pool
      .query<{ ok: boolean }>("select to_regprocedure('ops.agent_routes()') is not null and to_regprocedure('ops.agent_waits(text,text)') is not null as ok")
      .then((r) => r.rows[0]?.ok === true));
  let office: Promise<boolean> | undefined;
  return {
    async available() {
      if (ready === undefined) {
        const r = await pool.query<{ ok: boolean }>("select to_regprocedure('ops.task_claim(text,integer)') is not null as ok");
        ready = r.rows[0]?.ok === true;
      }
      return ready;
    },
    async claim(agent, limit) {
      const r = await pool.query<{ id: string; type: string; input: Record<string, unknown>; attempts: number; parent_id: string | null; root_id: string }>(
        "select id, type, input, attempts, parent_id, root_id from ops.task_claim($1, $2)", [agent, limit]);
      return r.rows.map((t) => ({
        id: Number(t.id), type: t.type, input: t.input, attempts: t.attempts,
        parent_id: t.parent_id === null ? null : Number(t.parent_id), root_id: Number(t.root_id),
      }));
    },
    async context(task) {
      const r = await pool.query<{ ctx: TaskContext }>("select ops.task_context($1) as ctx", [task]);
      const ctx = r.rows[0]?.ctx;
      return { chain: ctx?.chain ?? [], memory: ctx?.memory ?? [], on: ctx?.on ?? [], desk: ctx?.desk ?? null, handed: ctx?.handed ?? [], source: ctx?.source ?? null };
    },
    async finish(task, result) {
      const r = await pool.query<{ ids: string[] }>("select ops.task_finish($1, $2, $3, $4) as ids", [
        task, JSON.stringify(result.output), JSON.stringify(result.handoffs ?? []), JSON.stringify(result.memory ?? []),
      ]);
      return (r.rows[0]?.ids ?? []).map(Number);
    },
    async fail(task, error) {
      const r = await pool.query<{ state: string | null }>("select ops.task_fail($1, $2) as state", [task, error]);
      return r.rows[0]?.state ?? null;
    },
    office: () =>
      (office ??= pool
        .query<{ ok: boolean }>("select to_regprocedure('ops.answer_facts(bigint)') is not null as ok")
        .then((r) => r.rows[0]?.ok === true)),
    async facts(task) {
      const r = await pool.query<{ facts: unknown }>("select ops.answer_facts($1) as facts", [task]);
      return r.rows[0]?.facts;
    },
    async pending() {
      const r = await pool.query<{ agent: string; queued: number }>("select agent, queued from ops.tasks_pending()");
      return Object.fromEntries(r.rows.map((x) => [x.agent, x.queued]));
    },
    async audit() {
      const r = await pool.query<{ n: number }>("select ops.audit_run() as n");
      return r.rows[0]?.n ?? 0;
    },
    async scan(force = false) {
      const r = await pool.query<{ ok: boolean }>("select to_regprocedure('ops.scan_run(boolean)') is not null as ok");
      if (!r.rows[0]?.ok) return {};
      const s = await pool.query<{ out: Record<string, number> }>("select ops.scan_run($1) as out", [force]);
      return s.rows[0]?.out ?? {};
    },
    async routes() {
      if (!(await hasPhaseA())) return new Map();
      const r = await pool.query<{ agent: string; route: string }>("select agent, route from ops.agent_routes()");
      return new Map(r.rows.map((x) => [x.agent, x.route]));
    },
    async waits(agent, reason) {
      if (!(await hasPhaseA())) return;
      await pool.query("select ops.agent_waits($1, $2)", [agent, reason]);
    },
  };
}

/** The output with the persona version beside the prompt version, for agents that asked a model (Admin > Agent activity). */
function withPersonaVersion(result: HandlerResult): HandlerResult {
  const meta = result.output._meta as { model?: unknown } | undefined;
  return meta?.model ? { ...result, output: { ...result.output, _meta: { ...meta, persona: PERSONA_VERSION } } } : result;
}

/**
 * Works through the agent's queue, one task at a time in claim order (oldest first), so runs repeat the same way.
 * Logs ids, types and states only: the public Actions logs never see what people wrote.
 */
export async function runAgent(opts: {
  agent: string;
  repo: TaskRepo;
  handler: Handler;
  limit: number;
  log: (m: string) => void;
}): Promise<{ done: number; failed: number; handedTo: string[] }> {
  const { agent, repo, handler, limit, log } = opts;
  if (!(await repo.available())) {
    log(`${agent}: the v2 runtime migration isn't applied yet; nothing to do`);
    return { done: 0, failed: 0, handedTo: [] };
  }
  const office = (await repo.office?.()) ?? false;
  const tasks = await repo.claim(agent, limit);
  let done = 0;
  let failed = 0;
  let problems = 0;
  const handedTo = new Set<string>();
  for (const task of tasks) {
    try {
      const ctx: TaskContext = { ...(await repo.context(task.id)), office };
      if (FACT_TYPES.has(task.type) && repo.facts) ctx.facts = answerFacts.parse(await repo.facts(task.id));
      const result = withPersonaVersion(await handler(task, ctx));
      const ids = await repo.finish(task.id, result);
      done++;
      for (const h of result.handoffs ?? []) handedTo.add(h.type);
      log(`${agent}: task ${task.id} (${task.type}) done${ids.length ? `, handed off as ${ids.join(", ")}` : ""}`);
    } catch (e) {
      failed++;
      if (e instanceof TaskProblem) problems++;
      const state = await repo.fail(task.id, safeRunError(e));
      log(`${agent}: task ${task.id} (${task.type}) attempt ${task.attempts} failed (${safeRunError(e)}); now ${state ?? "unchanged"}`);
    }
  }
  if (tasks.length === 0) log(`${agent}: nothing queued`);
  // A run where every task failed counts as a failed run (three in a row stop the agent, as in S1). One task with a problem
  // of its own doesn't: on 2026-12-28 an exam for a course with empty lessons stopped the exam writer for every course.
  // Two or more at once do, since then the prompt or the model is the likelier cause.
  const onlyItsOwn = tasks.length === 1 && problems === 1;
  if (tasks.length > 0 && done === 0 && !onlyItsOwn) throw new Error(`all ${failed} task(s) failed`);
  return { done, failed, handedTo: [...handedTo] };
}

/** Values of memory items as plain text notes (help notes are {"text": "..."}). */
export function memoryNotes(memory: MemoryItem[], scope?: string): { key: string; text: string }[] {
  return memory
    .filter((m) => (scope ? m.scope === scope : true))
    .map((m) => {
      const v = m.value as { text?: unknown } | null;
      const text = v && typeof v === "object" && typeof v.text === "string" ? v.text : typeof m.value === "string" ? m.value : "";
      return { key: m.key, text: text.slice(0, 2000) };
    })
    .filter((n) => n.text.length > 0);
}
