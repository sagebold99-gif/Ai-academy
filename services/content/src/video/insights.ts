import type pg from "pg";
import { graph, PublishError, type InstagramOptions } from "../brand/networks.js";
import { googleAccessToken, type YoutubeOptions } from "./youtube.js";

/**
 * Stage C4: once a day, how each video posted in the last 30 days is doing.
 * Instagram: the media insights of a Reel (Instagram API with Instagram Login, permission
 * instagram_business_manage_insights). https://developers.facebook.com/docs/instagram-platform/reference/instagram-media/insights
 * YouTube: videos.list statistics (scope youtube.readonly next to youtube.upload).
 * https://developers.google.com/youtube/v3/docs/videos/list
 * Only counts are read; nothing is posted or changed.
 */
export type Metrics = {
  views: number | null; reach: number | null; likes: number | null; comments: number | null;
  saves: number | null; shares: number | null; avgWatchMs: number | null;
};
export type DueMetric = { video_id: string; platform: "instagram" | "youtube"; external_id: string };

export interface InsightsRepo {
  due(limit: number): Promise<DueMetric[]>;
  save(id: string, platform: DueMetric["platform"], m: Metrics): Promise<void>;
  failed(id: string, platform: DueMetric["platform"], error: string): Promise<void>;
}

export function pgInsightsRepo(pool: pg.Pool): InsightsRepo {
  return {
    async due(limit) {
      return (await pool.query<DueMetric>("select video_id, platform, external_id from content.insights_due($1)", [limit])).rows;
    },
    async save(id, platform, m) {
      await pool.query("select content.insights_save($1, $2, $3, $4, $5, $6, $7, $8, $9)", [
        id, platform, m.views, m.reach, m.likes, m.comments, m.saves, m.shares, m.avgWatchMs,
      ]);
    },
    async failed(id, platform, error) {
      await pool.query("select content.insights_failed($1, $2, $3)", [id, platform, error]);
    },
  };
}

const count = (v: unknown): number | null => {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
};

// Newest metric names (views replaced plays and impressions in 2025). Some may be missing for a post.
const IG_METRICS = ["views", "reach", "likes", "comments", "saved", "shares", "ig_reels_avg_watch_time"];
const IG_BASIC = ["reach", "likes", "comments", "saved", "shares"];

export async function instagramReelMetrics(mediaId: string, o: InstagramOptions): Promise<Metrics> {
  if (!/^\d{5,30}$/.test(mediaId)) throw new PublishError("not an Instagram media id", false);
  let r: Record<string, unknown>;
  try {
    r = await graph(o, "GET", `${mediaId}/insights`, { metric: IG_METRICS.join(",") }, false);
  } catch (e) {
    // One metric Instagram doesn't offer for this post fails the whole call: try the basic set once.
    if (e instanceof PublishError && !e.channelProblem && !e.retryable) {
      r = await graph(o, "GET", `${mediaId}/insights`, { metric: IG_BASIC.join(",") }, false);
    } else {
      throw e;
    }
  }
  const byName = new Map<string, number | null>();
  for (const item of Array.isArray(r.data) ? r.data : []) {
    const it = item as { name?: unknown; values?: { value?: unknown }[]; total_value?: { value?: unknown } };
    if (typeof it.name === "string") byName.set(it.name, count(it.values?.[0]?.value ?? it.total_value?.value));
  }
  const get = (k: string) => byName.get(k) ?? null;
  return {
    views: get("views"), reach: get("reach"), likes: get("likes"), comments: get("comments"),
    saves: get("saved"), shares: get("shares"), avgWatchMs: get("ig_reels_avg_watch_time"),
  };
}

/** Statistics for up to 50 YouTube videos in one call. A missing id = removed or private to others. */
export async function youtubeStatistics(ids: string[], token: string, o: YoutubeOptions): Promise<Map<string, Metrics>> {
  const clean = ids.filter((id) => /^[A-Za-z0-9_-]{6,20}$/.test(id)).slice(0, 50);
  const out = new Map<string, Metrics>();
  if (clean.length === 0) return out;
  const url = `https://www.googleapis.com/youtube/v3/videos?part=statistics&id=${clean.join(",")}`;
  let res: Response;
  try {
    res = await (o.fetchImpl ?? fetch)(url, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30_000) });
  } catch {
    throw new PublishError("YouTube did not answer", true);
  }
  const j = (await res.json().catch(() => ({}))) as {
    items?: { id?: string; statistics?: Record<string, string> }[];
    error?: { errors?: { reason?: string }[] };
  };
  if (!res.ok) {
    const reason = j.error?.errors?.[0]?.reason ?? "";
    if (res.status === 401) throw new PublishError("YouTube refused the sign-in: make a new refresh token", false, true);
    if (res.status === 403 && /insufficientPermissions|forbidden/i.test(reason)) {
      throw new PublishError("The YouTube sign-in can't read statistics: make a new refresh token with the youtube.readonly scope too", false, true);
    }
    throw new PublishError(`YouTube statistics failed (HTTP ${res.status}${reason ? `, ${reason}` : ""})`, res.status >= 500 || res.status === 429);
  }
  for (const item of j.items ?? []) {
    if (!item.id) continue;
    const s = item.statistics ?? {};
    out.set(item.id, {
      views: count(s.viewCount), reach: null, likes: count(s.likeCount), comments: count(s.commentCount),
      saves: null, shares: null, avgWatchMs: null,
    });
  }
  return out;
}

export type InsightsDeps = {
  repo: InsightsRepo;
  instagram: InstagramOptions | null;
  youtube: YoutubeOptions | null;
  log: (msg: string) => void;
};
export type InsightsStats = { measured: number; failed: number; skipped: number };

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 200);

export async function runInsights(d: InsightsDeps): Promise<InsightsStats> {
  const stats: InsightsStats = { measured: 0, failed: 0, skipped: 0 };
  const due = await d.repo.due(100);
  if (due.length === 0) {
    d.log("insights: nothing to measure");
    return stats;
  }

  // Instagram: one call per Reel.
  let igStop = false;
  for (const m of due.filter((x) => x.platform === "instagram")) {
    if (!d.instagram || igStop) {
      stats.skipped++;
      continue;
    }
    try {
      await d.repo.save(m.video_id, "instagram", await instagramReelMetrics(m.external_id, d.instagram));
      stats.measured++;
    } catch (e) {
      if (e instanceof PublishError && e.channelProblem) {
        igStop = true;
        d.log(`insights: Instagram stopped (${e.message})`);
      }
      await d.repo.failed(m.video_id, "instagram", errText(e));
      stats.failed++;
    }
  }

  // YouTube: one call for up to 50 videos.
  const yt = due.filter((x) => x.platform === "youtube");
  if (yt.length && !d.youtube) stats.skipped += yt.length;
  if (yt.length && d.youtube) {
    const done = new Set<string>();
    try {
      const token = await googleAccessToken(d.youtube);
      for (let i = 0; i < yt.length; i += 50) {
        const batch = yt.slice(i, i + 50);
        const found = await youtubeStatistics(batch.map((b) => b.external_id), token, d.youtube);
        for (const b of batch) {
          const m = found.get(b.external_id);
          if (m) {
            await d.repo.save(b.video_id, "youtube", m);
            stats.measured++;
          } else {
            await d.repo.failed(b.video_id, "youtube", "not found on YouTube (removed, or no longer visible)");
            stats.failed++;
          }
          done.add(b.video_id);
        }
      }
    } catch (e) {
      d.log(`insights: YouTube stopped (${errText(e)})`);
      for (const b of yt.filter((x) => !done.has(x.video_id))) {
        await d.repo.failed(b.video_id, "youtube", errText(e));
        stats.failed++;
      }
    }
  }
  d.log(`insights: ${stats.measured} measured, ${stats.failed} failed, ${stats.skipped} skipped`);
  return stats;
}
