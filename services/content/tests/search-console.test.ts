import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import {
  completeWeeks, readWeek, runSearchConsole, searchAccessToken, searchQuery, SearchError,
  type SearchRepo, type WeekNumbers,
} from "../src/search/console.js";

type Reply = { status: number; json: unknown };
function fake(replies: Reply[]) {
  const calls: { url: string; body: string }[] = [];
  const fetchImpl = (async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: String(url), body: String(init?.body ?? "") });
    const r = replies.shift();
    if (!r) throw new Error("no more replies");
    return new Response(JSON.stringify(r.json), { status: r.status });
  }) as typeof fetch;
  return { calls, fetchImpl };
}
const opts = (fetchImpl: typeof fetch) => ({
  clientId: "1-a.apps.googleusercontent.com", clientSecret: "s3cret", refreshToken: "r3fresh", site: "sc-domain:shipaiacademy.com", fetchImpl,
});
const week = { start: "2026-12-14", end: "2026-12-20" };
const token = { status: 200, json: { access_token: "tok" } };
const totals = (clicks: number, impressions: number, position = 12.345) => ({ status: 200, json: { rows: [{ clicks, impressions, ctr: 0.1, position }] } });
const rows = (...keys: string[]) => ({ status: 200, json: { rows: keys.map((k, i) => ({ keys: [k], clicks: i, impressions: i + 1, position: 3 + i })) } });

function repo() {
  const saved: { week: string; n: WeekNumbers }[] = [];
  const failures: string[] = [];
  const r: SearchRepo = {
    async save(w, n) { saved.push({ week: w, n }); },
    async failed(e) { failures.push(e); },
  };
  return { r, saved, failures };
}

describe("which weeks are read", () => {
  it("takes whole Monday-to-Sunday weeks whose Sunday is at least three days old", () => {
    // Monday 28 Dec 2026: the week that ended on Sunday the 27th is only one day old, so the newest is 14 to 20 Dec.
    expect(completeWeeks(new Date("2026-12-28T03:10:00Z"), 2)).toEqual([
      { start: "2026-12-14", end: "2026-12-20" }, { start: "2026-12-07", end: "2026-12-13" },
    ]);
    // Wednesday 30 Dec: Sunday the 27th is three days old now.
    expect(completeWeeks(new Date("2026-12-30T00:00:00Z"), 1)).toEqual([{ start: "2026-12-21", end: "2026-12-27" }]);
    // Across a year end, and never more than twelve weeks.
    expect(completeWeeks(new Date("2027-01-06T12:00:00Z"), 1)).toEqual([{ start: "2026-12-28", end: "2027-01-03" }]);
    expect(completeWeeks(new Date("2027-01-06T12:00:00Z"), 99)).toHaveLength(12);
    expect(completeWeeks(new Date("2027-01-06T12:00:00Z"), 0)).toEqual([]);
  });

  it("every week starts on a Monday and ends on a Sunday", () => {
    for (const w of completeWeeks(new Date("2027-03-17T09:00:00Z"), 12)) {
      expect(new Date(`${w.start}T00:00:00Z`).getUTCDay()).toBe(1);
      expect(new Date(`${w.end}T00:00:00Z`).getUTCDay()).toBe(0);
    }
  });
});

describe("the Search Console sign-in", () => {
  it("swaps the refresh token for an access token", async () => {
    const f = fake([token]);
    expect(await searchAccessToken(opts(f.fetchImpl))).toBe("tok");
    expect(f.calls[0]?.url).toBe("https://oauth2.googleapis.com/token");
    expect(f.calls[0]?.body).toContain("grant_type=refresh_token");
  });

  it("says what to fix, without the secrets", async () => {
    const expired = fake([{ status: 400, json: { error: "invalid_grant" } }]);
    const e = await searchAccessToken(opts(expired.fetchImpl)).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(SearchError);
    expect((e as SearchError).setup).toBe(true);
    expect((e as SearchError).message).toMatch(/refresh token expired or was revoked/);
    expect((e as SearchError).message).not.toMatch(/r3fresh|s3cret/);
    const wrong = fake([{ status: 401, json: { error: "invalid_client" } }]);
    await expect(searchAccessToken(opts(wrong.fetchImpl))).rejects.toThrow(/client id or secret/);
  });
});

describe("one Search Console call", () => {
  it("asks for web search, final numbers and one dimension, at the property's own address", async () => {
    const f = fake([rows("llm engineering course")]);
    await searchQuery(opts(f.fetchImpl), "tok", week, "query", 50);
    expect(f.calls[0]?.url).toBe("https://www.googleapis.com/webmasters/v3/sites/sc-domain%3Ashipaiacademy.com/searchAnalytics/query");
    expect(JSON.parse(f.calls[0]!.body)).toEqual({
      startDate: "2026-12-14", endDate: "2026-12-20", type: "web", dataState: "final", rowLimit: 50, dimensions: ["query"],
    });
  });

  it("turns Google's refusals into plain reasons", async () => {
    const forbidden = fake([{ status: 403, json: { error: { status: "PERMISSION_DENIED", message: "User does not have sufficient permission for site 'sc-domain:x'" } } }]);
    const e = await searchQuery(opts(forbidden.fetchImpl), "tok", week, null, 1).catch((x: unknown) => x);
    expect((e as SearchError).setup).toBe(true);
    expect((e as SearchError).message).toMatch(/can't read this site/);
    const busy = fake([{ status: 503, json: {} }]);
    const b = await searchQuery(opts(busy.fetchImpl), "tok", week, null, 1).catch((x: unknown) => x);
    expect((b as SearchError).setup).toBe(false);
    expect((b as SearchError).message).toBe("Search Console read failed (HTTP 503)");
  });
});

describe("a week's numbers", () => {
  it("reads the totals, then the top search words, pages, countries and devices", async () => {
    const f = fake([totals(2, 30), rows("llm engineering course", "rag course"), rows("https://shipaiacademy.com/"), rows("ind", "gbr"), rows("DESKTOP")]);
    const n = await readWeek(opts(f.fetchImpl), "tok", week);
    expect(n.clicks).toBe(2);
    expect(n.impressions).toBe(30);
    expect(n.position).toBe(12.35);
    expect(n.rows.map((r) => `${r.kind}:${r.key}`)).toEqual([
      "query:llm engineering course", "query:rag course", "page:https://shipaiacademy.com/", "country:ind", "country:gbr", "device:DESKTOP",
    ]);
    expect(n.rows[1]).toEqual({ kind: "query", key: "rag course", clicks: 1, impressions: 2, position: 4 });
    expect(f.calls).toHaveLength(5);
  });

  it("makes one call for a week in which the site was never shown", async () => {
    const f = fake([{ status: 200, json: {} }]);
    expect(await readWeek(opts(f.fetchImpl), "tok", week)).toEqual({ clicks: 0, impressions: 0, position: null, rows: [] });
    expect(f.calls).toHaveLength(1);
  });

  it("drops rows without a key and numbers that aren't numbers", async () => {
    const f = fake([totals(1, 1), { status: 200, json: { rows: [{ keys: [""], clicks: 1 }, { keys: ["ok"], clicks: "9", impressions: -3, position: 0.4 }, { clicks: 1 }] } }, rows(), rows(), rows()]);
    const n = await readWeek(opts(f.fetchImpl), "tok", week);
    expect(n.rows).toEqual([{ kind: "query", key: "ok", clicks: 0, impressions: 0, position: null }]);
  });
});

describe("the weekly run", () => {
  const now = new Date("2026-12-30T03:10:00Z");

  it("does nothing, and says so, while the secrets are missing", async () => {
    const { r, saved, failures } = repo();
    const lines: string[] = [];
    expect(await runSearchConsole({ repo: r, options: null, now, weeks: 4, log: (m) => lines.push(m) })).toEqual({ weeks: 0, rows: 0, setUp: false });
    expect(saved).toEqual([]);
    expect(failures).toEqual([]);
    expect(lines[0]).toMatch(/not set up yet/);
  });

  it("saves each week, oldest first, and logs counts only", async () => {
    const f = fake([token, { status: 200, json: {} }, totals(2, 3), rows("secret search words"), rows("https://shipaiacademy.com/"), rows("ind"), rows("DESKTOP")]);
    const { r, saved } = repo();
    const lines: string[] = [];
    const stats = await runSearchConsole({ repo: r, options: opts(f.fetchImpl), now, weeks: 2, log: (m) => lines.push(m) });
    expect(stats).toEqual({ weeks: 2, rows: 4, setUp: true });
    expect(saved.map((s) => s.week)).toEqual(["2026-12-14", "2026-12-21"]);
    expect(saved[1]?.n.clicks).toBe(2);
    expect(lines.join("\n")).toBe("search-console: 2 week(s) saved, 4 row(s)");
    expect(lines.join("\n")).not.toMatch(/secret search words|tok/);
  });

  it("records why a run failed and still fails the job", async () => {
    const f = fake([{ status: 400, json: { error: "invalid_grant" } }]);
    const { r, saved, failures } = repo();
    await expect(runSearchConsole({ repo: r, options: opts(f.fetchImpl), now, weeks: 2, log: () => undefined })).rejects.toThrow(SearchError);
    expect(saved).toEqual([]);
    expect(failures[0]).toMatch(/refresh token expired/);
  });
});

describe("the settings", () => {
  const base = { DATABASE_URL: "postgres://u@h/db" };
  it("defaults to the academy's domain property and four weeks", () => {
    const c = loadConfig(base);
    expect(c.GSC_SITE).toBe("sc-domain:shipaiacademy.com");
    expect(c.GSC_WEEKS).toBe(4);
    expect(c.GSC_CLIENT_ID).toBeUndefined();
  });
  it("treats empty secrets as unset and refuses a site that isn't a property name", () => {
    expect(loadConfig({ ...base, GSC_CLIENT_ID: "", GSC_CLIENT_SECRET: "", GSC_REFRESH_TOKEN: "", GSC_SITE: "" }).GSC_CLIENT_SECRET).toBeUndefined();
    expect(() => loadConfig({ ...base, GSC_SITE: "shipaiacademy.com" })).toThrow();
    expect(loadConfig({ ...base, GSC_SITE: "https://shipaiacademy.com/" }).GSC_SITE).toBe("https://shipaiacademy.com/");
  });
});
