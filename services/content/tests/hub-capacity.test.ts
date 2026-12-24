import { afterEach, describe, expect, it, vi } from "vitest";
import type pg from "pg";
import {
  bulkRoom, capacityGate, capacityLine, capacitySchema, capacitySnapshot, fetchCapacity, holdReason, openGate, resetCapacityMemo,
  type HubCapacity,
} from "../src/hub-capacity.js";
import { DEFAULT_LIVE_RESERVE, pgBudgetRepo } from "../src/budget.js";
import type { HubJob, HubJobsClient } from "../src/hub-jobs.js";
import { DRAFT_JOB, runCourseDrafts } from "../src/learn/jobs.js";
import type { DraftJob, LearnRepo, QuizQuestion } from "../src/learn/db.js";
import type { LlmOptions } from "../src/llm.js";
import { runR4Agents, type AgentSpec, type R4Deps } from "../src/agents/r4.js";
import type { HandlerResult, TaskRepo } from "../src/agents/runtime.js";
import type { OpsRepo } from "../src/ops.js";
import { runBrandDraft } from "../src/brand/jobs.js";
import type { BrandRepo } from "../src/brand/db.js";

// The hub's capacity check (docs/automation/agents-24x7.md, "Capacity check").

const hub: LlmOptions = { baseUrl: "https://hub.example/v1/", model: "hub-json", apiKey: "hubk_secret_key", timeoutMs: 5000 };

const answer = {
  object: "hub.capacity", day: "2026-12-24", resets_at: "00:00 UTC",
  person: { email: "owner@example.com", used: 40, limit: 1000, left: 960 },
  app: { id: "app_1", name: "AI Academy", used: 40, limit: 500, left: 460 },
  background: { share: 0.7, stops_at: 350, used_by_jobs_today: 3, left: 310, note: "..." },
  providers: [
    { provider: "groq", model: "openai/gpt-oss-20b", routes: ["hub-fast", "hub-long"], paid_from: "free tier", requests_today: 12, requests_left: 88, tokens_left: 190000, used_share: 0.12 },
    { provider: "cerebras", model: "llama", routes: ["hub-long"], paid_from: "credit", requests_today: 5, requests_left: 0, tokens_left: null, used_share: null },
    { provider: 7, model: "broken item" },
  ],
  analytics_error: null,
  routes: [{ route: "hub-private", calls_24h: 20, failed_24h: 0, fell_back_24h: 0, failed_last_15_min: 0, calls_last_15_min: 2 }],
  warnings: [],
};
const cap = (over: Partial<HubCapacity> = {}): HubCapacity => ({ ...capacitySchema.parse(answer), ...over });

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

afterEach(() => resetCapacityMemo());

describe("the capacity client", () => {
  it("reads GET /v1/capacity with the app key, keeps counts and drops the email and odd items", async () => {
    const seen: { url: string; auth: string | null }[] = [];
    const fetchImpl = vi.fn(async (url: string, init: RequestInit) => {
      seen.push({ url: String(url), auth: (init.headers as Record<string, string>).authorization ?? null });
      return json(answer);
    }) as unknown as typeof fetch;
    const c = await fetchCapacity({ ...hub, fetchImpl });
    expect(seen).toEqual([{ url: "https://hub.example/v1/capacity", auth: "Bearer hubk_secret_key" }]);
    expect(c).toMatchObject({ day: "2026-12-24", app: { used: 40, limit: 500, left: 460 }, background: { left: 310, stops_at: 350 } });
    expect(c!.person).toEqual({ used: 40, limit: 1000, left: 960 });
    expect(JSON.stringify(c)).not.toContain("owner@example.com");
    expect(c!.providers.map((p) => p.provider)).toEqual(["groq", "cerebras"]);
  });

  it("asks once per run (memoized)", async () => {
    const fetchImpl = vi.fn(async () => json(answer)) as unknown as typeof fetch;
    const a = await fetchCapacity({ ...hub, fetchImpl });
    const b = await fetchCapacity({ ...hub, fetchImpl });
    expect(a).toBe(b);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("answers null for an older hub (404), an error, a timeout or an answer that doesn't parse", async () => {
    for (const fetchImpl of [
      async () => json({ error: { code: "not_found" } }, 404),
      async () => json({}, 500),
      async () => { throw new Error("network down"); },
      async () => json({ object: "list", data: [] }),
      async () => new Response("not json", { status: 200 }),
    ]) {
      resetCapacityMemo();
      expect(await fetchCapacity({ ...hub, fetchImpl: fetchImpl as unknown as typeof fetch })).toBeNull();
    }
    // A hub that never answers: the 10 s timeout (here 20 ms) ends it.
    resetCapacityMemo();
    const hang = ((_u: string, init: RequestInit) => new Promise((_r, reject) => {
      init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
    })) as unknown as typeof fetch;
    expect(await fetchCapacity({ ...hub, fetchImpl: hang }, { timeoutMs: 20 })).toBeNull();
  });

  it("asks nothing without the hub dashboard", async () => {
    const fetchImpl = vi.fn(async () => json(answer)) as unknown as typeof fetch;
    expect(await fetchCapacity(null)).toBeNull();
    expect(await fetchCapacity({ ...hub, apiKey: "cf-token", fetchImpl })).toBeNull();
    expect(await fetchCapacity({ baseUrl: "http://localhost:11434/v1", model: "llama3", timeoutMs: 5000, fetchImpl })).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("keeps a snapshot without the email or key, and logs counts only", () => {
    const snap = capacitySnapshot(cap(), 150);
    expect(snap).toMatchObject({ day: "2026-12-24", app: { used: 40, limit: 500, left: 460 }, bulk_left: 310, live_reserve: 150, analytics_error: false });
    expect(snap.providers[1]).toEqual({ provider: "cerebras", model: "llama", routes: ["hub-long"], paid_from: "credit", requests_left: 0, tokens_left: null, used_share: null });
    expect(JSON.stringify(snap)).not.toMatch(/example\.com|hubk_/);
    expect(capacityLine(cap(), 310)).toBe("hub capacity: app 40 of 500 used today, background 310 left, bulk work may use 310, 0 warning(s)");
  });
});

describe("sizing a run", () => {
  it("bulk work may use background.left, never more than the app's calls left less the live reserve", () => {
    expect(bulkRoom(cap(), 150)).toBe(310);
    expect(bulkRoom(cap({ app: { used: 400, limit: 500, left: 100 } }), 150)).toBe(0);
    expect(bulkRoom(cap({ app: { used: 300, limit: 500, left: 200 } }), 30)).toBe(170);
    expect(bulkRoom(cap({ background: null }), 150)).toBe(310);
    expect(bulkRoom(null, 150)).toBe(Infinity);
  });

  it("shrinks bulk jobs to the room, never live work or jobs without a model", () => {
    const g = capacityGate(cap({ app: { used: 300, limit: 500, left: 200 } }), 150);
    expect(g.room()).toBe(50);
    expect(g.allow("course-draft", 140)).toBe(50);
    expect(g.allow("summarise", 20)).toBe(20);
    expect(g.allow("assessment-draft", 100_000)).toBe(50);
    for (const live of ["tutor-answer", "support-reply", "dispatch", "safety-screen", "quality-check", "health-probe"]) {
      expect(g.allow(live, 100_000)).toBe(100_000);
    }
    expect(g.allow("reliability-check", 100_000)).toBe(100_000);
    // Calls this run made since the check come off the room.
    g.spent(45);
    expect(g.allow("community", 180)).toBe(5);
    g.spent(10);
    expect(g.allow("community", 180)).toBe(0);
  });

  it("without a capacity answer, nothing changes", () => {
    const g = openGate();
    expect(g.allow("course-draft", 140)).toBe(140);
    expect(g.hold("course-draft", "hub-long")).toBeNull();
    expect(capacityGate(null).room()).toBe(Infinity);
    expect(DEFAULT_LIVE_RESERVE).toBe(150);
  });
});

describe("holding non-urgent work", () => {
  const failing = cap({ routes: [{ route: "hub-long", calls_24h: 50, failed_24h: 9, fell_back_24h: 0, failed_last_15_min: 3, calls_last_15_min: 6 }] });

  it("holds learning and marketing drafting when their route is failing", () => {
    expect(holdReason(failing, "hub-long")).toBe("hub warns route hub-long is failing (3 of its last 6 calls in 15 minutes)");
    const g = capacityGate(failing, 150);
    for (const job of ["course-draft", "assessment-draft", "curriculum-review", "brand-draft", "research-plan"]) {
      expect(g.hold(job, "hub-long")).toMatch(/is failing/);
    }
    expect(g.hold("course-draft", "hub-json")).toBeNull();
    // Too few calls to judge.
    expect(holdReason(cap({ routes: [{ ...failing.routes[0]!, failed_last_15_min: 2, calls_last_15_min: 2 }] }), "hub-long")).toBeNull();
  });

  it("reads the hub's own warning too", () => {
    const c = cap({ routes: [], warnings: ["hub-fast failed 4 of its last 10 calls (in 15 minutes)."] });
    expect(holdReason(c, "hub-fast")).toBe("hub warns route hub-fast is failing");
    expect(holdReason(c, "hub-long")).toBeNull();
  });

  it("holds when every free provider on the route is nearly used, not counting credit providers", () => {
    const groq = { ...cap().providers[0]!, used_share: 0.95, requests_left: 5 };
    // hub-long: groq nearly used, cerebras is paid from a credit and doesn't keep the route open.
    expect(holdReason(cap({ providers: [groq, cap().providers[1]!] }), "hub-long")).toBe(
      "the free providers on route hub-long have nearly used today's limit (groq)");
    // A second free provider with room keeps it open.
    const google = { provider: "google", model: "gemini", routes: ["hub-long"], paid_from: "free tier", requests_today: 1, requests_left: 400, tokens_left: null, used_share: 0.2 };
    expect(holdReason(cap({ providers: [groq, google] }), "hub-long")).toBeNull();
    // Only credit providers: nothing to judge by.
    expect(holdReason(cap({ providers: [cap().providers[1]!] }), "hub-long")).toBeNull();
    // No requests left counts as used.
    expect(holdReason(cap({ providers: [{ ...groq, used_share: null, requests_left: 0 }] }), "hub-fast")).toMatch(/nearly used/);
  });

  it("never holds live work or other jobs", () => {
    const g = capacityGate(failing, 150);
    for (const job of ["tutor-answer", "support-reply", "dispatch", "quality-check", "safety-screen", "health-probe", "summarise", "community", "admissions-suggest"]) {
      expect(g.hold(job, "hub-long")).toBeNull();
    }
  });

  it("an R4 agent that is held takes no task this run and says so", async () => {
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
    const ops: OpsRepo = { available: async () => true, start: async () => 1, finish: async () => {}, sendDigest: async () => 0, planWeek: async () => 0 };
    const spec = (agent: string, job: string): AgentSpec => ({ agent, job, make: () => async () => ({ output: {} }) as never });
    const logs: string[] = [];
    const g = capacityGate(failing, 150);
    await runR4Agents({
      tasks, ops, deps: {} as R4Deps, limit: 10, log: (m) => logs.push(m),
      specs: [spec("curriculum-reviewer", "curriculum-review"), spec("support-desk", "support-reply"), spec("assessment-designer", "assessment-draft")],
      left: async (j) => g.allow(j, j === "support-reply" ? 100_000 : 140),
      hold: async (j) => g.hold(j, j === "assessment-draft" ? "hub-json" : "hub-long"),
    });
    expect(claimed).toEqual(["support-desk:10", "assessment-designer:10"]);
    expect(logs).toContain("curriculum-review: held, hub warns route hub-long is failing (3 of its last 6 calls in 15 minutes); next run tries again");
  });
});

describe("course drafts as hub background jobs", () => {
  const notes = { body_md: "Notes. ".repeat(40) };
  const quiz = {
    questions: [0, 1, 2].map((i) => ({ prompt: `Question ${i}?`, options: ["Yes", "No", "Maybe"], correct: [0], explanation: "Because." })),
  };
  const id = (n: number) => `00000000-0000-0000-0000-00000000000${n}`;
  const draft = (n: number, kind: DraftJob["kind"]): DraftJob => ({
    id: id(n), kind, brief: null, redo_note: null, previous_body: null, lesson_title: `Lesson ${n}`, lesson_kind: kind === "quiz" ? "quiz" : "article",
    module_title: "M", module_lessons: null, course_title: "C", course_subtitle: null, course_level: "beginner", course_outcomes: null,
    lesson_text: "", module_text: "", attempt: 1,
  });

  function memRepo(queue: DraftJob[]) {
    const log: string[] = [];
    const repo: LearnRepo = {
      available: async () => true,
      pendingWork: async () => queue.length,
      claimDrafts: async (limit) => queue.splice(0, limit),
      saveDraft: async (did: string, body: string | null, qs: QuizQuestion[] | null, model: string) => {
        log.push(`saved:${did.slice(-1)}:${body ? "notes" : `quiz${qs?.length}`}:${model}`);
      },
      draftFailed: async (did: string, error: string) => { log.push(`failed:${did.slice(-1)}:${error}`); return "queued"; },
      touchDrafts: async (ids: string[]) => { log.push(`touch:${ids.map((x) => x.slice(-1)).join(",")}`); },
      claimQuestions: async () => [],
      saveAnswer: async () => null,
      questionFailed: async () => null,
      nudges: async () => 0,
    };
    return { repo, log };
  }

  function fakeHub(answers: Record<string, unknown>, opts: { finishOnSubmit?: boolean } = {}) {
    const jobs = new Map<string, HubJob>();
    const calls: string[] = [];
    let n = 0;
    const finish = (job: HubJob) => {
      job.status = "done";
      for (const c of job.calls!) {
        const a = answers[c.ref!];
        if (a === undefined) Object.assign(c, { status: "failed", error: "provider_error" });
        else Object.assign(c, { status: "done", content: JSON.stringify(a) });
      }
    };
    const client: HubJobsClient = {
      async submit(name, list) {
        calls.push(`submit:${name}:${list.map((c) => `${c.ref.slice(0, 5)}${c.ref.slice(-1)}@${c.temperature}`).join(",")}`);
        const job: HubJob = {
          id: `job_${++n}`, name, status: "queued", total: list.length, done: 0, failed: 0, waiting: list.length,
          calls: list.map((c) => ({ ref: c.ref, status: "queued", content: null, error: null })),
        };
        if (opts.finishOnSubmit) finish(job);
        jobs.set(job.id, job);
        return job;
      },
      async list() { return [...jobs.values()]; },
      async get(jid) { return jobs.get(jid)!; },
      async remove(jid) { calls.push(`delete:${jid}`); jobs.delete(jid); },
    };
    return { client, jobs, calls, finish };
  }

  const longRoute: LlmOptions = { ...hub, baseUrl: "https://hub.example/v1", model: "hub-long", tags: ["course-draft"] };

  it("submits the batch as one job, checks each answer with the same schema and saves it, counting the calls", async () => {
    const { repo, log } = memRepo([draft(1, "notes"), draft(2, "quiz")]);
    const h = fakeHub({ [`notes:${id(1)}`]: notes, [`quiz:${id(2)}`]: quiz }, { finishOnSubmit: true });
    const metered: string[] = [];
    const stats = await runCourseDrafts({
      repo, llm: { ...longRoute, meter: async (t, n) => void metered.push(`${t}:${n}`) }, limit: 5, log: () => {},
      jobs: { client: h.client, waitMs: 0 },
    });
    expect(stats).toEqual({ drafted: 2, failed: 0, waiting: 0 });
    expect(h.calls).toEqual([`submit:${DRAFT_JOB}:notes1@0.4,quiz:2@0.3`, "delete:job_1"]);
    expect(log).toEqual(["saved:1:notes:hub-long", "saved:2:quiz3:hub-long"]);
    expect(metered).toEqual(["course-draft:2"]);
  });

  it("leaves an unfinished job for the next run, keeps its drafts' claim, then records bad answers as failed tries", async () => {
    const { repo, log } = memRepo([draft(1, "notes"), draft(2, "quiz"), draft(3, "notes")]);
    const h = fakeHub({ [`notes:${id(1)}`]: notes, [`quiz:${id(2)}`]: { questions: [] } });
    const first = await runCourseDrafts({ repo, llm: longRoute, limit: 3, log: () => {}, jobs: { client: h.client, waitMs: 0 } });
    expect(first).toEqual({ drafted: 0, failed: 0, waiting: 3 });
    // Next run, still running: its drafts keep their claim, and nothing new is claimed (the queue is empty).
    const second = await runCourseDrafts({ repo, llm: longRoute, limit: 3, log: () => {}, jobs: { client: h.client, waitMs: 0 } });
    expect(second).toEqual({ drafted: 0, failed: 0, waiting: 3 });
    expect(log).toEqual(["touch:1,2,3"]);
    h.finish(h.jobs.get("job_1")!);
    const third = await runCourseDrafts({ repo, llm: longRoute, limit: 0, log: () => {}, jobs: { client: h.client, waitMs: 0 } });
    expect(third).toMatchObject({ drafted: 1, failed: 2 });
    expect(log.slice(1)).toEqual([
      "saved:1:notes:hub-long",
      expect.stringMatching(/^failed:2:/),
      "failed:3:LLM hub job call failed: provider_error",
    ]);
    expect(h.calls).toEqual([expect.stringMatching(/^submit:/), "delete:job_1"]);
  });

  it("calls the model directly when the hub has no jobs API, or jobs are off", async () => {
    const seen: string[] = [];
    const fetchImpl = (async (url: string) => {
      seen.push(String(url).replace("https://hub.example/v1", ""));
      if (String(url).endsWith("/jobs")) return json({ error: { code: "not_found" } }, 404);
      return json({ choices: [{ message: { content: JSON.stringify(notes) } }] });
    }) as unknown as typeof fetch;
    const notes1: string[] = [];
    const a = memRepo([draft(1, "notes")]);
    expect(await runCourseDrafts({ repo: a.repo, llm: { ...longRoute, fetchImpl }, limit: 5, log: (m) => notes1.push(m) })).toEqual({ drafted: 1, failed: 0 });
    expect(seen).toEqual(["/jobs", "/chat/completions"]);
    expect(notes1[0]).toContain("no jobs yet");

    seen.length = 0;
    const b = memRepo([draft(2, "notes")]);
    await runCourseDrafts({ repo: b.repo, llm: { ...longRoute, fetchImpl }, limit: 5, log: () => {}, jobs: { jobs: false } });
    expect(seen).toEqual(["/chat/completions"]);
    expect([...a.log, ...b.log]).toEqual(["saved:1:notes:hub-long", "saved:2:notes:hub-long"]);
  });

  it("on a private route (hub-private or our own model), calls directly: never a background job", async () => {
    const seen: string[] = [];
    const fetchImpl = (async (url: string) => {
      seen.push(String(url).replace("https://hub.example/v1", ""));
      return json({ choices: [{ message: { content: JSON.stringify(notes) } }] });
    }) as unknown as typeof fetch;
    const { repo, log } = memRepo([draft(1, "notes"), draft(2, "notes")]);
    await runCourseDrafts({ repo, llm: { ...longRoute, model: "slm-granite-3b", fetchImpl }, limit: 1, log: () => {} });
    await runCourseDrafts({ repo, llm: { ...longRoute, model: "hub-private", privateGateway: "llm-hub-private", fetchImpl }, limit: 1, log: () => {} });
    expect(seen).toEqual(["/chat/completions", "/chat/completions"]);
    expect(log).toEqual(["saved:1:notes:slm-granite-3b", "saved:2:notes:hub-private"]);
  });
});

describe("the budget repo's capacity functions", () => {
  function fakePool(has: boolean) {
    const sql: string[] = [];
    const pool = {
      query: async (text: string, args: unknown[] = []) => {
        sql.push(`${text.replace(/\s+/g, " ")} ${JSON.stringify(args)}`);
        if (text.includes("to_regprocedure")) return { rows: [{ ok: has }] };
        if (text.includes("llm_live_reserve")) return { rows: [{ n: 110 }] };
        return { rows: [] };
      },
    } as unknown as pg.Pool;
    return { pool, sql };
  }

  it("before the migration: the default reserve, and the snapshot isn't kept", async () => {
    const { pool } = fakePool(false);
    const b = pgBudgetRepo(pool);
    expect(await b.liveReserve()).toBe(150);
    expect(await b.saveCapacity({ day: "2026-12-24" })).toBe(false);
  });

  it("after it: reads the reserve and keeps the snapshot through the ops functions", async () => {
    const { pool, sql } = fakePool(true);
    const b = pgBudgetRepo(pool);
    expect(await b.liveReserve()).toBe(110);
    expect(await b.saveCapacity({ day: "2026-12-24" })).toBe(true);
    expect(sql.filter((s) => !s.includes("to_regprocedure"))).toEqual([
      "select ops.llm_live_reserve() as n []",
      'select ops.hub_capacity_save($1::jsonb) ["{\\"day\\":\\"2026-12-24\\"}"]',
    ]);
  });
});

describe("brand drafts within the allowance", () => {
  it("drafts at most maxCalls slots, and none at 0", async () => {
    const saved: string[] = [];
    const slots = [1, 2, 3].map((n) => ({ platform: "linkedin" as const, slot_at: new Date(Date.now() + n * 86_400_000) }));
    const repo = {
      profile: async () => ({}), channels: async () => [], openSlots: async () => slots, nextKind: async () => "tip",
      pickFact: async () => null, pickStory: async () => null, factById: async () => null, storyById: async () => null,
      recentOpenings: async () => [], saveDraft: async (p: string) => { saved.push(p); return "id"; }, redrafts: async () => [],
      notifyReview: async () => 0,
    } as unknown as BrandRepo;
    const write = vi.fn(async () => ({ body: "A tip.", hashtags: [], image_headline: "Tip", image_subline: null }));
    const llm = { baseUrl: "http://llm.test/v1", model: "m", timeoutMs: 5000 };
    expect((await runBrandDraft({ repo, llm, days: 3, log: () => {}, write, maxCalls: 2 })).drafted).toBe(2);
    const logs: string[] = [];
    expect((await runBrandDraft({ repo, llm, days: 3, log: (m) => logs.push(m), write, maxCalls: 0 })).drafted).toBe(0);
    expect(write).toHaveBeenCalledTimes(2);
    expect(logs[0]).toMatch(/no model calls this run/);
  });
});
