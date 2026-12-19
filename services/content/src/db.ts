import pg from "pg";
import type { StoryInput } from "./llm.js";

export type Source = { id: number; name: string; url: string; kind: "rss" | "hn"; weight: number };
export type PendingStory = StoryInput & { id: string };
export type IngestResult = "new" | "clustered" | "duplicate";

/** Everything the worker does to the database, through the content.* functions only (see the C1 migration). */
export interface ContentRepo {
  enabledSources(): Promise<Source[]>;
  ingestItem(sourceId: number, url: string, canonicalUrl: string, title: string, excerpt: string | null, publishedAt: Date | null): Promise<IngestResult>;
  markSource(sourceId: number, error: string | null): Promise<void>;
  refreshScores(): Promise<number>;
  nextToSummarise(limit: number): Promise<PendingStory[]>;
  saveSummary(storyId: string, summary: string, script: string, relevance: number, model: string): Promise<void>;
  recordSummaryError(storyId: string, error: string): Promise<void>;
}

export function pgRepo(pool: pg.Pool): ContentRepo {
  return {
    async enabledSources() {
      const r = await pool.query<Source>(
        "select id::int as id, name, url, kind, weight::int as weight from content.sources where enabled order by weight desc, id",
      );
      return r.rows;
    },
    async ingestItem(sourceId, url, canonicalUrl, title, excerpt, publishedAt) {
      const r = await pool.query<{ r: IngestResult }>("select content.ingest_item($1, $2, $3, $4, $5, $6) as r", [
        sourceId, url, canonicalUrl, title, excerpt, publishedAt,
      ]);
      return r.rows[0]!.r;
    },
    async markSource(sourceId, error) {
      await pool.query("select content.mark_source($1, $2)", [sourceId, error]);
    },
    async refreshScores() {
      const r = await pool.query<{ n: number }>("select content.refresh_scores() as n");
      return r.rows[0]!.n;
    },
    async nextToSummarise(limit) {
      const r = await pool.query<PendingStory>("select id, title, items from content.next_to_summarise($1)", [limit]);
      return r.rows;
    },
    async saveSummary(storyId, summary, script, relevance, model) {
      await pool.query("select content.save_summary($1, $2, $3, $4::smallint, $5)", [storyId, summary, script, relevance, model]);
    },
    async recordSummaryError(storyId, error) {
      await pool.query("select content.record_summary_error($1, $2)", [storyId, error]);
    },
  };
}
