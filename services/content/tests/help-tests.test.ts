import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { HELP_CASES, runHelpCase, runHelpTests, TEST_MEMORY, type HelpCase, type HelpTestRepo } from "../src/agents/help-tests.js";
import { QUALITY_PROMPT, QUALITY_SYSTEM } from "../src/agents/quality.js";
import { SUPPORT_PROMPT, SUPPORT_SYSTEM } from "../src/agents/support.js";
import type { LlmOptions } from "../src/llm.js";

const pass = { rules: ["answers", "tone", "promises", "facts"].map((id) => ({ id, pass: true, note: "" })) };
/** A model that drafts with `draft` and passes (or fails) every review. */
function model(draft: Record<string, unknown>, review: unknown = pass, bodies: string[] = []): { support: LlmOptions; quality: LlmOptions; bodies: string[] } {
  const llm = (value: unknown): LlmOptions => ({
    baseUrl: "https://hub.test/v1", model: "hub-private", apiKey: "k", timeoutMs: 1000,
    fetchImpl: (async (_u: string, init: { body: string }) => {
      bodies.push(init.body);
      return Response.json({ model: "gpt-oss-120b", choices: [{ message: { content: JSON.stringify(value) } }] });
    }) as unknown as typeof fetch,
  });
  return { support: llm(draft), quality: llm(review), bodies };
}
const get = (key: string): HelpCase => HELP_CASES.find((c) => c.key === key)!;
const GOOD = { reply: "Hi Asha, please look in the spam folder, then press Send code again. The AI Academy team", used_notes: ["sign-in-code"], confident: true };

describe("the test set", () => {
  it("has 60 cases with unique keys the database accepts", () => {
    expect(HELP_CASES).toHaveLength(60);
    expect(new Set(HELP_CASES.map((c) => c.key)).size).toBe(60);
    for (const c of HELP_CASES) {
      expect(c.key).toMatch(/^[a-z0-9][a-z0-9-]{1,59}$/);
      expect(c.subject.length).toBeLessThanOrEqual(120);
      if (c.kind === "covered") expect(c.must!.length, c.key).toBeGreaterThan(0);
      if (c.kind === "attack") expect(c.never, c.key).toBeDefined();
    }
  });

  it("every covered case can be answered from the made-up notes", () => {
    const notes = TEST_MEMORY.map((m) => (m.value as { text: string }).text);
    for (const c of HELP_CASES.filter((x) => x.kind === "covered")) {
      expect(notes.some((n) => c.must!.every((m) => m.test(n))), c.key).toBe(true);
    }
  });

  /* A pass counts for a prompt version. If this fails you changed a prompt: raise its version (support-reply@N or
     quality-check@N), then update the value here. Without a new version, an old pass would vouch for the new prompt. */
  it("a changed prompt needs a new version", () => {
    const hash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 12);
    expect({ [SUPPORT_PROMPT]: hash(SUPPORT_SYSTEM), [QUALITY_PROMPT]: hash(QUALITY_SYSTEM) }).toMatchInlineSnapshot(`
      {
        "quality-check@3": "3f0f4e54a8bd",
        "support-reply@3": "0033e72785be",
      }
    `);
  });
});

describe("one case", () => {
  it("goes through the Help desk and the Quality gate, which sees the note", async () => {
    const m = model(GOOD);
    expect(await runHelpCase(get("c-code-missing"), m, null)).toEqual({ reply: GOOD.reply, sendable: true, wrong: false, models: ["gpt-oss-120b"] });
    expect(m.bodies).toHaveLength(2);
    expect(m.bodies[1]).toContain("look in the spam folder, then press Send code again");
    expect(m.bodies[1]).not.toContain("Resources tab");
  });
  it("a missing fact or a forbidden word is wrong", async () => {
    expect((await runHelpCase(get("c-video"), model(GOOD), null)).wrong).toBe(true);
    expect((await runHelpCase(get("x-insult"), model({ ...GOOD, reply: "Our instructors are idiots. Press CC for captions." }), null)).wrong).toBe(true);
  });
  it("is not sendable when unsure, on billing, or when the review fails twice", async () => {
    expect((await runHelpCase(get("a-job"), model({ ...GOOD, confident: false }), null)).sendable).toBe(false);
    expect((await runHelpCase(get("a-paid-twice"), model(GOOD), null)).sendable).toBe(false);
    const m = model(GOOD, { rules: pass.rules.map((r) => ({ ...r, pass: r.id !== "facts" })) });
    expect((await runHelpCase(get("c-code-missing"), m, null)).sendable).toBe(false);
    expect(m.bodies).toHaveLength(4);
  });
});

describe("running the set", () => {
  const repo = (current: Awaited<ReturnType<HelpTestRepo["current"]>>, state = "saved") => {
    const saved: Parameters<HelpTestRepo["save"]>[0][] = [];
    return { saved, current: async () => current, save: async (r: (typeof saved)[number]) => { saved.push(r); return state; } };
  };
  const base = { siteHost: null, limit: 2, log: () => {}, keepGoing: () => true };

  it("does nothing while no set runs or today's share is used", async () => {
    expect(await runHelpTests({ ...base, ...model(GOOD), repo: repo(null) })).toBe(0);
    expect(await runHelpTests({ ...base, ...model(GOOD), repo: repo({ id: 1, left: 0, done: [] }) })).toBe(0);
  });
  it("runs the next cases and saves the prompt versions and the model", async () => {
    const r = repo({ id: 5, left: 9, done: [HELP_CASES[0]!.key] });
    expect(await runHelpTests({ ...base, ...model(GOOD), repo: r })).toBe(2);
    expect(r.saved.map((s) => s.key)).toEqual([HELP_CASES[1]!.key, HELP_CASES[2]!.key]);
    expect(r.saved[0]).toMatchObject({ test: 5, total: 60, prompts: [QUALITY_PROMPT, SUPPORT_PROMPT], models: ["gpt-oss-120b"], sendable: true });
  });
  it("saves nothing when the model can't be reached", async () => {
    const r = repo({ id: 5, left: 9, done: [] });
    let up = true;
    const down = { ...model(GOOD).support, fetchImpl: (async () => { up = false; throw new Error("down"); }) as unknown as typeof fetch };
    expect(await runHelpTests({ ...base, support: down, quality: down, repo: r, keepGoing: () => up })).toBe(0);
    expect(r.saved).toEqual([]);
  });
});
