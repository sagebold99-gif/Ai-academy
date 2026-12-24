import { describe, expect, it } from "vitest";
import type pg from "pg";
import { llmForJob, llmForRoute, pickRoute, ROUTE_NAME, type LlmOptions } from "../src/llm.js";
import { runR4Agents, type AgentSpec, type R4Deps } from "../src/agents/r4.js";
import { pgTaskRepo, type ClaimedTask, type HandlerResult, type TaskRepo } from "../src/agents/runtime.js";
import type { OpsRepo } from "../src/ops.js";
import { assessmentHandler, validQuestions } from "../src/agents/academics/assessment-designer.js";
import { curriculumHandler } from "../src/agents/academics/curriculum-reviewer.js";
import { outwardFields, type Outline } from "../src/agents/academics/contracts.js";
import { reliabilityHandler } from "../src/agents/platform/reliability.js";

// Phase A of docs/automation/agents-24x7.md (migration 20261226700000).

const dashboard: LlmOptions = { baseUrl: "https://hub.example/v1", model: "hub-json", apiKey: "hubk_test", timeoutMs: 5000, privateGateway: "llm-hub-private" };
const cloudflare: LlmOptions = {
  baseUrl: "https://api.cloudflare.com/client/v4/accounts/acc/ai/v1", model: "hub-json", apiKey: "cf-token", timeoutMs: 5000,
  gateway: "llm-hub", privateGateway: "llm-hub-private",
};
const routes = (o: Record<string, string>) => new Map(Object.entries(o));

describe("A1: model routes from the database", () => {
  it("knows the hub's routes, more private hub routes and our own small models, nothing else", () => {
    for (const r of ["hub-fast", "hub-json", "hub-long", "hub-private", "hub-private-small", "slm-qwen-2b"]) expect(ROUTE_NAME.test(r)).toBe(true);
    for (const r of ["gpt-4", "hub-vision", "slm-", "dynamic/hub-json", "HUB-FAST", "hub-fast "]) expect(ROUTE_NAME.test(r)).toBe(false);
  });

  it("uses the database's route, falls back to the code's, and keeps private agents private", () => {
    const logs: string[] = [];
    const log = (m: string) => void logs.push(m);
    expect(pickRoute("hub-long", null, "curriculum-reviewer", log)).toBe("hub-long");
    expect(pickRoute("hub-long", "hub-json", "curriculum-reviewer", log)).toBe("hub-json");
    expect(pickRoute("hub-long", "slm-granite-3b", "curriculum-reviewer", log)).toBe("slm-granite-3b");
    expect(pickRoute("hub-long", "something else", "curriculum-reviewer", log)).toBe("hub-long");
    expect(pickRoute("hub-private", "hub-fast", "support-desk", log)).toBe("hub-private");
    expect(pickRoute("hub-private", "slm-qwen-2b", "support-desk", log)).toBe("slm-qwen-2b");
    expect(pickRoute("hub-private", "hub-private-small", "support-desk", log)).toBe("hub-private-small");
    expect(logs).toEqual([
      'curriculum-reviewer: route "something else" from the database is not one the worker knows; using hub-long',
      "support-desk: reads people's own words, so route hub-fast from the database is ignored; using hub-private",
    ]);
  });

  it("llmForRoute: the agent's database route, through the hub dashboard", () => {
    const logs: string[] = [];
    const llm = { ...dashboard, routeLog: (m: string) => void logs.push(m), agentRoutes: routes({
      "curriculum-reviewer": "hub-json", "support-desk": "hub-fast", tutor: "slm-qwen-2b", "instructor-success": "hub-private",
    }) };
    expect(llmForRoute(llm, "hub-long", "curriculum-review")).toMatchObject({ model: "hub-json", cache: true, tags: ["curriculum-review"] });
    expect(llmForRoute(llm, "hub-json", "assessment-draft")).toMatchObject({ model: "hub-json" });
    // A private agent's shared route is ignored, and logged.
    expect(llmForRoute(llm, "hub-private", "support-reply")).toMatchObject({ model: "hub-private", cache: false });
    expect(logs).toEqual(["support-desk: reads people's own words, so route hub-fast from the database is ignored; using hub-private"]);
    // Our own model: never cached.
    expect(llmForRoute(llm, "hub-private", "tutor-answer")).toMatchObject({ model: "slm-qwen-2b", cache: false });
    // An agent moved to the private route without the private gateway open waits.
    expect(llmForRoute({ ...llm, privateGateway: undefined }, "hub-fast", "instructor-check")).toBeNull();
    // Without database routes, the code's.
    expect(llmForRoute(dashboard, "hub-long", "curriculum-review")).toMatchObject({ model: "hub-long" });
  });

  it("llmForRoute on Cloudflare: a private agent stays on the private gateway whatever its route", () => {
    const llm = { ...cloudflare, agentRoutes: routes({ "support-desk": "slm-qwen-2b", "curriculum-reviewer": "slm-granite-3b" }) };
    expect(llmForRoute(llm, "hub-private", "support-reply")).toMatchObject({ model: "slm-qwen-2b", gateway: "llm-hub-private", cache: false });
    expect(llmForRoute({ ...llm, privateGateway: undefined }, "hub-private", "support-reply")).toBeNull();
    expect(llmForRoute(llm, "hub-long", "curriculum-review")).toMatchObject({ model: "slm-granite-3b", gateway: "llm-hub", cache: false });
  });

  it("llmForRoute without the hub: private agents get no model, whatever the database says", () => {
    const local: LlmOptions = { baseUrl: "http://localhost:11434/v1", model: "qwen3:4b", timeoutMs: 5000, agentRoutes: routes({ "support-desk": "slm-qwen-2b" }) };
    expect(llmForRoute(local, "hub-private", "support-reply")).toBeNull();
    expect(llmForRoute(local, "hub-json", "assessment-draft")).toMatchObject({ model: "qwen3:4b" });
  });

  it("llmForJob: the older jobs use their agent's route too, and the tutor stays private", () => {
    const logs: string[] = [];
    const llm = { ...dashboard, routeLog: (m: string) => void logs.push(m), agentRoutes: routes({ writer: "hub-fast", tutor: "hub-fast" }) };
    expect(llmForJob(llm, "summarise")).toMatchObject({ model: "hub-fast", tags: ["summarise"] });
    expect(llmForJob(llm, "course-draft")).toMatchObject({ model: "hub-long" });
    expect(llmForJob(llm, "tutor-answer")).toMatchObject({ model: "hub-private", cache: false });
    expect(logs).toEqual(["tutor: reads people's own words, so route hub-fast from the database is ignored; using hub-private"]);
    expect(llmForJob({ ...dashboard, privateGateway: undefined, agentRoutes: routes({ tutor: "slm-qwen-2b" }) }, "tutor-answer"))
      .toMatchObject({ model: "slm-qwen-2b", cache: false });
    // A job moved to the private route needs the private gateway; without it, the code's route.
    expect(llmForJob({ ...cloudflare, agentRoutes: routes({ writer: "hub-private" }) }, "summarise"))
      .toMatchObject({ model: "hub-private", gateway: "llm-hub-private", cache: false });
    expect(llmForJob({ ...cloudflare, privateGateway: undefined, agentRoutes: routes({ writer: "hub-private" }) }, "summarise"))
      .toMatchObject({ model: "hub-json" });
  });

  it("the repo reads the routes once the migration is there, and nothing before", async () => {
    const sql: string[] = [];
    const fake = (applied: boolean) => ({
      query: async (q: string, params?: unknown[]) => {
        sql.push(q);
        if (q.includes("to_regprocedure")) return { rows: [{ ok: applied }] };
        if (q.includes("ops.agent_routes()")) return { rows: [{ agent: "tutor", route: "hub-private" }] };
        return { rows: [], params };
      },
    }) as unknown as pg.Pool;
    expect(await pgTaskRepo(fake(false)).routes!()).toEqual(new Map());
    const repo = pgTaskRepo(fake(true));
    expect(await repo.routes!()).toEqual(new Map([["tutor", "hub-private"]]));
    await repo.waits!("community", "no keys");
    expect(sql.filter((q) => q.includes("to_regprocedure"))).toHaveLength(2);
    expect(sql).toContain("select ops.agent_waits($1, $2)");
  });
});

describe("A4: what an agent waits for", () => {
  it("the R4 run records it, and clears it once the agent can run", async () => {
    const waits: string[] = [];
    const tasks: TaskRepo = {
      available: async () => true, claim: async () => [], context: async () => ({ chain: [], memory: [] }),
      finish: async (_t: number, _r: HandlerResult) => [], fail: async () => null, pending: async () => ({}), audit: async () => 0,
      waits: async (agent, reason) => void waits.push(`${agent}:${reason ?? "-"}`),
    };
    const ops: OpsRepo = { available: async () => true, start: async () => 1, finish: async () => {}, sendDigest: async () => 0, planWeek: async () => 0 };
    const specs: AgentSpec[] = [
      { agent: "community", job: "community", make: () => "neither YouTube (YT_*) nor Instagram (IG_*) is connected" },
      { agent: "reliability", job: "reliability-check", make: () => async () => ({ output: {} }) },
    ];
    await runR4Agents({ tasks, ops, deps: {} as R4Deps, limit: 5, specs, log: () => {} });
    expect(waits).toEqual(["community:neither YouTube (YT_*) nor Instagram (IG_*) is connected", "reliability:-"]);
    // A repo that can't record it never stops the run.
    const logs: string[] = [];
    await runR4Agents({ tasks: { ...tasks, waits: async () => { throw new Error("db away"); } }, ops, deps: {} as R4Deps, limit: 5, specs, log: (m) => logs.push(m) });
    expect(logs.some((m) => m.startsWith("community: couldn't record what it waits for"))).toBe(true);
  });
});

// A model endpoint that answers with the given reply and records the request (no network).
function model(reply: unknown) {
  const bodies: Record<string, unknown>[] = [];
  const fetchImpl = (async (_url: string, init: { body: string }) => {
    bodies.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ model: "groq/x", choices: [{ message: { content: JSON.stringify(reply) } }] }), { status: 200 });
  }) as unknown as typeof fetch;
  return { llm: { ...dashboard, fetchImpl } as LlmOptions, bodies };
}
const task = (type: string, input: Record<string, unknown>): ClaimedTask => ({ id: 7, type, input, attempts: 1, parent_id: null, root_id: 7 });
const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const q = (prompt: string) => ({ prompt, multi: false, options: [{ id: "a", text: "Yes" }, { id: "b", text: "No" }], correct_option_ids: ["a"], explanation: "Because it is." });

describe("A2: the exam question pool", () => {
  const input = {
    course_id: U(1), course_title: "Shipping RAG", level: "intermediate", outcomes: ["Ship RAG"], lessons: [{ title: "Chunking", text: "Split documents." }],
    exam_id: U(2), exam_title: "Shipping RAG: final exam", existing_count: 20, existing_prompts: ["What is chunking?"], count: 3,
  };

  it("drops a question the exam already has", () => {
    expect(validQuestions([q("What is chunking ?"), q("Why rerank?")], 5, ["What is chunking?"]).kept.map((x) => x.prompt)).toEqual(["Why rerank?"]);
  });

  it("drafts new questions and hands them to the desk as a pool batch", async () => {
    const { llm, bodies } = model({ questions: [q("What is chunking?"), q("Why rerank results?"), q("What does a retriever return?"), q("When is BM25 enough?")] });
    const r = await assessmentHandler(llm)(task("assessment.pool", input), { chain: [], memory: [] });
    expect(r.output).toMatchObject({ kind: "pool", questions: 3, dropped: 1 });
    const user = JSON.parse(String((bodies[0]!.messages as { content: string }[])[1]!.content));
    expect(user.existing_questions).toEqual(["What is chunking?"]);
    expect(String((bodies[0]!.messages as { content: string }[])[0]!.content)).toMatch(/never repeat or reword an existing question/);
    const h = r.handoffs![0]!;
    expect(h.type).toBe("assessment.save");
    expect(h.input).toMatchObject({ kind: "pool", course_id: U(1), exam_id: U(2) });
    expect((h.input.questions as unknown[]).length).toBe(3);
    expect(outwardFields.safeParse(h.input).success).toBe(true);
    expect((h.input.owner_brief as { summary: string }).summary).toMatch(/has 20 \(23 with these; the aim is 60\).*DRAFT copy/);
  });

  it("fails (and is retried) when too few questions pass", async () => {
    const { llm } = model({ questions: [q("What is chunking?"), q("What is chunking?")] });
    await expect(assessmentHandler(llm)(task("assessment.pool", input), { chain: [], memory: [] })).rejects.toThrow(/passed the checks/);
  });
});

describe("A2: the course review rota", () => {
  const outline: Outline = {
    level: "beginner", price_paise: 0, description_length: 450, outcomes: ["a", "b", "c"], outcome_count: 3, exam_count: 1, module_count: 1,
    lesson_total: 3, lessons_empty: 0, quizzes_with_questions: 1,
    modules: [{ title: "M", lesson_count: 3, lessons: [
      { title: "One", kind: "article", duration_minutes: 5, has_content: true, quiz_questions: 0 },
      { title: "Two", kind: "article", duration_minutes: 5, has_content: true, quiz_questions: 0 },
      { title: "Quiz", kind: "quiz", duration_minutes: 5, has_content: true, quiz_questions: 5 },
    ] }],
  };
  const pass = { criteria: ["outcomes_clear", "sequence", "assessment_alignment", "level_fit"].map((id) => ({ id, pass: true, note: "" })) };

  it("a published course's review is a report to read", async () => {
    const { llm } = model(pass);
    const r = await curriculumHandler(llm)(task("curriculum.review", {
      course_id: U(3), course_title: "Agentic design", course_updated_at: "2026-12-01T00:00:00.000000Z", outline, published: true, rota: true,
    }), { chain: [], memory: [] });
    expect(r.output).toMatchObject({ published: true });
    const brief = r.handoffs![0]!.input.owner_brief as { title: string; summary: string };
    expect(brief.title).toBe("Course review (published): Agentic design");
    expect(brief.summary).toMatch(/^Monthly review of this published course/);
    expect(r.memory![0]!.value).toMatchObject({ published: true });
  });

  it("a draft course's review reads as before", async () => {
    const { llm } = model(pass);
    const r = await curriculumHandler(llm)(task("curriculum.review", {
      course_id: U(3), course_title: "Agentic design", course_updated_at: "2026-12-01T00:00:00.000000Z", outline,
    }), { chain: [], memory: [] });
    expect((r.handoffs![0]!.input.owner_brief as { title: string }).title).toBe("Curriculum review: Agentic design");
  });
});

describe("A5: the daily health check", () => {
  it("says daily and 'in the last day'", async () => {
    const r = await reliabilityHandler()(task("reliability.check", {
      week: "2026-12-25", period: "day", health: [], agents: [{ key: "scout", name: "Scout", stopped: true, failures: 3, last_error: "HTTP 429" }],
      clock_jobs: [], scanners: [], dead_emails: [], failed_tasks: [{ type: "email.draft", n: 1 }], beats: [], tokens: [],
    }), { chain: [], memory: [] });
    const input = r.handoffs![0]!.input as { owner_brief: { title: string }; sections: { text: string }[] };
    expect(input.owner_brief.title).toMatch(/^Daily health check 2026-12-25/);
    expect(input.sections.map((s) => s.text).join("\n")).toMatch(/Scout stopped after failing: HTTP 429[\s\S]*failed in the last day/);
  });
});
