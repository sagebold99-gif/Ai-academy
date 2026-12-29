import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/service", () => ({ serviceDb: () => null }));
const { testInProgress } = await import("@/lib/ada/exam-lock");
type LockDb = Parameters<typeof testInProgress>[1];

// A fake of the few query calls the check makes: it records the filters and answers from the rows given per table.
function fakeDb(rows: Record<string, unknown[]>, seen: string[] = []): LockDb {
  return {
    from(table: string) {
      return {
        select() {
          const f = {
            eq(c: string, v: string) { seen.push(`${table}.${c}=${v}`); return f; },
            is(c: string) { seen.push(`${table}.${c} is null`); return f; },
            gt(c: string, v: string) { seen.push(`${table}.${c}>${v}`); return f; },
            limit: async () => ({ data: rows[table] ?? [], error: null }),
          };
          return f;
        },
      };
    },
  };
}

describe("Ada's exam check", () => {
  const now = new Date("2026-12-29T06:00:00Z");
  it("is on while a course exam or a coding test of this person is open and in time", async () => {
    const seen: string[] = [];
    expect(await testInProgress("u1", fakeDb({ exam_attempts: [{ id: "a" }] }, seen), now)).toBe(true);
    expect(seen).toEqual(expect.arrayContaining([
      "exam_attempts.user_id=u1", "exam_attempts.status=in_progress", "exam_attempts.deadline_at>2026-12-29T06:00:00.000Z",
      "coding_attempts.user_id=u1", "coding_attempts.finished_at is null", "coding_attempts.deadline_at>2026-12-29T06:00:00.000Z",
    ]));
    expect(await testInProgress("u1", fakeDb({ coding_attempts: [{ id: "c" }] }), now)).toBe(true);
  });
  it("is off after hand-in, after the time runs out (the filters leave those rows out) and with no attempt", async () => {
    expect(await testInProgress("u1", fakeDb({}), now)).toBe(false);
  });
  it("lets Ada answer when it can't check", async () => {
    expect(await testInProgress("u1", null, now)).toBe(false);
    expect(await testInProgress("", fakeDb({ exam_attempts: [{ id: "a" }] }), now)).toBe(false);
  });
});
