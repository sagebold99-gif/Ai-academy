import "server-only";
import { serviceDb } from "@/lib/supabase/service";
import { MarkingPaused, runInSandbox, sandboxReady } from "@/lib/coding/sandbox";

/** Don't start another answer after this long, so a call stays well under the function's time limit. */
const BUDGET_MS = 100_000;

/**
 * Marks waiting answers, oldest first, or just the one given. The database hands each answer to one caller only and
 * keeps the monthly count, so it is safe to call from anywhere. When marking can't run, answers stay waiting.
 */
export async function markAnswers({ submission, limit = 1 }: { submission?: string; limit?: number } = {}): Promise<number> {
  const db = serviceDb();
  if (!db || !sandboxReady()) return 0;
  const start = Date.now();
  let marked = 0;
  for (let i = 0; i < limit && Date.now() - start < BUDGET_MS; i++) {
    const { data: job, error } = await db.rpc("coding_svc_claim", submission ? { _submission: submission } : {});
    if (error) console.error(`[coding] claim failed (${error.code || "no answer"})`);
    if (error || !job) break;
    try {
      const r = await runInSandbox(job.language, job.code, job.tests);
      const { error: saveError } = await db.rpc("coding_svc_result", { _submission: job.id, _try: job.try, _passed: r.passed, _total: r.total, _outcome: r.outcome });
      // Left as running: the next claim takes it again after five minutes.
      if (saveError) { console.error(`[coding] saving a result failed (${saveError.code || "no answer"})`); break; }
      marked++;
    } catch (e) {
      const paused = e instanceof MarkingPaused;
      const why = paused ? e.message : "The sandbox stopped before the answer was marked";
      console.error(`[coding] ${why}`);
      await db.rpc("coding_svc_release", { _submission: job.id, _try: job.try, _why: why, _pause_minutes: paused ? e.pauseMinutes : 0 });
      break;
    }
  }
  return marked;
}
