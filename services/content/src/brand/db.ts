import type pg from "pg";
import type { BrandPlatform, BrandPostKind } from "@academy/shared/brand";
import type { BrandProfile, Draft } from "./writer.js";

export type Channel = { platform: BrandPlatform; enabled: boolean; with_image: boolean; token_expires_on: string | null; last_error: string | null };
export type Fact = { id: number; kind: string; title: string; body: string; link_url: string | null };
export type Story = { id: string; title: string; summary: string; outlets: string[] };
export type Redraft = {
  id: string; platform: BrandPlatform; kind: BrandPostKind; slot_at: Date; body: string; admin_note: string | null;
  fact_id: number | null; story_id: string | null;
};
export type DuePost = {
  id: string; platform: BrandPlatform; kind: BrandPostKind; status: "approved" | "publishing"; body: string; hashtags: string[];
  image_headline: string | null; image_subline: string | null; fact_kind: string | null; with_image: boolean;
  external_container_id: string | null; publish_started_at: Date | null; attempts: number;
};

/** Everything the branding agents do to the database, through content.brand_* functions only. */
export interface BrandRepo {
  profile(): Promise<BrandProfile & { auto_approve: boolean }>;
  channels(): Promise<Channel[]>;
  openSlots(days: number): Promise<{ platform: BrandPlatform; slot_at: Date }[]>;
  nextKind(platform: BrandPlatform): Promise<BrandPostKind>;
  pickFact(platform: BrandPlatform, on: Date): Promise<Fact | null>;
  pickStory(platform: BrandPlatform): Promise<Story | null>;
  factById(id: number): Promise<Fact | null>;
  storyById(id: string): Promise<Story | null>;
  recentOpenings(platform: BrandPlatform): Promise<string[]>;
  saveDraft(platform: BrandPlatform, slotAt: Date, kind: BrandPostKind, factId: number | null, storyId: string | null, d: Draft, model: string): Promise<string | null>;
  redrafts(limit: number): Promise<Redraft[]>;
  saveRedraft(id: string, d: Draft, model: string): Promise<void>;
  recordRedraftError(id: string, error: string): Promise<void>;
  due(limit: number): Promise<DuePost[]>;
  markPublishing(id: string, containerId: string | null): Promise<boolean>;
  markPublished(id: string, externalId: string, permalink: string | null): Promise<void>;
  markFailed(id: string, error: string, retryable: boolean): Promise<string>;
  channelError(platform: BrandPlatform, error: string): Promise<void>;
  notifyReview(): Promise<number>;
  /** Agent team S2: what an approved weekly plan says about this slot, or null. */
  plannedSlot?(platform: BrandPlatform, slotAt: Date): Promise<PlannedSlot | null>;
}
export type PlannedSlot = { kind: BrandPostKind; fact_id: number | null; brief: string | null; dropped: boolean };

export function pgBrandRepo(pool: pg.Pool): BrandRepo {
  const one = async <T extends pg.QueryResultRow>(sql: string, args: unknown[] = []) => (await pool.query<T>(sql, args)).rows[0] ?? null;
  const all = async <T extends pg.QueryResultRow>(sql: string, args: unknown[] = []) => (await pool.query<T>(sql, args)).rows;
  return {
    async profile() {
      const p = await one<BrandProfile & { auto_approve: boolean }>(
        `select academy_name, tagline, audience, voice, key_messages, website_url, linkedin_hashtags, instagram_hashtags,
                banned_words, brand_color, auto_approve from content.brand_profile`);
      if (!p) throw new Error("brand profile missing");
      return p;
    },
    channels: () => all<Channel>("select platform, enabled, with_image, token_expires_on::text, last_error from content.brand_channels order by platform"),
    openSlots: (days) => all("select platform, slot_at from content.brand_open_slots($1)", [days]),
    async nextKind(platform) {
      return (await one<{ k: BrandPostKind }>("select content.brand_next_kind($1) as k", [platform]))!.k;
    },
    pickFact: (platform, on) =>
      one<Fact>("select id::int as id, kind, title, body, link_url from content.brand_pick_fact($1, ($2::timestamptz at time zone 'Asia/Kolkata')::date)", [platform, on]),
    pickStory: (platform) => one<Story>("select id, title, summary, outlets from content.brand_pick_story($1)", [platform]),
    factById: (id) => one<Fact>("select id::int as id, kind, title, body, link_url from content.brand_facts where id = $1", [id]),
    async storyById(id) {
      return one<Story>(
        `select s.id, s.title, s.summary,
                coalesce((select array_agg(distinct coalesce(src.name, 'manual')) from content.news_items n
                           left join content.sources src on src.id = n.source_id where n.story_id = s.id), '{}') as outlets
           from content.stories s where s.id = $1 and s.summary is not null`, [id]);
    },
    async recentOpenings(platform) {
      const rows = await all<{ line: string }>(
        `select split_part(body, E'\\n', 1) as line from content.brand_posts
          where platform = $1 and status <> 'rejected' order by created_at desc limit 8`, [platform]);
      return rows.map((r) => r.line);
    },
    async saveDraft(platform, slotAt, kind, factId, storyId, d, model) {
      const r = await one<{ id: string | null }>(
        "select content.brand_save_draft($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) as id",
        [platform, slotAt, kind, factId, storyId, d.body, d.hashtags, d.image_headline, d.image_subline, model]);
      return r?.id ?? null;
    },
    redrafts: (limit) => all<Redraft>("select id, platform, kind, slot_at, body, admin_note, fact_id::int as fact_id, story_id from content.brand_redrafts($1)", [limit]),
    async saveRedraft(id, d, model) {
      await pool.query("select content.brand_save_redraft($1, $2, $3, $4, $5, $6)", [id, d.body, d.hashtags, d.image_headline, d.image_subline, model]);
    },
    async recordRedraftError(id, error) {
      await pool.query("select content.brand_record_redraft_error($1, $2)", [id, error]);
    },
    due: (limit) => all<DuePost>(
      `select id, platform, kind, status, body, hashtags, image_headline, image_subline, fact_kind, with_image,
              external_container_id, publish_started_at, attempts::int as attempts from content.brand_due($1)`, [limit]),
    async markPublishing(id, containerId) {
      return (await one<{ ok: boolean }>("select content.brand_mark_publishing($1, $2) as ok", [id, containerId]))!.ok;
    },
    async markPublished(id, externalId, permalink) {
      await pool.query("select content.brand_mark_published($1, $2, $3)", [id, externalId, permalink]);
    },
    async markFailed(id, error, retryable) {
      return (await one<{ s: string }>("select content.brand_mark_failed($1, $2, $3) as s", [id, error, retryable]))!.s;
    },
    async channelError(platform, error) {
      await pool.query("select content.brand_channel_error($1, $2)", [platform, error]);
    },
    async notifyReview() {
      return (await one<{ n: number }>("select content.brand_notify_review() as n"))!.n;
    },
    async plannedSlot(platform, slotAt) {
      // Before the S2 migration there is no plan to follow.
      const has = await one<{ ok: boolean }>("select to_regprocedure('ops.plan_slot(text,timestamptz)') is not null as ok");
      if (!has?.ok) return null;
      return one<PlannedSlot>(
        "select kind, fact_id::int as fact_id, brief, dropped from ops.plan_slot($1, $2)", [platform, slotAt]);
    },
  };
}
