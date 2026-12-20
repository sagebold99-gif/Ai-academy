import { describe, expect, it } from "vitest";
import { instagramReelMetrics, runInsights, youtubeStatistics, type DueMetric, type InsightsRepo, type Metrics } from "../src/video/insights.js";

type Reply = { status: number; json: unknown };
function fake(replies: Reply[]) {
  const urls: string[] = [];
  const fetchImpl = (async (url: string | URL) => {
    urls.push(String(url));
    const r = replies.shift();
    if (!r) throw new Error("no more replies");
    return new Response(JSON.stringify(r.json), { status: r.status });
  }) as typeof fetch;
  return { urls, fetchImpl };
}
const ig = (fetchImpl: typeof fetch) => ({ token: "t", userId: "1784", version: "v24.0", fetchImpl });
const yt = (fetchImpl: typeof fetch) => ({ clientId: "1-a.apps.googleusercontent.com", clientSecret: "s", refreshToken: "r", fetchImpl });

const igData = {
  data: [
    { name: "views", period: "lifetime", values: [{ value: 1200 }] },
    { name: "reach", period: "lifetime", values: [{ value: 900 }] },
    { name: "saved", period: "lifetime", values: [{ value: 30 }] },
    { name: "ig_reels_avg_watch_time", period: "lifetime", values: [{ value: 9500 }] },
  ],
};

describe("Instagram Reel insights", () => {
  it("reads the lifetime numbers and leaves missing ones empty", async () => {
    const f = fake([{ status: 200, json: igData }]);
    const m = await instagramReelMetrics("17890000000000001", ig(f.fetchImpl));
    expect(m).toEqual({ views: 1200, reach: 900, likes: null, comments: null, saves: 30, shares: null, avgWatchMs: 9500 });
    expect(f.urls[0]).toMatch(/^https:\/\/graph\.instagram\.com\/v24\.0\/17890000000000001\/insights\?metric=views%2Creach/);
  });

  it("falls back to the basic metrics when Instagram refuses one", async () => {
    const f = fake([
      { status: 400, json: { error: { code: 100, message: "metric not supported" } } },
      { status: 200, json: { data: [{ name: "reach", values: [{ value: 5 }] }] } },
    ]);
    const m = await instagramReelMetrics("17890000000000001", ig(f.fetchImpl));
    expect(m.reach).toBe(5);
    expect(f.urls[1]).not.toContain("views");
  });

  it("refuses an id that isn't an Instagram media id", async () => {
    await expect(instagramReelMetrics("../me", ig(fake([]).fetchImpl))).rejects.toThrow(/not an Instagram media id/);
  });
});

describe("YouTube statistics", () => {
  it("reads views, likes and comments for many videos in one call", async () => {
    const f = fake([{ status: 200, json: { items: [{ id: "abcDEF12345", statistics: { viewCount: "800", likeCount: "40", commentCount: "2" } }] } }]);
    const out = await youtubeStatistics(["abcDEF12345", "bad id!"], "at", yt(f.fetchImpl));
    expect(out.get("abcDEF12345")).toMatchObject({ views: 800, likes: 40, comments: 2, reach: null });
    expect(f.urls[0]).toBe("https://www.googleapis.com/youtube/v3/videos?part=statistics&id=abcDEF12345");
  });

  it("says when the sign-in lacks the read-only scope", async () => {
    const f = fake([{ status: 403, json: { error: { errors: [{ reason: "insufficientPermissions" }] } } }]);
    await expect(youtubeStatistics(["abcDEF12345"], "at", yt(f.fetchImpl))).rejects.toMatchObject({
      channelProblem: true, message: expect.stringMatching(/youtube\.readonly/),
    });
  });
});

describe("insights job", () => {
  function repo(due: DueMetric[]): InsightsRepo & { calls: string[] } {
    const calls: string[] = [];
    return {
      calls,
      due: async () => due,
      save: async (id: string, p: string, m: Metrics) => { calls.push(`save:${id}:${p}:${m.views}`); },
      failed: async (id: string, p: string, e: string) => { calls.push(`failed:${id}:${p}:${e}`); },
    };
  }

  it("measures both networks and marks a removed YouTube video", async () => {
    const igF = fake([{ status: 200, json: igData }]);
    const ytF = fake([
      { status: 200, json: { access_token: "at" } },
      { status: 200, json: { items: [{ id: "abcDEF12345", statistics: { viewCount: "800" } }] } },
    ]);
    const r = repo([
      { video_id: "v1", platform: "instagram", external_id: "17890000000000001" },
      { video_id: "v1", platform: "youtube", external_id: "abcDEF12345" },
      { video_id: "v2", platform: "youtube", external_id: "goneVIDEO01" },
    ]);
    const stats = await runInsights({ repo: r, instagram: ig(igF.fetchImpl), youtube: yt(ytF.fetchImpl), log: () => {} });
    expect(stats).toEqual({ measured: 2, failed: 1, skipped: 0 });
    expect(r.calls).toEqual([
      "save:v1:instagram:1200",
      "save:v1:youtube:800",
      "failed:v2:youtube:not found on YouTube (removed, or no longer visible)",
    ]);
  });

  it("skips a network that isn't connected", async () => {
    const r = repo([{ video_id: "v1", platform: "youtube", external_id: "abcDEF12345" }]);
    const stats = await runInsights({ repo: r, instagram: null, youtube: null, log: () => {} });
    expect(stats.skipped).toBe(1);
    expect(r.calls).toEqual([]);
  });
});
