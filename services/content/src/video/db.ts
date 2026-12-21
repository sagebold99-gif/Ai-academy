import type pg from "pg";

export type RenderJob = {
  id: string; story_id: string; title: string; summary: string | null; script: string | null; source_urls: string[];
  outlets: string[]; language: string; voice: string; speed: number; cta: string; hashtags: string[]; attempt: number;
};
export type SavedRender = {
  headline: string; points: string[]; narration: string; caption: string; hashtags: string[];
  duration_s: number; size_bytes: number; video_path: string; cover_path: string; voice: string; model: string;
};
export type DueVideo = {
  id: string; status: "approved" | "publishing"; caption: string | null; hashtags: string[]; headline: string | null;
  video_path: string | null; cover_path: string | null; external_container_id: string | null;
  publish_started_at: Date | null; attempts: number;
};
export type BrandLook = { academy_name: string; brand_color: string; website_url: string | null; banned_words: string[] };

/** Everything the video jobs do to the database, through content.video_* functions only. */
export interface VideoRepo {
  queuePicked(): Promise<number>;
  claimRender(limit: number): Promise<RenderJob[]>;
  saveRender(id: string, r: SavedRender): Promise<void>;
  renderFailed(id: string, error: string): Promise<string>;
  notifyReview(): Promise<number>;
  brand(): Promise<BrandLook>;
  due(limit: number): Promise<DueVideo[]>;
  markPublishing(id: string, containerId: string | null): Promise<boolean>;
  markPublished(id: string, externalId: string, permalink: string | null): Promise<void>;
  markFailed(id: string, error: string, retryable: boolean): Promise<string>;
  channelError(error: string): Promise<void>;
  filesToRemove(limit: number): Promise<{ id: string; video_path: string | null; cover_path: string | null }[]>;
  filesRemoved(id: string): Promise<void>;
  /** Stage C4: post new Reels as trial Reels (null = normal Reels). */
  reelsTrial?(): Promise<"MANUAL" | "SS_PERFORMANCE" | null>;
}

export function pgVideoRepo(pool: pg.Pool): VideoRepo {
  const one = async <T extends pg.QueryResultRow>(sql: string, args: unknown[] = []) => (await pool.query<T>(sql, args)).rows[0] ?? null;
  const all = async <T extends pg.QueryResultRow>(sql: string, args: unknown[] = []) => (await pool.query<T>(sql, args)).rows;
  return {
    async queuePicked() {
      return (await one<{ n: number }>("select content.video_queue_picked() as n"))!.n;
    },
    claimRender: (limit) => all<RenderJob>(
      `select id, story_id, title, summary, script, source_urls, outlets, language, voice, speed::float8 as speed, cta, hashtags,
              attempt::int as attempt from content.video_claim_render($1)`, [limit]),
    async saveRender(id, r) {
      await pool.query("select content.video_save_render($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)", [
        id, r.headline, r.points, r.narration, r.caption, r.hashtags, r.duration_s, r.size_bytes, r.video_path, r.cover_path, r.voice, r.model,
      ]);
    },
    async renderFailed(id, error) {
      return (await one<{ s: string }>("select content.video_render_failed($1, $2) as s", [id, error]))!.s;
    },
    async notifyReview() {
      return (await one<{ n: number }>("select content.video_notify_review() as n"))!.n;
    },
    async brand() {
      const b = await one<BrandLook>("select academy_name, brand_color, website_url, banned_words from content.brand_profile");
      return b ?? { academy_name: "AI Academy", brand_color: "#4F46E5", website_url: null, banned_words: [] };
    },
    due: (limit) => all<DueVideo>(
      `select id, status, caption, hashtags, headline, video_path, cover_path, external_container_id, publish_started_at,
              attempts::int as attempts from content.video_due($1)`, [limit]),
    async markPublishing(id, containerId) {
      return (await one<{ ok: boolean }>("select content.video_mark_publishing($1, $2) as ok", [id, containerId]))!.ok;
    },
    async markPublished(id, externalId, permalink) {
      await pool.query("select content.video_mark_published($1, $2, $3)", [id, externalId, permalink]);
    },
    async markFailed(id, error, retryable) {
      return (await one<{ s: string }>("select content.video_mark_failed($1, $2, $3) as s", [id, error, retryable]))!.s;
    },
    async channelError(error) {
      await pool.query("select content.video_channel_error($1)", [error]);
    },
    filesToRemove: (limit) => all("select id, video_path, cover_path from content.video_files_to_remove($1)", [limit]),
    async filesRemoved(id) {
      await pool.query("select content.video_files_removed($1)", [id]);
    },
    async reelsTrial() {
      const m = (await one<{ m: string | null }>("select content.reels_trial_mode() as m"))?.m ?? null;
      return m === "MANUAL" || m === "SS_PERFORMANCE" ? m : null;
    },
  };
}

// ---------------------------------------------------------------------------
// Stage C3: YouTube, through content.yt_* functions only.
// ---------------------------------------------------------------------------
export type DueYoutube = {
  id: string; status: string; yt_status: "pending" | "uploading" | null; upload_uri: string | null; attempts: number;
  started_at: Date | null; title: string | null; description: string | null; hashtags: string[]; headline: string | null;
  caption: string | null; video_path: string | null; size_bytes: number | null;
  privacy: "public" | "unlisted" | "private"; category: string; synthetic: boolean;
};

export interface YoutubeRepo {
  /** Where descriptions send viewers (settings, else the brand website). */
  link(): Promise<string | null>;
  saveText(id: string, title: string, description: string): Promise<void>;
  due(limit: number): Promise<DueYoutube[]>;
  /** Claims the upload and keeps a new session link (null = keep the one stored). */
  begin(id: string, uploadUri: string | null): Promise<boolean>;
  posted(id: string, youtubeId: string): Promise<void>;
  failed(id: string, error: string, retryable: boolean): Promise<string>;
  channelError(error: string): Promise<void>;
}

export function pgYoutubeRepo(pool: pg.Pool): YoutubeRepo {
  const one = async <T extends pg.QueryResultRow>(sql: string, args: unknown[] = []) => (await pool.query<T>(sql, args)).rows[0] ?? null;
  return {
    async link() {
      return (await one<{ l: string | null }>("select content.yt_link() as l"))?.l ?? null;
    },
    async saveText(id, title, description) {
      await pool.query("select content.yt_save_text($1, $2, $3)", [id, title, description]);
    },
    async due(limit) {
      return (await pool.query<DueYoutube>(
        `select id, status, yt_status, upload_uri, attempts::int as attempts, started_at, title, description, hashtags, headline,
                caption, video_path, size_bytes, privacy, category, synthetic from content.yt_due($1)`, [limit])).rows;
    },
    async begin(id, uploadUri) {
      return (await one<{ ok: boolean }>("select content.yt_begin($1, $2) as ok", [id, uploadUri]))!.ok;
    },
    async posted(id, youtubeId) {
      await pool.query("select content.yt_posted($1, $2)", [id, youtubeId]);
    },
    async failed(id, error, retryable) {
      return (await one<{ s: string }>("select content.yt_failed($1, $2, $3) as s", [id, error, retryable]))!.s;
    },
    async channelError(error) {
      await pool.query("select content.yt_channel_error($1)", [error]);
    },
  };
}
