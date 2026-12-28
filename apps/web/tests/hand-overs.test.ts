import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { HAND_OVERS } from "@academy/shared/agents";
import { persona } from "@academy/shared/personas";
import type { Activity, HandOvers, TraceStep } from "@/lib/database.types";
import { byKind, stepResult } from "@/lib/ops/activity-view";
import { awayNote, HAND_OVER_TEXT } from "@/lib/ops/hand-overs";
import { handOverSchema } from "@/lib/validation/ops";

vi.mock("@/app/(app)/admin/approvals/handed-over/actions", () => ({ setHandOver: vi.fn(), markHandOver: vi.fn() }));
const { HandedOverView } = await import("@/app/(app)/admin/approvals/handed-over/view");

const sql = readFileSync(new URL("../../../supabase/migrations/20270113000000_hand_overs.sql", import.meta.url), "utf8");
const none: HandOvers = { on: [], stopped: false, away: [], counts: {}, recent: [] };
const page = (h: Partial<HandOvers>, canDecide = true) => renderToStaticMarkup(createElement(HandedOverView, { h: { ...none, ...h }, canDecide }));

describe("Handed over", () => {
  it("has the same seven switches as the database, each with real agents", () => {
    expect(sql).toContain(`'{${HAND_OVERS.join(",")}}'::text[]`);
    for (const k of HAND_OVERS) for (const a of HAND_OVER_TEXT[k].agents) expect(persona(a)).toBeTruthy();
  });
  it("takes no other switch, so money, news and quizzes can't be asked for", () => {
    for (const action of ["money.payout", "site.publish", "assessment.save", "email.campaign", ""]) expect(handOverSchema.safeParse({ action, on: "yes" }).success).toBe(false);
    expect(handOverSchema.parse({ action: "help.notes", on: "no" })).toEqual({ action: "help.notes", on: "no" });
  });
  it("shows every kind as waiting until it is handed over, and buttons only for the superadmin", () => {
    const off = page({});
    expect(off.match(/waits for you/g)).toHaveLength(7);
    expect(off.match(/Turn on</g)).toHaveLength(7);
    const some = page({ on: ["help.notes"], counts: { "help.notes": { done: 4, wrong: 1 } } });
    expect(some.match(/handed over</gi)!.length).toBeGreaterThan(0);
    expect(some).toContain("Turn off: Help notes");
    expect(some).toContain("4, 1 wrong");
    expect(page({}, false)).not.toMatch(/Turn on</);
  });
  it("says when an agent it needs is off", () => {
    expect(awayNote("assessment.draft", ["assessment-designer"])).toBe("Nikhil is off or stopped, so this waits until you switch that agent on.");
    expect(awayNote("assessment.draft", ["scout"])).toBeNull();
    expect(page({ stopped: true })).toContain("The stop switch is on");
  });
  it("lists what was finished, to mark once, and links only inside the site", () => {
    const r = { id: 5, action: "owner.report" as const, title: "Daily health check", text: "1 finding", done_at: "2026-12-28T00:00:00Z", verdict: null, sections: [{ label: "Email", text: "- [low] One email gave up." }], href: null };
    const html = page({ recent: [r, { ...r, id: 6, verdict: "wrong", href: "https://evil.example" }, { ...r, id: 7, verdict: "right", href: "/admin/help" }] });
    expect(html).toContain("One email gave up.");
    expect(html.match(/value="wrong"/g)).toHaveLength(1);
    expect(html).not.toContain("evil.example");
    expect(html).toContain('href="/admin/help"');
  });
});

describe("Agent activity with hand-overs", () => {
  const d = { as_is: 0, edited: 0, rejected: 0, sent_back: 0, waiting: 0 };
  it("adds up what reaches the superadmin by kind", () => {
    const decided: Activity["decided"] = [
      { ...d, type: "owner.report", giver: "reliability", as_is: 3, handled: 4 }, { ...d, type: "owner.report", giver: "compliance", waiting: 1 },
      { ...d, type: "support.send", giver: "quality-gate", edited: 2, rejected: 1 },
    ];
    expect(byKind(decided)).toEqual([
      { type: "owner.report", came: 4, asIs: 3, edited: 0, sentBack: 0, rejected: 0, waiting: 1, handled: 4 },
      { type: "support.send", came: 3, asIs: 0, edited: 2, sentBack: 0, rejected: 1, waiting: 0, handled: 0 },
    ]);
  });
  it("says what came of the new steps", () => {
    const say = (more: Partial<TraceStep>) => stepResult({
      id: 1, parent: null, type: "fault.check", agent: "reliability", outward: false, state: "done", created_at: "", started_at: null, ended_at: null, tries: 1,
      errors: [], prompt: null, model: null, persona: null, memory: [], result: {}, ...more,
    }, true);
    expect(say({ result: { tested: "broken", why: "Its video is private." } })).toBe("Tested the lesson. Its video is private");
    expect(say({ type: "discussion.answer", result: { covered: false } })).toBe("Left it to the instructor");
    expect(say({ type: "owner.report", outward: true, state: "handled" })).toBe("Filed: nothing new in it");
    expect(say({ type: "help.notes", outward: true, state: "handled" })).toBe("Finished without you");
    expect(say({ type: "help.notes", outward: true, state: "awaiting_owner", result: { waits: "It is marked high risk." } })).toBe("Waiting for you: It is marked high risk");
  });
});
