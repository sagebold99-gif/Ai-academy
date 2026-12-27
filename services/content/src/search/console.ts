import type pg from "pg";

/**
 * Weekly read of Google Search Console (docs/search-numbers.md): how often the site showed in Google Search, how often
 * it was clicked, and for which search words, pages, countries and devices.
 * https://developers.google.com/webmaster-tools/v1/searchanalytics/query
 *
 * Read-only: the sign-in carries the scope webmasters.readonly, and the only call made is searchAnalytics.query.
 * Google's dates are Pacific Time and its final numbers run a few days behind, so a week is read only once its
 * Sunday is at least three days old, and the last few weeks are read again each run because Google corrects them.
 * Tokens never reach logs or error messages, and search words are never logged (Actions logs are public).
 */
type Fetch = typeof fetch;
export type SearchOptions = { clientId: string; clientSecret: string; refreshToken: string; site: string; fetchImpl?: Fetch };
export type SearchKind = "query" | "page" | "country" | "device";
export type SearchRow = { kind: SearchKind; key: string; clicks: number; impressions: number; position: number | null };
export type SearchWeek = { start: string; end: string };
export type WeekNumbers = { clicks: number; impressions: number; position: number | null; rows: SearchRow[] };

export interface SearchRepo {
  save(week: string, n: WeekNumbers): Promise<void>;
  failed(error: string): Promise<void>;
}

export function pgSearchRepo(pool: pg.Pool): SearchRepo {
  return {
    async save(week, n) {
      await pool.query("select content.search_save($1::date, $2, $3, $4, $5::jsonb)", [
        week, n.clicks, n.impressions, n.position, JSON.stringify(n.rows),
      ]);
    },
    async failed(error) {
      await pool.query("select content.search_failed($1)", [error]);
    },
  };
}

/** A problem with the read. `setup` = the owner has to fix the sign-in or the access; trying again won't help. */
export class SearchError extends Error {
  constructor(message: string, readonly setup = false) {
    super(message);
  }
}

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const TIMEOUT_MS = 30_000;
const DAY_MS = 86_400_000;
/** Final numbers are usually two to three days behind. */
export const LAG_DAYS = 3;
/** How many rows of each kind are kept for a week (200 in all is the database's limit). */
export const ROW_LIMITS: Record<SearchKind, number> = { query: 50, page: 50, country: 25, device: 5 };
const KINDS: SearchKind[] = ["query", "page", "country", "device"];

const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** The last `count` complete Monday-to-Sunday weeks whose Sunday is at least `lagDays` old, newest first. */
export function completeWeeks(now: Date, count: number, lagDays = LAG_DAYS): SearchWeek[] {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const lastFinal = today - lagDays * DAY_MS;
  const sunday = lastFinal - new Date(lastFinal).getUTCDay() * DAY_MS; // getUTCDay: 0 = Sunday
  const weeks: SearchWeek[] = [];
  for (let i = 0; i < Math.max(0, Math.min(count, 12)); i++) {
    const end = sunday - i * 7 * DAY_MS;
    weeks.push({ start: ymd(end - 6 * DAY_MS), end: ymd(end) });
  }
  return weeks;
}

type GoogleError = { error?: string | { message?: string; status?: string; errors?: { reason?: string }[] } };
const reasonOf = (j: GoogleError) =>
  typeof j.error === "object" ? (j.error.errors?.[0]?.reason ?? j.error.status ?? "") : (j.error ?? "");

async function send(o: SearchOptions, url: string, init: RequestInit, what: string): Promise<Response> {
  try {
    return await (o.fetchImpl ?? fetch)(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new SearchError(`${what} did not answer`);
  }
}

/** A short-lived access token from the refresh token. */
export async function searchAccessToken(o: SearchOptions): Promise<string> {
  const res = await send(o, TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token", client_id: o.clientId, client_secret: o.clientSecret, refresh_token: o.refreshToken,
    }).toString(),
  }, "Google sign-in");
  const j = (await res.json().catch(() => ({}))) as GoogleError & { access_token?: unknown };
  if (res.ok && typeof j.access_token === "string") return j.access_token;
  const reason = reasonOf(j);
  if (reason === "invalid_grant") {
    throw new SearchError("The Search Console refresh token expired or was revoked: make a new one (docs/search-numbers.md)", true);
  }
  if (reason === "invalid_client" || reason === "unauthorized_client") {
    throw new SearchError("The Google client id or secret for Search Console is wrong", true);
  }
  throw new SearchError(`Google sign-in failed (HTTP ${res.status})`);
}

type ApiRow = { keys?: unknown; clicks?: unknown; impressions?: unknown; position?: unknown };
const whole = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v) : 0);
const place = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 1 ? Math.round(v * 100) / 100 : null);

/** One searchAnalytics.query call: web search only, final numbers only. */
export async function searchQuery(
  o: SearchOptions, token: string, week: SearchWeek, dimension: SearchKind | null, rowLimit: number,
): Promise<ApiRow[]> {
  const url = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(o.site)}/searchAnalytics/query`;
  const body = {
    startDate: week.start, endDate: week.end, type: "web", dataState: "final", rowLimit,
    ...(dimension ? { dimensions: [dimension] } : {}),
  };
  const res = await send(o, url, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  }, "Search Console");
  const j = (await res.json().catch(() => ({}))) as GoogleError & { rows?: unknown };
  if (!res.ok) {
    const reason = reasonOf(j);
    if (res.status === 401) throw new SearchError("Search Console refused the sign-in: make a new refresh token", true);
    if (res.status === 403 && /quota|rateLimit/i.test(reason)) throw new SearchError("Search Console's limit is reached; the next run tries again");
    if (res.status === 403) {
      throw new SearchError("The signed-in Google account can't read this site in Search Console, or the Search Console API is not switched on", true);
    }
    if (res.status === 404) throw new SearchError("Search Console doesn't know this site: check GSC_SITE", true);
    throw new SearchError(`Search Console read failed (HTTP ${res.status}${reason ? `, ${reason.slice(0, 40)}` : ""})`);
  }
  return Array.isArray(j.rows) ? (j.rows as ApiRow[]) : [];
}

/** A week's totals and its top rows of each kind: five calls. */
export async function readWeek(o: SearchOptions, token: string, week: SearchWeek): Promise<WeekNumbers> {
  const total = (await searchQuery(o, token, week, null, 1))[0];
  const impressions = whole(total?.impressions);
  const n: WeekNumbers = { clicks: whole(total?.clicks), impressions, position: impressions > 0 ? place(total?.position) : null, rows: [] };
  if (impressions === 0) return n; // nothing was shown, so there is nothing to split
  for (const kind of KINDS) {
    for (const r of await searchQuery(o, token, week, kind, ROW_LIMITS[kind])) {
      const key = Array.isArray(r.keys) && typeof r.keys[0] === "string" ? r.keys[0].trim().slice(0, 300) : "";
      if (key) n.rows.push({ kind, key, clicks: whole(r.clicks), impressions: whole(r.impressions), position: place(r.position) });
    }
  }
  return n;
}

export type SearchDeps = {
  repo: SearchRepo;
  /** null while the three secrets are not set: the run does nothing and says so. */
  options: SearchOptions | null;
  now: Date;
  /** How many of the latest complete weeks to read (again). */
  weeks: number;
  log: (msg: string) => void;
};
export type SearchStats = { weeks: number; rows: number; setUp: boolean };

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 200);

export async function runSearchConsole(d: SearchDeps): Promise<SearchStats> {
  if (!d.options) {
    d.log("search-console: not set up yet (GSC_CLIENT_ID, GSC_CLIENT_SECRET and GSC_REFRESH_TOKEN are missing); nothing read");
    return { weeks: 0, rows: 0, setUp: false };
  }
  const stats: SearchStats = { weeks: 0, rows: 0, setUp: true };
  try {
    const token = await searchAccessToken(d.options);
    // Oldest first, so a failure half-way leaves the newest week for the next run rather than a gap.
    for (const week of completeWeeks(d.now, d.weeks).reverse()) {
      const n = await readWeek(d.options, token, week);
      await d.repo.save(week.start, n);
      stats.weeks++;
      stats.rows += n.rows.length;
    }
  } catch (e) {
    await d.repo.failed(errText(e)).catch(() => undefined); // the read's own error is the one to show
    throw e;
  }
  d.log(`search-console: ${stats.weeks} week(s) saved, ${stats.rows} row(s)`);
  return stats;
}
