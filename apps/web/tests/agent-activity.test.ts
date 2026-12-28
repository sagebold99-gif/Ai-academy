import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PERSONA_KEYS, persona } from "@academy/shared/personas";
import { ActivityView } from "@/app/(app)/admin/activity/view";
import type { Activity, ActivityAgent, Trace, TraceStep } from "@/lib/database.types";
import {
  lookedAt, partyName, periodOf, quietText, span, splitAgents, stepFacts, stepFindings, stepResult, stuckText, tracePath, traceState, verdicts, verdictText,
} from "@/lib/ops/activity-view";

const step = (more: Partial<TraceStep>): TraceStep => ({
  id: 1, parent: null, type: "support.reply", agent: "support-desk", outward: false, state: "done", created_at: "2026-12-28T00:00:00Z",
  started_at: "2026-12-28T00:00:03Z", ended_at: "2026-12-28T00:00:05Z", tries: 1, errors: [], prompt: null, model: null, persona: null, memory: [], result: {}, ...more,
});
const agent = (key: string, more: Partial<ActivityAgent> = {}): ActivityAgent => ({
  key, name: key, department: "executive", on: true, stopped_at: null, waiting_on: null, last_run_at: null, work: null, checked: null, runs: null, reads: [], ...more,
});
const work = { done: 2, failed: 0, open: 0, first_try: 1, slips: 1, skipped: 0, wait_s: 3, work_s: 2 };

describe("agent activity in words", () => {
  it("times in one short unit", () => {
    expect([0, 3, 115, 5903, 20402, 172800, null, -1].map(span)).toEqual(["under 1 sec", "3 sec", "2 min", "1.6 hours", "5.7 hours", "2 days", null, null]);
  });

  it("only the three periods", () => {
    expect([periodOf("1"), periodOf("30"), periodOf("365"), periodOf(undefined), periodOf(["1", "7"])]).toEqual([1, 30, 7, 7, 7]);
  });

  it("names both ends of a hand-off", () => {
    expect([partyName("quality-gate", true), partyName("owner", true), partyName("owner", false), partyName("person", true)])
      .toEqual(["Vera", "You", "The superadmin", "Someone writes in"]);
  });

  it("says why work is stuck", () => {
    const s = { id: 1, type: "assessment.exam", agent: "assessment-designer", detail: null, since: "2026-12-28T00:00:00Z" };
    expect(stuckText({ ...s, reason: "agent_stopped" })).toBe("Draft a final exam for a course with none waits: Nikhil stopped after failing 3 runs in a row.");
    expect(stuckText({ ...s, reason: "failed" })).toContain("used up its tries");
  });

  it("puts each decision with the agent that wrote the draft, and leaves out reports", () => {
    const d = { as_is: 0, edited: 0, rejected: 0, sent_back: 0, waiting: 0 };
    const v = verdicts([
      { ...d, type: "support.send", giver: "quality-gate", as_is: 8, edited: 3 }, { ...d, type: "support.open", giver: "finance-clerk", sent_back: 1 },
      { ...d, type: "owner.report", giver: "compliance", as_is: 5 }, { ...d, type: "site.publish", giver: "writer", as_is: 2 },
    ]);
    expect([...v.keys()]).toEqual(["support-desk", "writer"]);
    expect(verdictText(v.get("support-desk"))).toBe("8 approved as written, 3 changed first, 1 sent back");
    expect(verdictText(undefined)).toBeNull();
  });

  it("splits agents with tasks from the rest, and says what those did instead", () => {
    const { busy, quiet } = splitAgents([agent("scout", { runs: { runs: 9, items: 36, failed: 1 } }), agent("dispatcher", { work })]);
    expect([busy[0]!.key, quietText(quiet[0]!)]).toEqual(["dispatcher", "9 runs, 36 items done, 1 failed."]);
    expect(quietText(agent("community", { waiting_on: "no YouTube keys" }))).toBe("Can't work yet: no YouTube keys.");
  });

  it("says what came of each step", () => {
    const say = (more: Partial<TraceStep>) => stepResult(step(more), true);
    expect(say({ type: "intake.help", result: { category: "billing", urgent: true, method: "rule" } })).toBe("Sorted as billing, urgent, by the fixed rules");
    expect(say({ type: "safety.screen", result: { held: true } })).toBe("Held it for a person");
    expect(say({ result: { confident: false } })).toBe("Found no full answer");
    expect(say({ result: { confident: false, handed_over: true } })).toContain("Ada had tried already");
    expect(say({ type: "payment.answer", result: { decision: "person", why: "No order." } })).toBe("Left it to a person: No order");
    expect(say({ type: "curriculum.review", result: { passed: false, findings: 1 } })).toBe("Found 1 thing to fix");
    expect(say({ type: "assessment.exam", result: { questions: 0, skipped: "No text yet." } })).toBe("Skipped. No text yet.");
    expect(say({ type: "support.answer", result: { sent: true } })).toBe("Sent it without you");
    expect(say({ type: "support.send", outward: true, state: "approved", result: { edited: true } })).toBe("You changed it, then approved");
    expect(say({ state: "failed" })).toBe("Failed");
    expect(stepFindings(step({ type: "quality.check", result: { passed: false, findings: ["Too short."] } }))).toEqual(["Too short."]);
    expect(lookedAt(["lesson", "orders", "page:exams", "page:refunds", "faq.x"])).toBe("the lesson, their orders, 2 help pages, 1 help note");
    expect(stepFacts(step({ model: "openai/gpt-oss-120b", prompt: "support-desk@2", tries: 2 })))
      .toEqual(["waited 3 sec", "2 tries", "took 2 sec in all", "model gpt-oss-120b", "prompt support-desk@2"]);
  });

  it("sums up a piece of work", () => {
    const steps = [step({ agent: "dispatcher" }), step({}), step({}), step({ outward: true, agent: null, state: "awaiting_owner" })];
    const t: Trace = { root: 1, first_at: "", last_at: "", course: "", steps };
    expect(tracePath(t, true)).toBe("Disha, Sam, you");
    expect(traceState(t, true).label).toBe("Waiting for you");
    expect(traceState({ ...t, steps: [...steps, step({ state: "failed" })] }, true).label).toBe("Failed");
  });
});

describe("the page", () => {
  const a: Activity = {
    days: 7, totals: { started: 2, from_people: 1, steps: 6, handed_on: 5, to_owner: 1, owner_wait_s: 60, alone: 0 },
    stuck: [{ id: 9, type: "assessment.exam", agent: "assessment-designer", detail: "x", since: "2026-12-28T00:00:00Z", reason: "agent_stopped" }],
    flow: Array.from({ length: 12 }, (_, i) => ({ giver: "support-desk", taker: PERSONA_KEYS[i]!, n: 12 - i, waiting: 0, wait_s: 1 })), decided: [],
    agents: PERSONA_KEYS.map((k) => agent(k, { stopped_at: k === "assessment-designer" ? "2026-12-28T00:07:50Z" : null, work: k === "support-desk" ? work : null })),
  };
  const draw = (traces: Trace[], act = a) => renderToStaticMarkup(createElement(ActivityView, { a: act, traces, days: 7, agent: null, isOwner: true })).replaceAll("&#x27;", "'");

  it("shows the stopped agent, every agent and the hand-offs", () => {
    const html = draw([{ root: 1, first_at: "2026-12-28T00:00:00Z", last_at: "2026-12-28T00:00:05Z", course: "", steps: [step({ errors: ["model endpoint answered HTTP 503"] })] }]);
    expect(html).toContain("1 task waits until it is switched on");
    for (const k of PERSONA_KEYS) expect(html).toContain(`How ${persona(k)!.name} works`);
    expect(html).toContain("The other 2");
    expect(html).toContain("18 of the 27 agents ask a language model");
    expect(html).toContain("Try 1 failed: model endpoint answered HTTP 503");
  });

  it("stands with nothing to show", () => {
    const html = draw([], { ...a, stuck: [], flow: [], agents: [] });
    expect(html).toContain("Nothing is stuck.");
    expect(html).toContain("No work was handed over in this time.");
  });
});
