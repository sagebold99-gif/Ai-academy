import "server-only";
import { z } from "zod";
import type { SiteStats } from "@/lib/database.types";
import { PROBLEMS } from "@/lib/practice/problems";

/**
 * Reads a learner's public totals from the two coding sites with an open API (docs/coding-practice.md). No key, no
 * scraping: LeetCode, HackerRank and CodeChef forbid that or have no open API, so we only link to them. The site
 * addresses are fixed here and the username is checked and encoded, so nothing a learner types picks the address.
 */
const TIMEOUT_MS = 8000;
/** Codeforces returns a learner's newest submissions first; this many is plenty for a learner and keeps the answer small. */
export const CODEFORCES_SUBMISSIONS = 2000;

export type SiteRead = { stats: SiteStats; solved: string[] };

const get = (url: string, fetcher: typeof fetch) =>
  fetcher(url, { signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store", redirect: "error", headers: { accept: "application/json" } });

const now = () => new Date().toISOString();
const failed = (state: "not_found" | "unavailable"): SiteRead => ({ stats: { state, tried_at: now() }, solved: [] });

const onList = (site: "codeforces" | "codewars", keys: Iterable<string>): string[] => {
  const have = new Set([...keys].map((k) => `${site}:${k}`));
  return PROBLEMS.filter((p) => p.site === site && have.has(p.id)).map((p) => p.id);
};

const cfUser = z.object({ status: z.literal("OK"), result: z.array(z.object({ rating: z.number().optional(), rank: z.string().max(60).optional() })).min(1) });
const cfStatus = z.object({
  status: z.literal("OK"),
  result: z.array(z.object({ verdict: z.string().optional(), problem: z.object({ contestId: z.number().optional(), index: z.string(), name: z.string() }) })),
});

/** `turn` waits for a free slot: Codeforces allows one request every two seconds. It resolves to false when there is none. */
export async function readCodeforces(handle: string, turn: () => Promise<boolean>, fetcher: typeof fetch = fetch): Promise<SiteRead> {
  try {
    if (!(await turn())) return failed("unavailable");
    const u = await get(`https://codeforces.com/api/user.info?handles=${encodeURIComponent(handle)}&checkHistoricHandles=false`, fetcher);
    const body: unknown = await u.json().catch(() => null);
    const comment = (body as { comment?: unknown } | null)?.comment;
    if (typeof comment === "string" && /not found/i.test(comment)) return failed("not_found");
    const user = cfUser.parse(body).result[0]!;
    if (!(await turn())) return failed("unavailable");
    const s = await get(`https://codeforces.com/api/user.status?handle=${encodeURIComponent(handle)}&from=1&count=${CODEFORCES_SUBMISSIONS}`, fetcher);
    const accepted = cfStatus.parse(await s.json()).result.filter((x) => x.verdict === "OK");
    const keys = new Set(accepted.map((x) => (x.problem.contestId ? `${x.problem.contestId}/${x.problem.index}` : x.problem.name)));
    const at = now();
    return {
      stats: { state: "ok", tried_at: at, checked_at: at, solved: keys.size, points: user.rating, rank: user.rank },
      solved: onList("codeforces", keys),
    };
  } catch {
    return failed("unavailable");
  }
}

const cwUser = z.object({
  honor: z.number(), ranks: z.object({ overall: z.object({ name: z.string().max(60) }) }), codeChallenges: z.object({ totalCompleted: z.number() }),
});
const cwDone = z.object({ data: z.array(z.object({ id: z.string() })) });

export async function readCodewars(username: string, fetcher: typeof fetch = fetch): Promise<SiteRead> {
  const base = `https://www.codewars.com/api/v1/users/${encodeURIComponent(username)}`;
  try {
    const u = await get(base, fetcher);
    if (u.status === 404) return failed("not_found");
    if (!u.ok) return failed("unavailable");
    const user = cwUser.parse(await u.json());
    // The newest 200 completed kata, enough to tick off ours. Totals still count when this second read fails.
    const ids = await get(`${base}/code-challenges/completed?page=0`, fetcher).then(async (r) => cwDone.parse(await r.json()).data.map((x) => x.id)).catch(() => []);
    const at = now();
    return {
      stats: { state: "ok", tried_at: at, checked_at: at, solved: user.codeChallenges.totalCompleted, points: user.honor, rank: user.ranks.overall.name },
      solved: onList("codewars", ids),
    };
  } catch {
    return failed("unavailable");
  }
}

/** Keeps the last good totals when a site is down, so a bad day on their side never empties the page. */
export function mergeStats(old: SiteStats | undefined, next: SiteStats): SiteStats {
  return next.state === "unavailable" && old?.checked_at ? { ...old, state: "unavailable", tried_at: next.tried_at } : next;
}

const HOUR = 3_600_000;
/** Once a day when it worked, an hour after a failed try, and only on "Update now" when the username doesn't exist. */
export function isStale(s: SiteStats | undefined, at = Date.now()): boolean {
  if (!s) return true;
  if (s.state === "not_found") return false;
  return at - Date.parse(s.tried_at) > (s.state === "ok" ? 24 * HOUR : HOUR);
}
