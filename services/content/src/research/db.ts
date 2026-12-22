import type pg from "pg";
import { researchPlanSchema, type Paper, type ResearchPlan, type ResearchVideo } from "./plan.js";
import type { Topic } from "./topics.js";

export type ResearchConfig = { enabled: boolean; per_day: number; max_age_days: number; queued_today: number; topics: Topic[] };

/** Everything the research job does to the database, through content.research_* functions only. */
export interface ResearchRepo {
  config(): Promise<ResearchConfig>;
  seen(ids: string[]): Promise<Set<string>>;
  /** Stores a found paper; null when it was already stored. */
  addPaper(p: Paper & { score: number }): Promise<string | null>;
  queue(paperId: string, plan: ResearchPlan, caption: string, narration: string, model: string): Promise<string>;
  failed(paperId: string, error: string): Promise<void>;
}

export function pgResearchRepo(pool: pg.Pool): ResearchRepo {
  return {
    async config() {
      const r = (await pool.query<{ c: ResearchConfig }>("select content.research_config() as c")).rows[0];
      if (!r?.c) throw new Error("research settings missing");
      return r.c;
    },
    async seen(ids) {
      if (!ids.length) return new Set();
      const rows = (await pool.query<{ id: string }>("select x as id from content.research_seen($1) x", [ids])).rows;
      return new Set(rows.map((r) => r.id));
    },
    async addPaper(p) {
      const r = await pool.query<{ id: string | null }>(
        "select content.research_add_paper($1, $2, $3, $4, $5, $6, $7, $8) as id",
        [p.id, p.topic, p.title, p.abstract, p.authors.slice(0, 50), p.published, p.upvotes ?? 0, Math.round(p.score * 1000) / 1000],
      );
      return r.rows[0]?.id ?? null;
    },
    async queue(paperId, plan, caption, narration, model) {
      const r = await pool.query<{ id: string }>("select content.research_queue($1, $2, $3, $4, $5) as id", [paperId, JSON.stringify(plan), caption, narration, model]);
      return r.rows[0]!.id;
    },
    async failed(paperId, error) {
      await pool.query("select content.research_failed($1, $2)", [paperId, error]);
    },
  };
}

/** For the render job: the research paper and checked plan behind a story, or null for a news story. */
export async function researchForStory(pool: pg.Pool, storyId: string): Promise<(ResearchVideo & { topicLabel: string }) | null> {
  const r = (await pool.query<{ arxiv_id: string; title: string; published: string; authors: string[]; url: string; topic_id: string; topic_label: string; plan: unknown }>(
    "select arxiv_id, title, published::text as published, authors, url, topic_id, topic_label, plan from content.research_for_story($1)", [storyId],
  )).rows[0];
  if (!r) return null;
  return {
    paper: { id: r.arxiv_id, title: r.title, published: r.published, authors: r.authors, url: r.url, topic: r.topic_id },
    plan: researchPlanSchema.parse(r.plan),
    topicLabel: r.topic_label,
  };
}
