import { beforeEach, describe, expect, it, vi } from "vitest";

// A fake query builder that records every filter, so we can check each learner read is limited to the caller.
type Call = { table: string; filters: [string, unknown][] };
const calls: Call[] = [];
let rowsFor: (table: string) => unknown = () => null;

function builder(table: string) {
  const call: Call = { table, filters: [] };
  calls.push(call);
  const q: Record<string, unknown> = {};
  const self = () => q;
  q.select = self; q.order = self; q.limit = self;
  q.eq = (col: string, val: unknown) => { call.filters.push([col, val]); return q; };
  q.maybeSingle = () => Promise.resolve({ data: rowsFor(table), error: null });
  q.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: rowsFor(table) ?? [], error: null }).then(res);
  return q;
}

const user = vi.hoisted(() => ({ current: null as null | { id: string } }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ from: builder }) }));
vi.mock("@/lib/auth/dal", () => ({ getSessionUser: async () => user.current }));
vi.mock("@/lib/lms/catalog", () => ({ getCatalog: async () => ({ courses: [], paths: [] }) }));

const { getCourseProgress, getMyLearning } = await import("@/lib/lms/learner");

const ADMIN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const COURSE = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

beforeEach(() => { calls.length = 0; rowsFor = () => null; user.current = { id: ADMIN }; });

describe("learner reads only the caller's own rows", () => {
  it("course progress asks for the caller's enrollment, not anyone's the role can see", async () => {
    await getCourseProgress(COURSE);
    for (const table of ["enrollments", "lesson_progress"]) {
      const c = calls.find((x) => x.table === table);
      expect(c?.filters).toEqual(expect.arrayContaining([["course_id", COURSE], ["user_id", ADMIN]]));
    }
  });

  it("signed out: no enrollment and no query", async () => {
    user.current = null;
    const p = await getCourseProgress(COURSE);
    expect(p.enrollment).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it("my learning lists only the caller's enrollments, progress and quiz attempts", async () => {
    await getMyLearning();
    for (const table of ["enrollments", "lesson_progress", "quiz_attempts"]) {
      expect(calls.find((x) => x.table === table)?.filters).toContainEqual(["user_id", ADMIN]);
    }
  });
});
