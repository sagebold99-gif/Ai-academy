import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { autonomySchema, reopenTicketSchema, sampleMarkSchema, setLevelSchema, type Autonomy } from "@/lib/validation/ops";

vi.mock("@/app/(app)/admin/team/actions", () => ({ setLevel: vi.fn(), setHelpTest: vi.fn() }));
const { AutonomyPanel } = await import("@/app/(app)/admin/team/autonomy");

const level = (l: "ask" | "delayed" | "sampled" | "alone", note: string | null = null) => ({ level: l, note, since: "2026-12-25T04:00:00Z" });
const state = (over: Partial<Autonomy> = {}): Autonomy => autonomySchema.parse({
  levels: { "help.reply_covered": level("ask"), "help.holding_note": level("ask"), "tutor.answer_cited": level("sampled") },
  evidence: { in_a_row: 3, clean: 3, bad_last_20: 0 }, sent_7_days: 0, holding_text: "Thank you for waiting.", turn_error: null, passed: false, test: null, ...over,
});
const html = (a: Autonomy, canChange = true) => renderToStaticMarkup(createElement(AutonomyPanel, { a, canChange })).replaceAll("&#x27;", "'");

describe("Answers without you", () => {
  it("offers no switch before the test set has passed", () => {
    const h = html(state());
    expect(h).toContain("every reply waits for you");
    expect(h).toContain("Run the test");
    expect(h).not.toContain("Send covered replies");
  });
  it("after a pass offers one step, with a required tick while fewer than 20 were approved in a row", () => {
    const few = html(state({ passed: true }));
    expect(few).toContain("Send covered replies after 2 hours");
    expect(few).toMatch(/type="checkbox"[^>]*required/);
    expect(few).toContain("only 3 of the 20");
    expect(few).not.toContain("Send covered replies at once");
    expect(html(state({ passed: true, evidence: { in_a_row: 20, clean: 20, bad_last_20: 0 } }))).not.toContain('type="checkbox"');
  });
  it("offers the second step only with its evidence, and always the way back", () => {
    const levels = { ...state().levels, "help.reply_covered": level("delayed") };
    const not = html(state({ passed: true, levels, evidence: { in_a_row: 59, clean: 59, bad_last_20: 0 } }));
    expect(not).not.toContain("Send covered replies at once");
    expect(not).toContain("Ask me every time again");
    expect(html(state({ passed: true, levels, evidence: { in_a_row: 60, clean: 60, bad_last_20: 0 } }))).toContain("Send covered replies at once");
  });
  it("gives no buttons to anyone but the superadmin", () => {
    expect(html(state({ passed: true }), false)).not.toContain("<button");
  });
});

describe("inputs", () => {
  it("accept only known levels, marks and ids", () => {
    expect(setLevelSchema.safeParse({ what: "exam.publish", level: "alone" }).success).toBe(false);
    expect(setLevelSchema.parse({ what: "help.reply_covered", level: "delayed", anyway: "on" }).anyway).toBe(true);
    expect(setLevelSchema.parse({ what: "help.reply_covered", level: "delayed" }).anyway).toBe(false);
    expect(sampleMarkSchema.safeParse({ kind: "help", id: "12; drop", verdict: "bad" }).success).toBe(false);
    expect(sampleMarkSchema.safeParse({ kind: "help", id: "12", verdict: "bad" }).success).toBe(true);
    expect(reopenTicketSchema.safeParse({ ticketId: "00000000-0000-4000-8000-000000000001", note: "x".repeat(1001) }).success).toBe(false);
  });
});
