import { describe, expect, it } from "vitest";
import { chatRequest, llmForJob, llmForRoute, type LlmOptions } from "../src/llm.js";
import { dispatchHandler, ruleCategory } from "../src/agents/dispatcher.js";
import { supportHandler, HELP_SCOPE } from "../src/agents/support.js";
import { codeChecks, earlierFails, qualityHandler } from "../src/agents/quality.js";
import { runAgent, type ClaimedTask, type HandlerResult, type TaskContext, type TaskRepo } from "../src/agents/runtime.js";
import { supportSendInput } from "../src/agents/contracts.js";
import { askModel } from "../src/agents/model.js";
import { TaskProblem } from "../src/agents/problem.js";
import { PERSONA_VERSION } from "@academy/shared/personas";
import { z } from "zod";

const quiet = () => {};
const TICKET = {
  ticket_id: "11111111-1111-4111-8111-111111111111",
  user_id: "22222222-2222-4222-8222-222222222222",
  subject: "Video won't play",
  body: "Hi, I'm Asha. The video in lesson 3 of the RAG course does not load.",
};
const EMPTY: TaskContext = { chain: [], memory: [] };
const task = (type: string, input: Record<string, unknown>, attempts = 1): ClaimedTask => ({ id: 7, type, input, attempts, parent_id: 6, root_id: 1 });

/** A model endpoint that answers with the given replies in order and records each request. */
function hub(...replies: unknown[]): LlmOptions & { requests: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] } {
  const requests: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] = [];
  let i = 0;
  const fetchImpl = (async (url: string, init: { body: string; headers: Record<string, string> }) => {
    requests.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    const r = replies[Math.min(i++, replies.length - 1)];
    return new Response(JSON.stringify({ model: "groq/gpt-oss-120b", choices: [{ message: { content: typeof r === "string" ? r : JSON.stringify(r) } }] }), { status: 200 });
  }) as unknown as typeof fetch;
  return {
    baseUrl: "https://api.cloudflare.com/client/v4/accounts/acc/ai/v1", model: "hub-json", apiKey: "cf-token", timeoutMs: 1000,
    gateway: "llm-hub", privateGateway: "llm-hub-private", fetchImpl, requests,
  };
}

describe("LLM hub on Cloudflare's gateway", () => {
  it("calls the route on the gateway, keeps no prompt text and uses the cache when asked", () => {
    const { url, init } = chatRequest("sys", "user", { ...hub(), model: "hub-json", cache: true, seed: 7, tags: ["dispatch"] }, 0);
    const h = init.headers as Record<string, string>;
    const body = JSON.parse(String(init.body));
    expect(url).toBe("https://api.cloudflare.com/client/v4/accounts/acc/ai/v1/chat/completions");
    expect(body.model).toBe("dynamic/hub-json");
    expect(body.seed).toBe(7);
    expect(body.temperature).toBe(0);
    expect(body.metadata).toBeUndefined();
    expect(h.authorization).toBe("Bearer cf-token");
    expect(h["cf-aig-gateway-id"]).toBe("llm-hub");
    expect(h["cf-aig-collect-log-payload"]).toBe("false");
    expect(h["cf-aig-metadata"]).toBe(JSON.stringify({ tags: "dispatch" }));
    expect(h["cf-aig-cache-ttl"]).toBe("3600");
    expect(h["user-agent"]).toMatch(/ai-academy/);
  });

  it("takes the token in cf-aig-authorization on the gateway's own address", () => {
    const { init } = chatRequest("s", "u", { ...hub(), baseUrl: "https://gateway.ai.cloudflare.com/v1/acc/llm-hub/compat", cache: false }, 0);
    const h = init.headers as Record<string, string>;
    expect(h["cf-aig-authorization"]).toBe("Bearer cf-token");
    expect(h.authorization).toBeUndefined();
    expect(h["cf-aig-gateway-id"]).toBeUndefined();
    expect(h["cf-aig-skip-cache"]).toBe("true");
  });

  it("switches to the private gateway on the gateway's own address by its path", () => {
    const llm = { ...hub(), baseUrl: "https://gateway.ai.cloudflare.com/v1/acc/llm-hub/compat", gateway: undefined };
    expect(llmForRoute(llm, "hub-private", "x")).toMatchObject({
      baseUrl: "https://gateway.ai.cloudflare.com/v1/acc/llm-hub-private/compat", model: "hub-private", cache: false,
    });
    expect(llmForRoute(llm, "hub-json", "x")).toMatchObject({ baseUrl: "https://gateway.ai.cloudflare.com/v1/acc/llm-hub/compat" });
    expect(llmForJob(llm, "tutor-answer")).toMatchObject({ baseUrl: "https://gateway.ai.cloudflare.com/v1/acc/llm-hub-private/compat" });
  });

  it("leaves a plain OpenAI endpoint as it was", () => {
    const { init } = chatRequest("s", "u", { baseUrl: "http://127.0.0.1:11434/v1", model: "llama3.2:3b", timeoutMs: 1 }, 0.3);
    const body = JSON.parse(String(init.body));
    expect(body.model).toBe("llama3.2:3b");
    expect((init.headers as Record<string, string>)["cf-aig-gateway-id"]).toBeUndefined();
  });

  it("sends people's own words only through the private gateway", () => {
    const llm = hub();
    expect(llmForRoute(llm, "hub-private", "x")).toMatchObject({ model: "hub-private", gateway: "llm-hub-private", cache: false, seed: 7 });
    expect(llmForRoute({ ...llm, privateGateway: undefined }, "hub-private", "x")).toBeNull();
    expect(llmForRoute({ baseUrl: "http://x/v1", model: "llama3.2:3b", timeoutMs: 1 }, "hub-private", "x")).toBeNull();
    expect(llmForRoute(llm, "hub-fast", "x")).toMatchObject({ model: "hub-fast", gateway: "llm-hub", cache: true });
    expect(llmForJob(llm, "tutor-answer")).toMatchObject({ model: "hub-private", gateway: "llm-hub-private" });
    expect(llmForJob(llm, "course-draft")).toMatchObject({ model: "hub-long", gateway: "llm-hub" });
  });
});

describe("Dispatcher", () => {
  it("decides by fixed rules, money first", () => {
    expect(ruleCategory("I was charged twice for the course")).toBe("billing");
    expect(ruleCategory("Can't sign in with my email")).toBe("account");
    expect(ruleCategory("The quiz page shows an error")).toBe("technical");
    expect(ruleCategory("When does the next module open?")).toBe("course");
    expect(ruleCategory("Hello there friends")).toBeNull();
  });

  it("a request to explain a lesson stays a lesson question", () => {
    const at = " (Sent from the AI assistant on /learn/computer-vision/vision-tasks-and-when-worth-it)";
    expect(ruleCategory("I don't understand how the price is worked out, explain it simply" + at)).toBe("course");
    expect(ruleCategory("Explain what a service account is" + at)).toBe("course");
    expect(ruleCategory("I don't understand why I was charged twice" + at)).toBe("billing");
    expect(ruleCategory("Explain how I get back into my account" + at)).toBe("account");
    expect(ruleCategory("The lesson does not load, I don't understand" + at)).toBe("technical");
    expect(ruleCategory("Explain the price of the course")).toBe("billing");
  });

  it("routes by rules without a model, and marks urgent words", async () => {
    const r = await dispatchHandler(null)(task("intake.help", { ...TICKET, body: "URGENT: the video does not load and my exam is today" }), EMPTY);
    expect(r.output).toMatchObject({ category: "technical", urgent: true, method: "rule" });
    expect(r.handoffs).toEqual([{ type: "support.reply", input: { ...TICKET, body: "URGENT: the video does not load and my exam is today", category: "technical", urgent: true } }]);
  });

  it("asks the model only when no rule matches, and only for a label", async () => {
    const llm = { ...hub({ category: "other", urgent: false }), model: "hub-private", gateway: "llm-hub-private" };
    const r = await dispatchHandler(llm)(task("intake.help", { ...TICKET, subject: "Hello", body: "I would like to say thanks to everyone" }), EMPTY);
    expect(r.output).toMatchObject({ category: "other", method: "model", _meta: { prompt: "dispatch@2", model: "groq/gpt-oss-120b" } });
    expect(llm.requests).toHaveLength(1);
    expect(llm.requests[0]!.body.temperature).toBe(0);
    // Rules matched: no model call at all.
    await dispatchHandler(llm)(task("intake.help", TICKET), EMPTY);
    expect(llm.requests).toHaveLength(1);
  });

  it("refuses a malformed ticket", async () => {
    await expect(dispatchHandler(null)(task("intake.help", { ...TICKET, ticket_id: "nope" }), EMPTY)).rejects.toThrow();
  });
});

describe("Help desk", () => {
  const ctx: TaskContext = {
    chain: [],
    memory: [{ scope: HELP_SCOPE, key: "help.video-not-loading", value: { text: "Refresh, then try another browser." }, version: 2 }],
  };
  const input = { ...TICKET, category: "technical", urgent: false };

  it("drafts from the help notes and hands the draft to the quality gate", async () => {
    const llm = hub({ reply: "Hi Asha, please refresh the page and try another browser. The AI Academy team", used_notes: ["help.video-not-loading", "made-up"], confident: true });
    const r = await supportHandler(llm)(task("support.reply", input), ctx);
    expect(r.handoffs![0]!.type).toBe("quality.check");
    expect(r.handoffs![0]!.input).toMatchObject({ ...input, used_notes: ["help.video-not-loading"], confident: true });
    expect(r.output._meta).toMatchObject({ prompt: "support-reply@4" });
    const sent = JSON.parse(String(llm.requests[0]!.body.messages && (llm.requests[0]!.body.messages as { content: string }[])[1]!.content));
    expect(sent.help_notes).toEqual([{ key: "help.video-not-loading", text: "Refresh, then try another browser." }]);
  });

  it("never marks a billing reply confident, or one with no notes", async () => {
    const reply = { reply: "Hi there, the team will check your payment and reply soon. The AI Academy team", used_notes: ["help.video-not-loading"], confident: true };
    const billing = await supportHandler(hub(reply))(task("support.reply", { ...input, category: "billing" }), ctx);
    expect(billing.handoffs![0]!.input.confident).toBe(false);
    const noNotes = await supportHandler(hub(reply))(task("support.reply", input), EMPTY);
    expect(noNotes.handoffs![0]!.input.confident).toBe(false);
  });

  it("retries once when the model's answer fails its checks", async () => {
    const llm = hub({ reply: "too short" }, { reply: "Hi Asha, please refresh the page and try again. The AI Academy team", used_notes: [], confident: false });
    const r = await supportHandler(llm)(task("support.reply", input), ctx);
    expect(llm.requests).toHaveLength(2);
    expect(r.handoffs![0]!.input.reply).toMatch(/refresh/);
  });
});

describe("Quality gate", () => {
  const draft = { ...TICKET, category: "technical", urgent: false, reply: "Hi Asha, please refresh the page and try another browser. The AI Academy team", used_notes: ["help.video-not-loading"], confident: true };
  const allPass = { rules: ["answers", "tone", "promises", "facts"].map((id) => ({ id, pass: true, note: "" })) };

  it("code checks catch links, contact details, money and secrets", () => {
    expect(codeChecks(draft.reply, "ai-academy-prod.vercel.app")).toEqual([]);
    expect(codeChecks(`${draft.reply} https://ai-academy-prod.vercel.app/help`, "ai-academy-prod.vercel.app")).toEqual([]);
    expect(codeChecks(`${draft.reply} https://evil.example/x`, "ai-academy-prod.vercel.app")).toHaveLength(1);
    expect(codeChecks(`${draft.reply} Write to me at a@b.co or 9876543210.`, null)).toHaveLength(2);
    expect(codeChecks(`${draft.reply} We will refund you.`, null)[0]).toMatch(/money/);
    expect(codeChecks(`${draft.reply} Send me your OTP.`, null)[0]).toMatch(/codes/);
  });

  it("sends a passing draft to the superadmin's desk with a brief", async () => {
    const r = await qualityHandler(hub(allPass), "ai-academy-prod.vercel.app")(task("quality.check", draft), EMPTY);
    expect(r.output).toMatchObject({ passed: true, findings: [] });
    expect(r.handoffs![0]!.type).toBe("support.send");
    const send = supportSendInput.parse(r.handoffs![0]!.input);
    expect(send.owner_brief).toMatchObject({ risk: "low", title: 'Reply about "Video won\'t play"' });
  });

  it("sends a failing draft back to the Help desk once, then to the desk marked high risk", async () => {
    const failing = { rules: allPass.rules.map((r) => (r.id === "facts" ? { ...r, pass: false, note: "Invents a deadline." } : r)) };
    const first = await qualityHandler(hub(failing), null)(task("quality.check", draft), EMPTY);
    expect(first.handoffs![0]).toMatchObject({ type: "support.reply", input: { previous_reply: draft.reply, round: 1 } });
    const chain: TaskContext = { chain: [{ id: 3, type: "quality.check", output: { passed: false }, owner_note: null }], memory: [] };
    expect(earlierFails(chain.chain)).toBe(1);
    const second = await qualityHandler(hub(failing), null)(task("quality.check", draft), chain);
    expect(second.handoffs![0]!.type).toBe("support.send");
    expect(supportSendInput.parse(second.handoffs![0]!.input).owner_brief.risk).toBe("high");
  });

  it("a send-back by the owner starts the count again", () => {
    expect(earlierFails([
      { id: 1, type: "quality.check", output: { passed: false }, owner_note: null },
      { id: 2, type: "support.send", output: null, owner_note: "add a line" },
    ])).toBe(0);
  });

  it("runs the code checks alone without a model, and says so", async () => {
    const r = await qualityHandler(null, null)(task("quality.check", draft), EMPTY);
    expect(r.output).toMatchObject({ passed: true, model_review: false });
    expect(supportSendInput.parse(r.handoffs![0]!.input).owner_brief.summary).toMatch(/Only the code checks ran/);
  });
});

describe("runAgent", () => {
  function fakeRepo(tasks: ClaimedTask[]): TaskRepo & { log: string[] } {
    const log: string[] = [];
    return {
      log,
      available: async () => true,
      claim: async () => tasks,
      context: async () => EMPTY,
      finish: async (id: number, r: HandlerResult) => { log.push(`finish:${id}:${r.handoffs?.length ?? 0}`); return [100 + id]; },
      fail: async (id: number, e: string) => { log.push(`fail:${id}:${e}`); return "queued"; },
      pending: async () => ({}),
      audit: async () => 0,
    };
  }

  it("works through tasks in claim order and records failures", async () => {
    const repo = fakeRepo([task("x.y", { n: 1 }), { ...task("x.y", { n: 2 }), id: 8 }]);
    const r = await runAgent({
      agent: "a", repo, limit: 5, log: quiet,
      handler: async (t) => { if (t.input.n === 2) throw new Error("model endpoint answered HTTP 429 https://secret.example/key"); return { output: {}, handoffs: [] }; },
    });
    expect(r).toEqual({ done: 1, failed: 1, handedTo: [] });
    expect(repo.log).toEqual(["finish:7:0", "fail:8:model endpoint answered HTTP 429 [link]"]);
  });

  it("counts a run where every task failed as a failed run", async () => {
    const repo = fakeRepo([task("x.y", {})]);
    await expect(runAgent({ agent: "a", repo, limit: 5, log: quiet, handler: async () => { throw new Error("no"); } })).rejects.toThrow(/all 1/);
  });

  it("does nothing before the migration is applied", async () => {
    const repo = { ...fakeRepo([task("x.y", {})]), available: async () => false };
    expect(await runAgent({ agent: "a", repo, limit: 5, log: quiet, handler: async () => ({ output: {} }) })).toEqual({ done: 0, failed: 0, handedTo: [] });
  });

  const problem = async () => { throw new TaskProblem("model reply failed checks twice"); };

  it("one task with a problem of its own is retried, and never stops the agent", async () => {
    const repo = fakeRepo([task("x.y", {})]);
    expect(await runAgent({ agent: "a", repo, limit: 5, log: quiet, handler: problem })).toEqual({ done: 0, failed: 1, handedTo: [] });
    expect(repo.log).toEqual(["fail:7:model reply failed checks twice"]);
  });

  it("two such tasks at once count against the agent: then it is the prompt or the model", async () => {
    const repo = fakeRepo([task("x.y", {}), { ...task("x.y", {}), id: 8 }]);
    await expect(runAgent({ agent: "a", repo, limit: 5, log: quiet, handler: problem })).rejects.toThrow(/all 2/);
  });

  it("says who the work went to, and saves the persona version beside the model's answer", async () => {
    let saved: HandlerResult | undefined;
    const repo = { ...fakeRepo([task("x.y", {})]), finish: async (_id: number, r: HandlerResult) => { saved = r; return [1, 2]; } };
    const r = await runAgent({
      agent: "a", repo, limit: 5, log: quiet,
      handler: async () => ({ output: { _meta: { prompt: "p@1", model: "m" } }, handoffs: [{ type: "q.r", input: {} }, { type: "q.r", input: {}, key: "2" }] }),
    });
    expect(r.handedTo).toEqual(["q.r"]);
    expect(saved!.output._meta).toEqual({ prompt: "p@1", model: "m", persona: PERSONA_VERSION });
  });
});

describe("askModel", () => {
  const ask = (llm: LlmOptions) => askModel({ llm, system: "s", user: "{}", schema: z.object({ ok: z.boolean() }) });

  it("gives broken JSON one more try with a correction note", async () => {
    const h = hub('{"ok": true, "list": [1 2]}', { ok: true });
    expect((await ask(h)).value).toEqual({ ok: true });
    expect(String((h.requests[1]!.body.messages as { content: string }[])[1]!.content)).toContain("not valid JSON");
  });

  it("calls a reply that fails twice the task's problem, and a route that doesn't answer the agent's", async () => {
    await expect(ask(hub({ ok: "yes" }))).rejects.toBeInstanceOf(TaskProblem);
    const down = { ...hub(), fetchImpl: (async () => new Response("", { status: 503 })) as unknown as typeof fetch };
    const e = await ask(down).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(Error);
    expect(e).not.toBeInstanceOf(TaskProblem);
  });
});
