import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SIGNATURE_HEADER, signRequest } from "@academy/shared/service-auth";

const rpc = vi.fn();
vi.mock("@/lib/supabase/service", () => ({ serviceDb: () => ({ rpc }) }));
vi.mock("@/lib/env", () => ({ publicEnv: { NEXT_PUBLIC_SITE_URL: "https://academy.test" } }));
// Marking coding answers runs after the clock's reply; it has its own tests (coding-tests.test.ts).
vi.mock("next/server", () => ({ after: vi.fn() }));
const { CLOCK_PATH, handleClock } = await import("@/lib/ops/clock");

const SECRET = "c".repeat(32);
const send = (body: unknown, opts: { secret?: string; header?: string | null; now?: number } = {}) => {
  const raw = typeof body === "string" ? body : JSON.stringify(body);
  const header = opts.header === undefined ? signRequest(opts.secret ?? SECRET, "POST", CLOCK_PATH, raw, opts.now) : opts.header;
  return handleClock(new Request(`https://academy.test${CLOCK_PATH}`, { method: "POST", body: raw, headers: header ? { [SIGNATURE_HEADER]: header } : {} }));
};
const calls = (name: string) => rpc.mock.calls.filter((c) => c[0] === name).map((c) => c[1]);

const TICKET = {
  ticket_id: "11111111-1111-4111-8111-111111111111", user_id: "22222222-2222-4222-8222-222222222222",
  subject: "Password", body: "I cannot sign in to my account.",
};
/** A small database: one new help ticket, then whatever it is handed off to. */
function database() {
  const queue: Record<string, unknown[]> = { dispatcher: [{ id: 1, type: "intake.help", input: TICKET, attempts: 1, parent_id: null, root_id: 1 }] };
  rpc.mockImplementation(async (name: string, args: Record<string, unknown>) => {
    if (name === "ops_svc_run_start") return { data: 9, error: null };
    if (name === "ops_svc_question_claim") return { data: [], error: null };
    if (name === "ops_svc_task_claim") return { data: (queue[args._agent as string] ?? []).splice(0), error: null };
    if (name === "ops_svc_task_context") {
      return { data: { chain: [], memory: [{ scope: "dept:student-success", key: "sign-in", value: { text: "Use the emailed code." }, version: 1 }] }, error: null };
    }
    if (name === "ops_svc_task_finish") {
      const next = (args._handoffs as { type: string; input: unknown }[])[0];
      const agent = next?.type === "support.reply" ? "support-desk" : next?.type === "quality.check" ? "quality-gate" : null;
      if (agent) queue[agent] = [{ id: (args._task as number) + 1, type: next!.type, input: next!.input, attempts: 1, parent_id: args._task, root_id: 1 }];
      return { data: next ? [(args._task as number) + 1] : [], error: null };
    }
    return { data: null, error: null };
  });
}
const reply = (value: unknown) => Response.json({ model: "groq/x", choices: [{ message: { content: JSON.stringify(value) } }] });

beforeEach(() => {
  rpc.mockReset().mockResolvedValue({ data: null, error: null });
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.stubEnv("OPS_CLOCK_SECRET", SECRET);
  vi.stubEnv("TUTOR_HUB_URL", "https://hub.test/v1");
  vi.stubEnv("TUTOR_HUB_KEY", "hubk_learner");
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("who may call the clock's route", () => {
  it("is not there without a long enough secret", async () => {
    vi.stubEnv("OPS_CLOCK_SECRET", "short");
    expect((await send({ job: "work" })).status).toBe(404);
  });
  it("refuses a missing, wrong or old signature before touching the database", async () => {
    expect((await send({ job: "work" }, { header: null })).status).toBe(401);
    expect((await send({ job: "work" }, { secret: "x".repeat(32) })).status).toBe(401);
    expect((await send({ job: "work" }, { now: Date.now() - 6 * 60_000 })).status).toBe(401);
    expect(rpc).not.toHaveBeenCalled();
  });
  it("refuses signed requests that are not one of its commands", async () => {
    for (const bad of ["nope", { job: "deploy" }, { job: "tick" }, { job: "work", extra: 1 }, { job: "undo", keys: [], error: "" }]) {
      expect((await send(bad)).status).toBe(400);
    }
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("what it does", () => {
  it("passes a tick through to the database", async () => {
    rpc.mockResolvedValue({ data: { work: true, probe: false, start: [], alerts: [] }, error: null });
    const res = await send({ job: "tick", dispatch: true, alert: false });
    expect(await res.json()).toEqual({ work: true, probe: false, start: [], alerts: [] });
    expect(rpc).toHaveBeenCalledWith("ops_svc_tick", { _dispatch: true, _alert: false });
  });
  it("answers 500 without the database's message when a call fails", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "42883", message: "secret detail" } });
    const res = await send({ job: "tick", dispatch: true, alert: false });
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain("secret detail");
  });
  it("records a probe's result either way", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => reply({ ok: true })));
    await send({ job: "probe" });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("no", { status: 401 })));
    await send({ job: "probe" });
    expect(calls("ops_svc_route_result")).toEqual([
      { _ok: true, _detail: null }, { _ok: false, _detail: "model endpoint answered HTTP 401" },
    ]);
  });
  it("says which setting is missing instead of failing quietly", async () => {
    vi.stubEnv("TUTOR_HUB_KEY", "");
    await send({ job: "probe" });
    expect(calls("ops_svc_route_result")[0]._detail).toMatch(/TUTOR_HUB_KEY/);
  });
  it("carries a new help ticket through to the superadmin's desk in one call, on the private route only", async () => {
    database();
    const { RUBRIC_TEXT } = await import("../../../services/content/src/agents/contracts");
    const ids = Object.keys(RUBRIC_TEXT);
    const doFetch = vi.fn(async (_url: string, init: { body: string }) => {
      const body = JSON.parse(init.body) as { model: string; messages: { content: string }[] };
      expect(body.model).toBe("hub-private");
      return body.messages[0]!.content.includes("\nYou draft replies")
        ? reply({ reply: "Hi Asha, please use the code we email you to sign in. The AI Academy team", used_notes: ["sign-in"], confident: true })
        : reply({ rules: ids.map((id) => ({ id, pass: true, note: "fine" })) });
    });
    vi.stubGlobal("fetch", doFetch);
    const res = await send({ job: "work" });
    expect(await res.json()).toEqual({ ok: true, model_error: null });
    const done = calls("ops_svc_task_finish");
    expect(done.map((d) => d._handoffs[0].type)).toEqual(["support.reply", "quality.check", "support.send"]);
    expect(calls("ops_svc_route_result")).toEqual([]);
  });
  it("uses each agent's route from the database, but never a shared one for people's own words", async () => {
    database();
    const inner = rpc.getMockImplementation()!;
    rpc.mockImplementation(async (name: string, args: Record<string, unknown>) =>
      name === "ops_svc_agent_routes"
        ? { data: [{ agent: "support-desk", route: "slm-qwen-2b" }, { agent: "quality-gate", route: "hub-fast" }], error: null }
        : inner(name, args));
    const { RUBRIC_TEXT } = await import("../../../services/content/src/agents/contracts");
    const ids = Object.keys(RUBRIC_TEXT);
    const models: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: { body: string }) => {
      const body = JSON.parse(init.body) as { model: string; messages: { content: string }[] };
      models.push(body.model);
      return body.messages[0]!.content.includes("\nYou draft replies")
        ? reply({ reply: "Hi Asha, please use the code we email you to sign in. The AI Academy team", used_notes: ["sign-in"], confident: true })
        : reply({ rules: ids.map((id) => ({ id, pass: true, note: "fine" })) });
    }));
    const res = await send({ job: "work" });
    expect(await res.json()).toEqual({ ok: true, model_error: null });
    // The help desk moved to our own model; the quality gate's shared route is ignored (it reads the ticket).
    expect(models).toEqual(["slm-qwen-2b", "hub-private"]);
  });
  it("runs the help desk's test set after real work, on the private route, and saves the results", async () => {
    rpc.mockImplementation(async (name: string) => ({
      data: name === "ops_svc_run_start" ? 9 : name === "ops_svc_help_test" ? { id: 4, left: 1, done: [] }
        : name === "ops_svc_help_test_save" ? "saved" : name.endsWith("_claim") ? [] : null,
      error: null,
    }));
    const { RUBRIC_TEXT } = await import("../../../services/content/src/agents/contracts");
    const models: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: { body: string }) => {
      const body = JSON.parse(init.body) as { model: string; messages: { content: string }[] };
      models.push(body.model);
      return body.messages[0]!.content.includes("\nYou draft replies")
        ? reply({ reply: "Hi Asha, please look in the spam folder first. The AI Academy team", used_notes: ["sign-in-code"], confident: true })
        : reply({ rules: Object.keys(RUBRIC_TEXT).map((id) => ({ id, pass: true, note: "" })) });
    }));
    expect(await (await send({ job: "work" })).json()).toEqual({ ok: true, model_error: null });
    expect(models).toEqual(["hub-private", "hub-private"]);
    expect(calls("ops_svc_help_test_save")).toEqual([expect.objectContaining({
      _test: 4, _total: 60, _key: "c-code-missing", _kind: "covered", _sendable: true, _wrong: false, _models: ["groq/x"],
    })]);
  });
  it("stops at the first model failure and closes the gate for the next tick", async () => {
    database();
    const doFetch = vi.fn(async () => new Response("no", { status: 429 }));
    vi.stubGlobal("fetch", doFetch);
    await send({ job: "work" });
    expect(doFetch).toHaveBeenCalledTimes(1);
    expect(calls("ops_svc_task_claim").map((c) => c._agent)).toEqual(["dispatcher", "trust-safety", "support-desk"]);
    expect(calls("ops_svc_task_fail")).toHaveLength(1);
    expect(calls("ops_svc_route_result")).toEqual([{ _ok: false, _detail: "model endpoint answered HTTP 429" }]);
  });
});
