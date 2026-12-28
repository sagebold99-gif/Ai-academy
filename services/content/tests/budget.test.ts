import { describe, expect, it } from "vitest";
import type pg from "pg";
import { budgetMeter, fitBudget, NO_LIMIT, pgBudgetRepo } from "../src/budget.js";
import type { ContentRepo, PendingStory } from "../src/db.js";
import type { HubJob, HubJobsClient } from "../src/hub-jobs.js";
import { runSummaries } from "../src/jobs.js";
import { chatJson, llmForJob, llmForRoute, type LlmOptions } from "../src/llm.js";
import { runR4Agents, type AgentSpec, type R4Deps } from "../src/agents/r4.js";
import type { HandlerResult, TaskRepo } from "../src/agents/runtime.js";
import type { OpsRepo } from "../src/ops.js";

/** No test opens a real article. */
const noArticle = async () => null;

// The day's model budget (docs/automation/llm-budget.md).

const hub: LlmOptions = { baseUrl: "https://hub.example/v1", model: "hub-json", apiKey: "hubk_test", timeoutMs: 5000 };
const ok = (content: unknown) =>
  (async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(content) } }] }), { status: 200 })) as unknown as typeof fetch;

describe("the meter", () => {
  it("counts one call per HTTP call, with the job's tag, and keeps through llmForJob and llmForRoute", async () => {
    const counted: string[] = [];
    const meter = async (tag: string, n: number) => void counted.push(`${tag}:${n}`);
    await chatJson("s", "u", { ...llmForJob({ ...hub, meter }, "brand-draft")!, fetchImpl: ok({ a: 1 }) });
    await chatJson("s", "u", { ...llmForRoute({ ...hub, meter }, "hub-fast", "community")!, fetchImpl: ok({ a: 1 }) });
    expect(counted).toEqual(["brand-draft:1", "community:1"]);
  });

  it("counts a call the hub refused or that failed on the way", async () => {
    const counted: string[] = [];
    const meter = async (tag: string, n: number) => void counted.push(`${tag}:${n}`);
    const refused = (async () => new Response("{}", { status: 429 })) as unknown as typeof fetch;
    await expect(chatJson("s", "u", { ...hub, tags: ["summarise"], meter, fetchImpl: refused })).rejects.toThrow(/HTTP 429/);
    const broken = (async () => { throw new Error("network down"); }) as unknown as typeof fetch;
    await expect(chatJson("s", "u", { ...hub, tags: ["summarise"], meter, fetchImpl: broken })).rejects.toThrow(/network down/);
    expect(counted).toEqual(["summarise:1", "summarise:1"]);
  });

  it("never lets counting stop a call", async () => {
    const meter = async () => { throw new Error("database away"); };
    await expect(chatJson("s", "u", { ...hub, tags: ["summarise"], meter, fetchImpl: ok({ fine: true }) })).resolves.toEqual({ fine: true });
    const failing = budgetMeter({ used: async () => { throw new Error("no table"); } });
    await expect(failing("summarise", 1)).resolves.toBeUndefined();
  });

  it("counts untagged calls as untagged (they go to everything else)", async () => {
    const counted: string[] = [];
    await chatJson("s", "u", { ...hub, meter: async (t, n) => void counted.push(`${t}:${n}`), fetchImpl: ok({}) });
    expect(counted).toEqual(["untagged:1"]);
  });
});

describe("news summaries as a hub job", () => {
  const reply = JSON.stringify({ summary: "A model shipped today and it matters to learners.", script: "x".repeat(60), relevance: 7 });
  function setup(pending: PendingStory[]) {
    const saved: string[] = [];
    const asked: number[] = [];
    const repo: ContentRepo = {
      enabledSources: async () => [],
      ingestItem: async () => "new",
      markSource: async () => {},
      refreshScores: async () => 0,
      nextToSummarise: async (n) => (asked.push(n), pending.slice(0, n)),
      saveSummary: async (id) => void saved.push(id),
      recordSummaryError: async () => {},
    };
    const jobs = new Map<string, HubJob>();
    const client: HubJobsClient = {
      async submit(name, list) {
        const job: HubJob = {
          id: "j1", name, status: "done", total: list.length, done: list.length, failed: 0, waiting: 0,
          calls: list.map((c) => ({ ref: c.ref, status: "done", content: reply, error: null })),
        };
        jobs.set(job.id, job);
        return job;
      },
      async list() { return [...jobs.values()]; },
      async get(id) { return jobs.get(id)!; },
      async remove(id) { jobs.delete(id); },
    };
    return { repo, client, saved, asked };
  }

  it("counts every call it hands the hub", async () => {
    const counted: string[] = [];
    const { repo, client, saved } = setup([{ id: "s1", title: "T1", items: [] }, { id: "s2", title: "T2", items: [] }, { id: "s3", title: "T3", items: [] }]);
    const llm = { ...llmForJob(hub, "summarise")!, meter: async (t: string, n: number) => void counted.push(`${t}:${n}`) };
    await runSummaries(repo, llm, 2, () => {}, { client, waitMs: 0, readArticle: noArticle });
    expect(saved).toEqual(["s1", "s2"]);
    expect(counted).toEqual(["summarise:2"]);
  });

  it("with no budget left sends nothing new, and asks for no stories", async () => {
    const counted: string[] = [];
    const { repo, client, saved, asked } = setup([{ id: "s1", title: "T1", items: [] }]);
    const llm = { ...llmForJob(hub, "summarise")!, meter: async (t: string, n: number) => void counted.push(`${t}:${n}`) };
    const stats = await runSummaries(repo, llm, 0, () => {}, { client, waitMs: 0, readArticle: noArticle });
    expect(stats.attempted).toBe(0);
    expect(saved).toEqual([]);
    expect(asked).toEqual([]);
    expect(counted).toEqual([]);
    // And directly, without jobs.
    await runSummaries(repo, { ...llm, fetchImpl: ok({}) }, 0, () => {}, { jobs: false, readArticle: noArticle });
    expect(asked).toEqual([]);
  });
});

describe("batch sizes", () => {
  it("fit what is left today", () => {
    expect(fitBudget(25, 180)).toBe(25);
    expect(fitBudget(25, 7)).toBe(7);
    expect(fitBudget(10, 0)).toBe(0);
    expect(fitBudget(10, -3)).toBe(0);
    expect(fitBudget(20, NO_LIMIT)).toBe(20);
  });
});

describe("the budget repo", () => {
  function fakePool(hasFunctions: boolean) {
    const sql: string[] = [];
    const pool = {
      query: async (text: string, args: unknown[] = []) => {
        sql.push(`${text.replace(/\s+/g, " ")} ${JSON.stringify(args)}`);
        if (text.includes("to_regprocedure")) return { rows: [{ ok: hasFunctions }] };
        if (text.includes("llm_left")) return { rows: [{ n: 12 }] };
        if (text.includes("draft_fill")) return { rows: [{ n: 3 }] };
        return { rows: [] };
      },
    } as unknown as pg.Pool;
    return { pool, sql };
  }

  it("before the migration: no limit, nothing counted, nothing queued", async () => {
    const { pool, sql } = fakePool(false);
    const b = pgBudgetRepo(pool);
    expect(await b.left("summarise")).toBe(NO_LIMIT);
    await b.used("summarise", 3);
    expect(await b.fillDrafts(5)).toBe(0);
    expect(sql).toHaveLength(1);
  });

  it("after it: asks, counts and fills through the ops and learn functions", async () => {
    const { pool, sql } = fakePool(true);
    const b = pgBudgetRepo(pool);
    expect(await b.left("course-draft")).toBe(12);
    await b.used("course-draft", 2);
    await b.used("course-draft", 0);
    expect(await b.fillDrafts(4)).toBe(3);
    expect(sql.slice(1)).toEqual([
      'select ops.llm_left($1) as n ["course-draft"]',
      'select ops.llm_used($1, $2) ["course-draft",2]',
      'select learn.draft_fill($1) as n [4]',
    ]);
  });
});

describe("R4 agents and the budget", () => {
  function repos() {
    const claimed: string[] = [];
    const tasks: TaskRepo = {
      available: async () => true,
      claim: async (agent, limit) => { claimed.push(`${agent}:${limit}`); return []; },
      context: async () => ({ parent: null, root: null, siblings: [] }) as never,
      finish: async (_t: number, _r: HandlerResult) => [],
      fail: async () => null,
      pending: async () => ({}),
      audit: async () => 0,
    };
    const ops: OpsRepo = {
      available: async () => true, start: async () => 1, finish: async () => {}, sendDigest: async () => 0, planWeek: async () => 0,
    };
    return { tasks, ops, claimed };
  }
  const deps = {} as R4Deps;
  const spec = (agent: string, job: string): AgentSpec => ({ agent, job, make: () => async () => ({ output: {} }) as never });
  const specs = [spec("community", "community"), spec("assessment-designer", "assessment-draft"), spec("reliability", "reliability-check")];

  it("takes at most what each job's team has left, and waits at 0", async () => {
    const { tasks, ops, claimed } = repos();
    const logs: string[] = [];
    const left: Record<string, number> = { community: 0, "assessment-draft": 3, "reliability-check": NO_LIMIT };
    await runR4Agents({ tasks, ops, deps, limit: 10, specs, log: (m) => logs.push(m), left: async (j) => left[j]! });
    expect(claimed).toEqual(["assessment-designer:3", "reliability:10"]);
    expect(logs).toContain("community: today's model budget is used; waits for tomorrow");
  });

  it("without a budget, or when it can't be read, runs as before", async () => {
    const a = repos();
    await runR4Agents({ tasks: a.tasks, ops: a.ops, deps, limit: 10, specs, log: () => {} });
    expect(a.claimed).toEqual(["community:10", "assessment-designer:10", "reliability:10"]);
    const b = repos();
    const logs: string[] = [];
    await runR4Agents({ tasks: b.tasks, ops: b.ops, deps, limit: 10, specs, log: (m) => logs.push(m), left: async () => { throw new Error("db away"); } });
    expect(b.claimed).toEqual(["community:10", "assessment-designer:10", "reliability:10"]);
    expect(logs.some((m) => m.includes("couldn't read today's model budget"))).toBe(true);
  });
});
