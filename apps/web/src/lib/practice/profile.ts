import "server-only";
import { createHash } from "node:crypto";
import { getSessionUser } from "@/lib/auth/dal";
import type { CodingProfile, SiteStats } from "@/lib/database.types";
import { isStale, mergeStats, readCodeforces, readCodewars, type SiteRead } from "@/lib/practice/sites";
import { createClient } from "@/lib/supabase/server";
import { serviceDb } from "@/lib/supabase/service";

/** The signed-in learner's coding profile, or null when signed out, suspended, or before the migration is applied. */
export async function getCodingProfile(): Promise<CodingProfile | null> {
  const user = await getSessionUser();
  if (!user || user.profile.is_suspended) return null;
  const { data, error } = await (await createClient()).rpc("coding_profile_mine");
  return error || !data ? null : (data as CodingProfile);
}

export const profileIsStale = (p: CodingProfile): boolean =>
  (!!p.codeforces && isStale(p.stats.codeforces)) || (!!p.codewars && isStale(p.stats.codewars));

const CODEFORCES_KEY = createHash("sha256").update("codeforces.com/api").digest("hex");

/** One Codeforces request every two seconds for the whole academy, counted in the database. */
async function codeforcesTurn(): Promise<boolean> {
  const db = serviceDb();
  if (!db) return false;
  for (let i = 0; i < 5; i++) {
    const { data, error } = await db.rpc("check_keyed_rate_limit", { _bucket: "codeforces.api", _subject: CODEFORCES_KEY, _max: 1, _window_seconds: 2 });
    if (error) return false;
    if (data) return true;
    await new Promise((r) => setTimeout(r, 1100));
  }
  return false;
}

/** Reads the sites for `userId` and saves the totals. With `force`, also when they were read a moment ago. */
export async function refreshStats(userId: string, p: CodingProfile, force = false): Promise<void> {
  const db = serviceDb();
  if (!db) return;
  const save = async (site: "codeforces" | "codewars", username: string, old: SiteStats | undefined, read: SiteRead) => {
    await db.rpc("coding_profile_set_stats", { _user_id: userId, _site: site, _username: username, _stats: mergeStats(old, read.stats), _solved: read.solved });
  };
  const jobs: Promise<void>[] = [];
  if (p.codeforces && (force || isStale(p.stats.codeforces))) {
    jobs.push(readCodeforces(p.codeforces, codeforcesTurn).then((r) => save("codeforces", p.codeforces!, p.stats.codeforces, r)));
  }
  if (p.codewars && (force || isStale(p.stats.codewars))) {
    jobs.push(readCodewars(p.codewars).then((r) => save("codewars", p.codewars!, p.stats.codewars, r)));
  }
  await Promise.all(jobs);
}
