import { describe, expect, it } from "vitest";
import type { Pool } from "pg";
import { PgOutboxRepo } from "../src/outbox.js";

/** A pool that records queries and answers whether the database has the stop switch's check. */
function pool(hasCheck: boolean | "error") {
  const sql: string[] = [];
  const p = {
    query: async (text: string) => {
      sql.push(text);
      if (text.includes("to_regprocedure")) {
        if (hasCheck === "error") throw new Error("no answer");
        return { rows: [{ ok: hasCheck }] };
      }
      return { rows: [] };
    },
  };
  return { pool: p as unknown as Pool, sql };
}

describe("the stop switch in the email sender", () => {
  it("skips held agent emails when the database has the check, and asks only once", async () => {
    const { pool: p, sql } = pool(true);
    const repo = new PgOutboxRepo(p);
    await repo.claim(10);
    await repo.claim(10);
    expect(sql.filter((q) => q.includes("to_regprocedure"))).toHaveLength(1);
    const claims = sql.filter((q) => q.includes("update notify.outbox"));
    expect(claims).toHaveLength(2);
    for (const q of claims) expect(q).toContain("and not notify.held(template)");
  });
  it("claims as before on a database without the check (before the migration)", async () => {
    for (const has of [false, "error"] as const) {
      const { pool: p, sql } = pool(has);
      await new PgOutboxRepo(p).claim(10);
      const claim = sql.find((q) => q.includes("update notify.outbox"))!;
      expect(claim).not.toContain("notify.held");
    }
  });
});
