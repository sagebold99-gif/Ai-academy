import { describe, expect, it, vi } from "vitest";
import { COURSES, NO_FILTER, PROBLEMS, SITES, TOPICS, filterProblems, isProblem } from "@/lib/practice/problems";
import { isStale, mergeStats, readCodeforces, readCodewars } from "@/lib/practice/sites";
import { codingProfileSchema, practiceDoneSchema, usernameFrom } from "@/lib/validation/practice";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const always = async () => true;

describe("the practice list", () => {
  it("has no repeats, and every link goes to its own site over https", () => {
    expect(new Set(PROBLEMS.map((p) => p.id)).size).toBe(PROBLEMS.length);
    for (const p of PROBLEMS) {
      const u = new URL(p.url);
      expect([u.protocol, u.host], p.id).toEqual(["https:", SITES[p.site].host]);
      expect(p.id, p.id).toMatch(/^[a-z]+:[A-Za-z0-9._/-]{1,120}$/); // the database's own check
    }
  });
  it("gives every course at least ten problems and every topic an easy way in", () => {
    for (const course of Object.keys(COURSES)) expect(filterProblems({ ...NO_FILTER, course }).length, course).toBeGreaterThanOrEqual(10);
    for (const topic of Object.keys(TOPICS)) expect(filterProblems({ ...NO_FILTER, topic, level: "1" }).length, topic).toBeGreaterThan(0);
  });
  it("lists every module's problems easiest first, with at least six in each", () => {
    for (const topic of Object.keys(TOPICS)) {
      const levels = filterProblems({ ...NO_FILTER, topic }).map((p) => p.level);
      expect(levels.length, topic).toBeGreaterThanOrEqual(6);
      expect(levels, topic).toEqual([...levels].sort());
    }
  });
  it("ties modules only to courses the filter offers", () => {
    for (const [id, t] of Object.entries(TOPICS)) for (const c of t.courses) expect(COURSES, id).toHaveProperty(c);
  });
  it("combines filters", () => {
    const r = filterProblems({ course: "data-science", topic: "sql", level: "1", site: "hackerrank" });
    expect(r.length).toBeGreaterThan(0);
    expect(r.every((p) => p.site === "hackerrank" && p.topic === "sql" && p.level === 1)).toBe(true);
    expect(filterProblems({ ...NO_FILTER, course: "agentic-system-design", topic: "sql" })).toEqual([]);
  });
});

describe("the coding profile form", () => {
  it("takes the name out of a pasted profile address", () => {
    expect(usernameFrom(" @tourist ")).toBe("tourist");
    expect(usernameFrom("https://codeforces.com/profile/tourist")).toBe("tourist");
    expect(usernameFrom("https://leetcode.com/u/some-one/")).toBe("some-one");
    expect(usernameFrom("www.codewars.com/users/some%20one")).toBe("some one");
  });
  it("accepts an empty form, tidies certificate links and refuses other sites", () => {
    expect(codingProfileSchema.parse({})).toEqual({ codeforces: "", codewars: "", hackerrank: "", leetcode: "", certificates: [] });
    const link = "https://www.hackerrank.com/certificates/abc123def456";
    expect(codingProfileSchema.parse({ certificates: `${link}\n${link}/?x=1\n` }).certificates).toEqual([link]);
    expect(codingProfileSchema.safeParse({ certificates: "https://evil.example/certificates/abc123def456" }).success).toBe(false);
    expect(codingProfileSchema.safeParse({ codeforces: "a/../b" }).success).toBe(false);
  });
  it("ticks only problems on the list", () => {
    expect(isProblem("leetcode:two-sum")).toBe(true);
    expect(practiceDoneSchema.parse({ problem: "leetcode:two-sum", done: "true" }).done).toBe(true);
    expect(practiceDoneSchema.safeParse({ problem: "leetcode:nope", done: "true" }).success).toBe(false);
  });
});

describe("reading Codeforces", () => {
  const sub = (contestId: number, index: string, verdict = "OK") => ({ verdict, problem: { contestId, index, name: `${contestId}${index}` } });
  it("counts each solved problem once and ticks the ones on our list", async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(json({ status: "OK", result: [{ rating: 1500, rank: "specialist" }] }))
      .mockResolvedValueOnce(json({ status: "OK", result: [sub(4, "A"), sub(4, "A"), sub(71, "A", "WRONG_ANSWER"), sub(999, "B")] }));
    const r = await readCodeforces("some.one", always, fetcher);
    expect(r.stats).toMatchObject({ state: "ok", solved: 2, points: 1500, rank: "specialist" });
    expect(r.solved).toEqual(["codeforces:4/A"]);
    expect(String(fetcher.mock.calls[0]![0])).toContain("https://codeforces.com/api/user.info?handles=some.one&");
  });
  it("tells an unknown user from a site that is down", async () => {
    const missing = vi.fn().mockResolvedValue(json({ status: "FAILED", comment: "handles: User with handle x not found" }, 400));
    expect((await readCodeforces("xxx", always, missing)).stats.state).toBe("not_found");
    expect((await readCodeforces("xxx", always, vi.fn().mockRejectedValue(new Error("down")))).stats.state).toBe("unavailable");
    expect((await readCodeforces("xxx", always, vi.fn().mockResolvedValue(json({ status: "FAILED", comment: "Call limit exceeded" }, 503)))).stats.state).toBe("unavailable");
  });
  it("sends nothing without a free slot", async () => {
    const fetcher = vi.fn();
    expect((await readCodeforces("xxx", async () => false, fetcher)).stats.state).toBe("unavailable");
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe("reading Codewars", () => {
  const user = { honor: 120, ranks: { overall: { name: "6 kyu" } }, codeChallenges: { totalCompleted: 30 } };
  it("reads the totals and ticks our kata, encoding the name", async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(json(user)).mockResolvedValueOnce(json({ data: [{ id: "523f5d21c841566fde000009" }, { id: "other" }] }));
    const r = await readCodewars("some one", fetcher);
    expect(r.stats).toMatchObject({ state: "ok", solved: 30, points: 120, rank: "6 kyu" });
    expect(r.solved).toEqual(["codewars:523f5d21c841566fde000009"]);
    expect(String(fetcher.mock.calls[0]![0])).toBe("https://www.codewars.com/api/v1/users/some%20one");
  });
  it("keeps the totals when only the second read fails, and knows a missing user", async () => {
    const half = vi.fn().mockResolvedValueOnce(json(user)).mockRejectedValueOnce(new Error("down"));
    expect(await readCodewars("x", half)).toMatchObject({ stats: { state: "ok", solved: 30 }, solved: [] });
    expect((await readCodewars("x", vi.fn().mockResolvedValue(json({}, 404)))).stats.state).toBe("not_found");
  });
});

describe("when to read again", () => {
  const at = Date.parse("2027-01-02T12:00:00Z");
  const ago = (h: number) => new Date(at - h * 3_600_000).toISOString();
  it("once a day after a good read, an hour after a failed one, never by itself for an unknown name", () => {
    expect(isStale(undefined, at)).toBe(true);
    expect(isStale({ state: "ok", tried_at: ago(23) }, at)).toBe(false);
    expect(isStale({ state: "ok", tried_at: ago(25) }, at)).toBe(true);
    expect(isStale({ state: "unavailable", tried_at: ago(2) }, at)).toBe(true);
    expect(isStale({ state: "not_found", tried_at: ago(999) }, at)).toBe(false);
  });
  it("keeps the last good totals when a site is down", () => {
    const good = { state: "ok", tried_at: ago(30), checked_at: ago(30), solved: 7 } as const;
    expect(mergeStats(good, { state: "unavailable", tried_at: ago(0) })).toEqual({ ...good, state: "unavailable", tried_at: ago(0) });
    expect(mergeStats(good, { state: "not_found", tried_at: ago(0) })).toEqual({ state: "not_found", tried_at: ago(0) });
  });
});
