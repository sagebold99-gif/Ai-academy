import { describe, expect, it } from "vitest";
import { batchByClass, batchDates, batchDetails, batchGaps, batchPct, batchState, groupBatches, type Batch } from "@/lib/lms/batch-view";
import { batchAddSchema, batchSchema } from "@/lib/validation/batches";
import { audienceBatch, liveSessionSchema } from "@/lib/validation/builder";

const ID = "ba000000-0000-4000-8000-000000000001";
const ID2 = "ba000000-0000-4000-8000-000000000002";
const batch = (over: Partial<Batch> = {}): Batch => ({
  id: ID, name: "January weekend", course_id: ID2, course_title: "Agentic System Design", course_slug: "agentic-system-design",
  course_published: true, starts_on: "2027-01-09", ends_on: "2027-04-04", timing: "Sat and Sun, 8 PM", seats: 20,
  instructor_id: ID, instructor_name: "Ananya Iyer", students: 5, finished: 0, active_7d: 4, lessons_done: 36, lessons_total: 19,
  classes: 24, classes_over: 6, class_ids: ["c1", "c2"], next_class: null, ...over,
});
const labels = (b: Batch, state: Parameters<typeof batchDetails>[1]) => Object.fromEntries(batchDetails(b, state).map((d) => [d.label, d.value]));

describe("where a batch is", () => {
  it("counts its first and last day as running", () => {
    expect(batchState(batch(), "2027-01-08")).toBe("upcoming");
    expect(batchState(batch(), "2027-01-09")).toBe("running");
    expect(batchState(batch(), "2027-04-04")).toBe("running");
    expect(batchState(batch(), "2027-04-05")).toBe("finished");
  });

  it("keeps running without an end date", () => {
    expect(batchState(batch({ ends_on: null }), "2030-01-01")).toBe("running");
    expect(batchDates(batch({ ends_on: null }))).toBe("From 9 Jan 2027");
    expect(batchDates(batch())).toBe("9 Jan 2027 to 4 Apr 2027");
  });

  it("puts running batches first and the nearest start first among the next ones", () => {
    const groups = groupBatches([
      batch({ id: "late", starts_on: "2027-06-01", ends_on: null }), batch({ id: "soon", starts_on: "2027-03-01", ends_on: null }),
      batch({ id: "over", starts_on: "2026-10-03", ends_on: "2026-12-20" }), batch({ id: "now" }),
    ], "2027-02-01");
    expect(groups.map((g) => [g.state, g.batches.map((b) => b.id)])).toEqual([["running", ["now"]], ["upcoming", ["soon", "late"]], ["finished", ["over"]]]);
    expect(groupBatches([], "2027-02-01")).toEqual([]);
  });
});

describe("what a batch's card says", () => {
  it("measures the whole batch against all its lessons", () => {
    expect(batchPct(batch())).toBe(38);
    expect(batchPct(batch({ students: 0, lessons_done: 0 }))).toBeNull();
    expect(batchPct(batch({ lessons_total: 0, lessons_done: 0 }))).toBeNull();
  });

  it("shows only details it has", () => {
    expect(labels(batch(), "running")).toEqual({
      Students: "5 of 20 seats", "Active in 7 days": "4 of 5", Dates: "9 Jan 2027 to 4 Apr 2027", Timing: "Sat and Sun, 8 PM",
      Instructor: "Ananya Iyer", "Live classes": "6 of 24 over",
    });
    expect(labels(batch({ seats: null, students: 0, timing: null, instructor_id: null, instructor_name: null, classes: 0, classes_over: 0, ends_on: null }), "upcoming"))
      .toEqual({ Students: "0", Dates: "From 9 Jan 2027" });
    expect(labels(batch({ finished: 3 }), "finished")).toMatchObject({ "Finished the course": "3 of 5" });
  });

  it("names what is still missing until the batch is over", () => {
    const empty = batch({ instructor_id: null, students: 0, classes: 0 });
    expect(batchGaps(empty, "upcoming")).toBe("No instructor, students or live classes yet.");
    expect(batchGaps(batch({ classes: 0 }), "running")).toBe("No live classes yet.");
    expect(batchGaps(batch(), "running")).toBeNull();
    expect(batchGaps(empty, "finished")).toBeNull();
  });

  it("finds a class's batch", () => {
    expect(batchByClass([batch()]).get("c2")?.name).toBe("January weekend");
    expect(batchByClass([batch()]).get("c3")).toBeUndefined();
  });
});

describe("the batch forms", () => {
  const form = { courseId: ID, name: " January weekend ", starts_on: "2027-01-09", ends_on: "", timing: " ", seats: "", instructor_id: "" };

  it("reads empty optional fields as nothing", () => {
    expect(batchSchema.parse(form)).toEqual({
      id: null, courseId: ID, name: "January weekend", starts_on: "2027-01-09", ends_on: null, timing: null, seats: null, instructor_id: null,
    });
    expect(batchSchema.parse({ ...form, seats: "25", ends_on: "2027-01-09" })).toMatchObject({ seats: 25, ends_on: "2027-01-09" });
  });

  it("refuses a batch without a course, backwards dates and odd seats", () => {
    const paths = (v: object) => batchSchema.safeParse(v).error?.issues.map((i) => i.path[0]);
    expect(paths({ ...form, courseId: "" })).toEqual(["courseId"]);
    expect(paths({ ...form, courseId: undefined, id: ID })).toBeUndefined();
    expect(paths({ ...form, ends_on: "2027-01-08" })).toEqual(["ends_on"]);
    expect(paths({ ...form, starts_on: "" })).toEqual(["starts_on"]);
    for (const seats of ["0", "501", "2.5", "many"]) expect(paths({ ...form, seats })).toEqual(["seats"]);
  });

  it("collects the ticked students", () => {
    expect(batchAddSchema.parse({ batchId: ID, [`student:${ID}`]: "on", [`student:${ID2}`]: "on", other: "x" })).toEqual({ batchId: ID, userIds: [ID, ID2] });
    expect(batchAddSchema.safeParse({ batchId: ID }).error?.issues[0]?.message).toBe("Tick at least one student");
    expect(batchAddSchema.safeParse({ batchId: ID, "student:nope": "on" }).success).toBe(false);
  });
});

describe("who can join a live class", () => {
  const cls = { courseId: ID, title: "Tool use", description: "", starts_at: "2027-01-30T20:00", tz: "-330", duration_minutes: "90", provider: "google_meet", join_url: "https://meet.google.com/abc-defg-hij" };

  it("takes everyone, the cohort or one batch", () => {
    expect(liveSessionSchema.parse(cls).audience).toBe("all");
    expect(liveSessionSchema.parse({ ...cls, audience: "cohort" }).audience).toBe("cohort");
    expect(audienceBatch(liveSessionSchema.parse({ ...cls, audience: `batch:${ID}` }).audience)).toBe(ID);
    expect(audienceBatch("cohort")).toBeNull();
  });

  it("refuses anything else, so a broken choice never opens a class to everyone", () => {
    for (const audience of ["batch:", "batch:x", "nobody"]) expect(liveSessionSchema.safeParse({ ...cls, audience }).success).toBe(false);
  });
});
