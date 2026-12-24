import { describe, expect, it, vi } from "vitest";
import { runTools, type AdaDb } from "@/lib/ada/tools";

type Call = { table: string; ops: [string, unknown[]][] };

/** A stand-in for the person's database session: records every query and answers from `tables`. */
function fakeDb(tables: Record<string, unknown[]>, rpcs: Record<string, unknown> = {}) {
  const calls: Call[] = [];
  const rpc = vi.fn(async (name: string, args?: unknown) => {
    void args;
    return name in rpcs ? { data: rpcs[name], error: null } : { data: null, error: { message: "no such function" } };
  });
  const from = (table: string) => {
    const call: Call = { table, ops: [] };
    calls.push(call);
    const builder: Record<string, unknown> = {};
    for (const op of ["select", "eq", "in", "not", "order", "limit"]) {
      builder[op] = (...args: unknown[]) => { call.ops.push([op, args]); return builder; };
    }
    builder.then = (ok: (v: unknown) => unknown) => ok({ data: tables[table] ?? [], error: null });
    return builder;
  };
  return { db: { from, rpc } as unknown as AdaDb, calls, rpc };
}

const me = "11111111-1111-4111-8111-111111111111";

describe("Ada's tools", () => {
  it("refuses a tool the audience may not use, even when asked for it directly", async () => {
    const { db, calls } = fakeDb({ courses: [{ id: "c1", title: "Secret draft" }] });
    const out = await runTools({ db, userId: me, audience: "learner" }, ["my_teaching"]);
    expect(out).toEqual([{ tool: "my_teaching", error: "not allowed" }]);
    expect(calls).toEqual([]);
  });

  it("refuses every tool for a visitor", async () => {
    const { db, rpc } = fakeDb({});
    const out = await runTools({ db, userId: me, audience: "visitor" }, ["my_orders", "catalog"]);
    expect(out.every((r) => "error" in r && r.error === "not allowed")).toBe(true);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("reads orders only through my_orders, which takes no arguments", async () => {
    const { db, rpc } = fakeDb({}, {
      my_orders: [{ id: "o1", course_title: "RAG", course_slug: "rag", total_paise: 900, status: "paid", expired: false, created_at: "2026-12-24T10:00:00Z", paid_at: "2026-12-24T10:05:00Z", invoice_number: "AA/26/0001" }],
    });
    const [r] = await runTools({ db, userId: me, audience: "learner" }, ["my_orders"]);
    expect(rpc).toHaveBeenCalledWith("my_orders");
    expect(r).toMatchObject({ tool: "my_orders", data: { orders: [{ course: "RAG", status: "Paid", invoice: "AA/26/0001", page: "/dashboard/orders/o1" }] } });
  });

  it("scopes an instructor's courses to the courses they teach", async () => {
    const { db, calls } = fakeDb({
      courses: [{ id: "c1", slug: "rag", title: "RAG", status: "draft", price_paise: 900, cohort_price_paise: null }],
      course_stats: [{ course_id: "c1", lesson_count: 20 }],
      enrollments: [{ course_id: "c1" }, { course_id: "c1" }],
    });
    const [r] = await runTools({ db, userId: me, audience: "instructor" }, ["my_teaching"]);
    const courseQuery = calls.find((c) => c.table === "courses")!;
    expect(courseQuery.ops).toContainEqual(["eq", ["instructor_id", me]]);
    expect(r).toMatchObject({ data: { courses: [{ course: "RAG", lessons: 20, learners: 2, page: "/instructor/courses/c1" }] } });
  });

  it("filters a learner's enrollments by their own id", async () => {
    const { db, calls } = fakeDb({
      enrollments: [{ course_id: "c1", tier: "cohort", enrolled_at: "2026-12-20T00:00:00Z", completed_at: null, courses: { title: "RAG", slug: "rag" } }],
      lesson_progress: [{ course_id: "c1", completed_at: "x" }, { course_id: "c1", completed_at: "y" }],
      course_stats: [{ course_id: "c1", lesson_count: 20 }],
    });
    const [r] = await runTools({ db, userId: me, audience: "learner" }, ["my_learning"]);
    for (const t of ["enrollments", "lesson_progress"]) {
      expect(calls.find((c) => c.table === t)!.ops).toContainEqual(["eq", ["user_id", me]]);
    }
    expect(r).toMatchObject({ data: { courses: [{ course: "RAG", tier: "live cohort", lessons_done: 2, lessons_total: 20 }] } });
  });

  it("says unavailable when a lookup fails or is slow, without failing the others", async () => {
    const slow = { from: () => ({ select: () => new Promise(() => {}) }), rpc: async () => ({ data: null, error: { message: "boom" } }) } as unknown as AdaDb;
    const out = await runTools({ db: slow, userId: me, audience: "learner" }, ["my_orders", "my_certificates"], 50);
    expect(out).toEqual([{ tool: "my_orders", error: "unavailable" }, { tool: "my_certificates", error: "unavailable" }]);
  });

  it("hides test courses from the course list", async () => {
    const { db } = fakeDb({
      courses: [
        { slug: "rag", title: "Shipping RAG", subtitle: null, level: "advanced", price_paise: 900, cohort_price_paise: null },
        { slug: "test-functional-course", title: "[TEST] Functional", subtitle: null, level: "beginner", price_paise: 0, cohort_price_paise: null },
      ],
    });
    const [r] = await runTools({ db, userId: me, audience: "learner" }, ["catalog"]);
    expect((r as { data: { courses: { course: string }[] } }).data.courses.map((c) => c.course)).toEqual(["Shipping RAG"]);
  });
});
