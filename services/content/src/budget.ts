import type pg from "pg";

/**
 * The day's model budget (docs/automation/llm-budget.md, migration 20261226600000). The worker counts each call it
 * hands the LLM hub to its job's team, and sizes its batches by what the team has left today. Before the migration is
 * applied, nothing is counted and every job may use as much as it did before.
 */
export interface BudgetRepo {
  available(): Promise<boolean>;
  /** Calls the job's team has left today (a large number for live work and jobs that aren't metered). */
  left(tag: string): Promise<number>;
  /** Counts n calls for the job's team today. */
  used(tag: string, n: number): Promise<void>;
  /** Queues up to n lesson drafts for published lessons with no notes or no quiz (learn.draft_fill). */
  fillDrafts(n: number): Promise<number>;
}

/** What left() answers when the budget isn't there yet: as good as no limit. */
export const NO_LIMIT = 100_000;

export function pgBudgetRepo(pool: pg.Pool): BudgetRepo {
  let ready: Promise<boolean> | null = null;
  const available = () =>
    (ready ??= pool
      .query<{ ok: boolean }>(
        "select to_regprocedure('ops.llm_left(text)') is not null and to_regprocedure('learn.draft_fill(integer)') is not null as ok",
      )
      .then((r) => r.rows[0]?.ok ?? false)
      .catch(() => false));
  return {
    available,
    async left(tag) {
      if (!(await available())) return NO_LIMIT;
      const r = await pool.query<{ n: number }>("select ops.llm_left($1) as n", [tag]);
      return Number(r.rows[0]?.n ?? NO_LIMIT);
    },
    async used(tag, n) {
      if (n <= 0 || !(await available())) return;
      await pool.query("select ops.llm_used($1, $2)", [tag, n]);
    },
    async fillDrafts(n) {
      if (n <= 0 || !(await available())) return 0;
      const r = await pool.query<{ n: number }>("select learn.draft_fill($1) as n", [n]);
      return Number(r.rows[0]?.n ?? 0);
    },
  };
}

/** The meter to put on the shared LLM options: counts calls, and never lets counting stop a model call. */
export function budgetMeter(budget: Pick<BudgetRepo, "used">): (tag: string, n: number) => Promise<void> {
  return async (tag, n) => {
    try {
      await budget.used(tag, n);
    } catch {
      // Counting is best effort: a missed count only means the team may use a few more calls today.
    }
  };
}

/** A batch size that fits what is left today: min(wanted, left), never below 0. */
export const fitBudget = (wanted: number, left: number): number => Math.max(0, Math.min(wanted, Math.floor(left)));
