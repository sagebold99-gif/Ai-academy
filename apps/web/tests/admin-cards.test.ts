import { describe, expect, it } from "vitest";
import type { MemoryNote, PlanItem } from "@/lib/database.types";
import { courseId, groupNotes, noteContent } from "@/lib/ops/memory-view";
import { hasOwnDetail, planChannels } from "@/lib/ops/plan-view";
import { deleteMemorySchema, saveMemorySchema } from "@/lib/validation/ops";

const COURSE = "20000000-0000-4000-8000-000000000001";

describe("agent memory: what a note says", () => {
  it("splits a question from its answer", () => {
    expect(noteContent({ text: "Q: Is the intro course free?\nA: Yes.\n\nIt runs for four weeks." }))
      .toEqual({ kind: "text", question: "Is the intro course free?", text: "Yes.\n\nIt runs for four weeks." });
  });

  it("keeps any other text whole", () => {
    expect(noteContent({ text: "Hi there.\nWe will reply soon." })).toEqual({ kind: "text", question: null, text: "Hi there.\nWe will reply soon." });
    expect(noteContent({ text: "Q: A question with no answer yet" })).toEqual({ kind: "text", question: null, text: "Q: A question with no answer yet" });
  });

  it("reads a course review", () => {
    expect(noteContent({ passed: false, findings: ["Add a quiz."], published: true, course_updated_at: "2026-12-24T06:56:27.208228Z" }))
      .toEqual({ kind: "review", passed: false, findings: ["Add a quiz."], published: true, courseUpdatedAt: "2026-12-24T06:56:27.208228Z" });
    expect(noteContent({ passed: true, findings: [], course_updated_at: "never" }))
      .toEqual({ kind: "review", passed: true, findings: [], published: null, courseUpdatedAt: null });
  });

  it("shows every field of a shape it doesn't know", () => {
    expect(noteContent({ best_day: "Tuesday", counts: { a: 1 } }))
      .toEqual({ kind: "fields", fields: [{ label: "Best day", value: "Tuesday" }, { label: "Counts", value: '{"a":1}' }] });
    expect(noteContent(["a"])).toEqual({ kind: "text", question: null, text: '["a"]' });
    expect(noteContent(null)).toEqual({ kind: "text", question: null, text: "null" });
  });
});

describe("agent memory: groups", () => {
  const note = (scope: string, key = "k"): MemoryNote =>
    ({ scope, key, value: { text: "x" }, version: 1, written_by: "owner", source_task: null, updated_at: "2026-12-27T04:07:35Z" });

  it("puts the team first, then departments in their order, agents and courses, and loses no note", () => {
    const notes = [note(`course:${COURSE}`), note("agent:tutor"), note("dept:marketing"), note("dept:student-success", "a"), note("dept:student-success", "b"), note("team")];
    const groups = groupNotes(notes, (k) => `Only ${k}`);
    expect(groups.map((g) => [g.label, g.notes.length])).toEqual([
      ["The whole team", 1], ["Student success", 2], ["Marketing and growth", 1], ["Only tutor", 1], ["Course notes", 1],
    ]);
  });

  it("knows a course note by its scope, and lets the superadmin delete one but not write one", () => {
    expect(courseId(`course:${COURSE}`)).toBe(COURSE);
    expect(courseId("dept:marketing")).toBe(null);
    expect(deleteMemorySchema.safeParse({ scope: `course:${COURSE}`, key: "review" }).success).toBe(true);
    expect(deleteMemorySchema.safeParse({ scope: "learner:1", key: "review" }).success).toBe(false);
    expect(saveMemorySchema.safeParse({ scope: `course:${COURSE}`, key: "review", text: "Some text" }).success).toBe(false);
  });
});

describe("weekly plan: each fact once", () => {
  let id = 0;
  const slot = (channel: PlanItem["channel"], slot_at: string, more: Partial<PlanItem> = {}): PlanItem =>
    ({ id: ++id, channel, slot_at, kind: channel === "video" ? "video" : "news", fact_id: null, fact_title: null, brief: null, dropped: false, live_status: null, ...more });
  const MORNING = "T03:30:00+00:00"; // 9:00 am IST
  const EVENING = "T13:30:00+00:00"; // 7:00 pm IST
  const videos = (more: Partial<PlanItem> = {}) => ["2026-12-28", "2026-12-29"].flatMap((d) => [slot("video", d + MORNING), slot("video", d + EVENING, more)]);

  it("says the times and the kind once for a channel whose slots are all alike", () => {
    const [c] = planChannels(videos(), false);
    expect(c!.times).toEqual(["9:00 am", "7:00 pm"]);
    expect(c!.kind).toBe("video");
    expect(c!.days.map((d) => d.label)).toEqual(["Mon 28", "Tue 29"]);
    expect(c!.days.flatMap((d) => d.slots).some((s) => s.time !== null || hasOwnDetail(s))).toBe(false);
  });

  it("names the time on a day with something of its own, and on every day while the plan can be changed", () => {
    const items = videos();
    items[1]!.dropped = true;
    const [c] = planChannels(items, false);
    expect(c!.days.map((d) => d.slots.map((s) => s.time))).toEqual([["9:00 am", "7:00 pm"], [null, null]]);
    expect(planChannels(videos(), true)[0]!.days[1]!.slots.map((s) => s.time)).toEqual(["9:00 am", "7:00 pm"]);
  });

  it("names the time on a day that lacks one of the usual times", () => {
    const [c] = planChannels([slot("video", "2026-12-28" + EVENING), ...videos().slice(2)], false);
    expect(c!.days[0]!.slots.map((s) => s.time)).toEqual(["7:00 pm"]);
  });

  it("puts the kind and status on the days when they differ", () => {
    const [c] = planChannels([
      slot("linkedin", "2026-12-28T04:30:00+00:00", { kind: "fact", fact_title: "New cohort", live_status: "review" }),
      slot("linkedin", "2026-12-30T04:30:00+00:00", { live_status: null }),
    ], false);
    expect([c!.kind, c!.status]).toEqual([null, null]);
    expect(c!.days.map((d) => [d.slots[0]!.kind, d.slots[0]!.status, d.slots[0]!.time])).toEqual([["fact", "review", null], ["news", null, null]]);
  });

  it("says a shared status once, and keeps every slot and channel", () => {
    const items = [slot("instagram", "2026-12-29" + EVENING), ...videos().map((v) => ({ ...v, live_status: "approved" })), slot("linkedin", "2026-12-28T04:30:00+00:00")];
    const channels = planChannels(items, false);
    expect(channels.map((c) => [c.channel, c.status])).toEqual([["video", "approved"], ["linkedin", null], ["instagram", null]]);
    expect(channels.flatMap((c) => c.days.flatMap((d) => d.slots)).length).toBe(items.length);
  });
});
