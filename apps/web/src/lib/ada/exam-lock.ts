import "server-only";
import { serviceDb } from "@/lib/supabase/service";

/**
 * Ada is off while the signed-in person has a course exam or a timed coding test in progress (Rishi, 2026-12-29:
 * "Turn off ada while exam is going on"). Checked on the server, so another tab or a direct call can't get round it.
 *
 * An attempt counts only while it is open and its time has not run out, so Ada comes back by herself when the person
 * hands it in, when the time runs out, and for an attempt left open in a closed tab. Help requests to a person still
 * work during an exam: only Ada's answers stop.
 *
 * Learners can't read attempt rows directly (RLS, no policy), so this uses the service client with the user id taken
 * from the session, never from the request. No database change is needed. Without SUPABASE_SECRET_KEY it can't check
 * and lets Ada answer, as before.
 */

export const EXAM_PAUSE_TEXT =
  "I'm switched off while your exam or coding test is in progress, so the work stays your own. " +
  "I'll be back as soon as you hand it in or the time runs out. If something on the site is broken, you can still send a help request to the team.";

type Rows = PromiseLike<{ data: unknown[] | null; error: unknown }>;
type Filter = {
  eq(column: string, value: string): Filter;
  is(column: string, value: null): Filter;
  gt(column: string, value: string): Filter;
  limit(n: number): Rows;
};
/** The few query calls this check makes; the attempt tables aren't in the generated types. */
export type LockDb = { from(table: string): { select(columns: string): Filter } };

export async function testInProgress(
  userId: string,
  db: LockDb | null = serviceDb() as unknown as LockDb | null,
  now: Date = new Date(),
): Promise<boolean> {
  if (!db || !userId) return false;
  const at = now.toISOString();
  const [exam, coding] = await Promise.all([
    db.from("exam_attempts").select("id").eq("user_id", userId).eq("status", "in_progress").gt("deadline_at", at).limit(1),
    db.from("coding_attempts").select("id").eq("user_id", userId).is("finished_at", null).gt("deadline_at", at).limit(1),
  ]);
  if (exam.error || coding.error) console.warn("ada: exam check failed");
  return (exam.data?.length ?? 0) > 0 || (coding.data?.length ?? 0) > 0;
}
