import type { ContentRepo, Source } from "./db.js";
import { parseFeed, parseHn, type FeedEntry } from "./feeds.js";
import { summarise, type LlmOptions } from "./llm.js";
import { canonicalUrl } from "./url.js";

// Generic client name only: no personal or account details go to news sites.
export const USER_AGENT = "AI-Academy-NewsBot/0.1 (+https://github.com/sagebold99-gif/Ai-academy)";
const MAX_BYTES = 3_000_000;

export type Log = (msg: string) => void;
export type FetchSource = (source: Source) => Promise<FeedEntry[]>;

export function httpFetcher(opts: { timeoutMs: number; maxItems: number; fetchImpl?: typeof fetch }): FetchSource {
  const doFetch = opts.fetchImpl ?? fetch;
  return async (source) => {
    const res = await doFetch(source.url, {
      headers: { "user-agent": USER_AGENT, accept: source.kind === "hn" ? "application/json" : "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.5" },
      redirect: "follow",
      signal: AbortSignal.timeout(opts.timeoutMs),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    if (text.length > MAX_BYTES) throw new Error("feed too large");
    return source.kind === "hn" ? parseHn(JSON.parse(text), opts.maxItems) : parseFeed(text, opts.maxItems);
  };
}

export type IngestStats = { sources: number; failed: number; new: number; clustered: number; duplicate: number; skipped: number };

/** Reads every enabled source; one bad feed never stops the others. Logs counts only. */
export async function runIngest(repo: ContentRepo, fetchSource: FetchSource, log: Log): Promise<IngestStats> {
  const stats: IngestStats = { sources: 0, failed: 0, new: 0, clustered: 0, duplicate: 0, skipped: 0 };
  for (const source of await repo.enabledSources()) {
    stats.sources++;
    let entries: FeedEntry[];
    try {
      entries = await fetchSource(source);
    } catch (e) {
      stats.failed++;
      const msg = e instanceof Error ? e.message : String(e);
      await repo.markSource(source.id, msg.slice(0, 300));
      log(`source ${source.id} failed: ${msg.slice(0, 120)}`);
      continue;
    }
    for (const entry of entries) {
      const canonical = canonicalUrl(entry.url);
      if (!canonical) {
        stats.skipped++;
        continue;
      }
      stats[await repo.ingestItem(source.id, entry.url, canonical, entry.title, entry.excerpt, entry.publishedAt)]++;
    }
    await repo.markSource(source.id, null);
  }
  const scored = await repo.refreshScores();
  log(`ingest: ${stats.sources} sources (${stats.failed} failed), ${stats.new} new stories, ${stats.clustered} grouped, ${stats.duplicate} seen before, ${scored} scores updated`);
  return stats;
}

export type SummaryStats = { attempted: number; saved: number; failed: number };

export async function runSummaries(repo: ContentRepo, llm: LlmOptions | null, batch: number, log: Log): Promise<SummaryStats> {
  const stats: SummaryStats = { attempted: 0, saved: 0, failed: 0 };
  if (!llm) {
    log("summaries: skipped (CONTENT_LLM_BASE_URL not set)");
    return stats;
  }
  for (const story of await repo.nextToSummarise(batch)) {
    stats.attempted++;
    try {
      const s = await summarise(story, llm);
      await repo.saveSummary(story.id, s.summary, s.script, s.relevance, llm.model);
      stats.saved++;
    } catch (e) {
      stats.failed++;
      await repo.recordSummaryError(story.id, (e instanceof Error ? e.message : String(e)).slice(0, 300));
    }
  }
  if (stats.saved) await repo.refreshScores();
  log(`summaries: ${stats.saved} saved, ${stats.failed} failed (model ${llm.model})`);
  return stats;
}
