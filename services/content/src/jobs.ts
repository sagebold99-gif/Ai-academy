import { withArticles } from "./article.js";
import type { ContentRepo, Source } from "./db.js";
import { parseFeed, parseHn, type FeedEntry } from "./feeds.js";
import { canUseJobs, hubJobs, jobFinished, waitForJob, type HubJob, type HubJobsClient } from "./hub-jobs.js";
import { buildUserMessage, extractJson, meterCalls, summarise, summarySchema, SYSTEM_PROMPT, type LlmOptions } from "./llm.js";
import { canonicalUrl } from "./url.js";
import { safeFetch } from "@academy/shared/safe-fetch";

// Generic client name only: no personal or account details go to news sites.
export const USER_AGENT = "AI-Academy-NewsBot/0.1 (+https://github.com/sagebold99-gif/Ai-academy)";
const MAX_BYTES = 3_000_000;

export type Log = (msg: string) => void;
export type FetchSource = (source: Source) => Promise<FeedEntry[]>;

/**
 * Feed addresses are typed by an admin, so they go through safeFetch (packages/shared/src/safe-fetch.ts): https only,
 * no private or metadata addresses, every redirect re-checked, size and time capped.
 */
export function httpFetcher(opts: { timeoutMs: number; maxItems: number; fetchImpl?: typeof fetch; lookup?: (host: string) => Promise<string[]> }): FetchSource {
  return async (source) => {
    const res = await safeFetch(source.url, {
      headers: { "user-agent": USER_AGENT, accept: source.kind === "hn" ? "application/json" : "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.5" },
      timeoutMs: opts.timeoutMs,
      maxBytes: MAX_BYTES,
      fetchImpl: opts.fetchImpl,
      lookup: opts.lookup,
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

export type SummaryStats = { attempted: number; saved: number; failed: number; waiting?: number };

export type SummaryOptions = {
  /** Send the batch to the LLM hub as a background job (default when the model is reached through the hub dashboard). */
  jobs?: boolean;
  /** How long this run waits for its own job before leaving the rest to the next run. */
  waitMs?: number;
  client?: HubJobsClient;
  sleep?: (ms: number) => Promise<void>;
  /** Reads one article's text (article.ts). */
  readArticle?: (url: string) => Promise<string | null>;
};

export async function runSummaries(repo: ContentRepo, llm: LlmOptions | null, batch: number, log: Log, opts: SummaryOptions = {}): Promise<SummaryStats> {
  const stats: SummaryStats = { attempted: 0, saved: 0, failed: 0 };
  if (!llm) {
    log("summaries: skipped (CONTENT_LLM_BASE_URL not set)");
    return stats;
  }
  if (opts.jobs !== false && canUseJobs(llm)) {
    const done = await runSummaryJobs(repo, llm, batch, log, opts);
    if (done) return done;
  }
  // batch 0: today's model budget for news is used; earlier hub jobs are still collected above.
  for (const story of batch > 0 ? await repo.nextToSummarise(batch) : []) {
    stats.attempted++;
    try {
      const s = await summarise(await withArticles(story, opts.readArticle), llm);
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

/** The hub job name for news summaries: the content worker's own jobs are found by it on the next run. */
export const SUMMARY_JOB = "news-summaries";

/**
 * News summaries as LLM hub jobs (docs/llm-hub.md, "Background jobs"):
 * 1. finished jobs from earlier runs are read, checked with the same schema as a direct call, saved, and deleted;
 * 2. stories still waiting in an unfinished job are left alone, and the next stories go to the hub as one new job;
 * 3. this run waits up to waitMs for that job, and saves it if it finished; otherwise the next run does.
 * A job is deleted only after all its answers are saved, so a run that stops halfway saves them next time.
 * Returns null when the hub has no jobs API (an older dashboard), so the caller makes direct calls instead.
 */
async function runSummaryJobs(repo: ContentRepo, llm: LlmOptions, batch: number, log: Log, opts: SummaryOptions): Promise<SummaryStats | null> {
  const stats: SummaryStats = { attempted: 0, saved: 0, failed: 0, waiting: 0 };
  const client = opts.client ?? hubJobs(llm);
  const label = llm.model.replace(/^dynamic\//, "");

  const collect = async (id: string): Promise<void> => {
    const job = await client.get(id);
    for (const c of job.calls ?? []) {
      if (!c.ref) continue;
      if (c.status === "done" && c.content) {
        try {
          const parsed = summarySchema.safeParse(extractJson(c.content));
          if (!parsed.success) throw new Error(`model reply failed checks: ${parsed.error.issues.map((i) => i.path.join(".")).join(", ")}`);
          await repo.saveSummary(c.ref, parsed.data.summary, parsed.data.script, parsed.data.relevance, label);
          stats.saved++;
        } catch (e) {
          stats.failed++;
          await repo.recordSummaryError(c.ref, (e instanceof Error ? e.message : String(e)).slice(0, 300));
        }
      } else {
        stats.failed++;
        await repo.recordSummaryError(c.ref, `LLM hub job call ${c.status}: ${(c.error ?? "no answer").slice(0, 200)}`);
      }
    }
    await client.remove(id);
  };

  let earlier: HubJob[];
  try {
    earlier = (await client.list()).filter((j) => j.name === SUMMARY_JOB);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg.includes("HTTP 404")) {
      log("summaries: the LLM hub has no jobs yet; calling it directly");
      return null;
    }
    log(`summaries: couldn't read the LLM hub's jobs (${msg.slice(0, 120)}); stories wait for the next run`);
    return stats;
  }

  // Stories already on the hub: not sent again until their job is read.
  const onHub = new Set<string>();
  try {
    for (const j of earlier) {
      if (jobFinished(j)) {
        await collect(j.id);
      } else {
        for (const c of (await client.get(j.id)).calls ?? []) if (c.ref) onHub.add(c.ref);
      }
    }

    const stories = batch > 0
      ? (await repo.nextToSummarise(Math.min(50, batch + onHub.size))).filter((s) => !onHub.has(s.id)).slice(0, batch)
      : [];
    if (stories.length) {
      const job = await client.submit(
        SUMMARY_JOB,
        (await Promise.all(stories.map((s) => withArticles(s, opts.readArticle)))).map((s) => ({ ref: s.id, system: SYSTEM_PROMPT, user: buildUserMessage(s) })),
        0.3,
      );
      // Each story is one call the hub makes for us: count them against the day's budget.
      await meterCalls(llm, stories.length);
      stats.attempted = stories.length;
      const now = await waitForJob(client, job.id, opts.waitMs ?? 180_000, opts.sleep ? { sleep: opts.sleep } : {});
      if (jobFinished(now)) await collect(job.id);
      else stats.waiting = (stats.waiting ?? 0) + now.waiting;
    }
  } catch (e) {
    log(`summaries: LLM hub job step failed (${(e instanceof Error ? e.message : String(e)).slice(0, 120)}); the rest waits for the next run`);
  }
  stats.waiting = (stats.waiting ?? 0) + onHub.size;
  if (stats.saved) await repo.refreshScores();
  log(`summaries: ${stats.saved} saved, ${stats.failed} failed, ${stats.waiting} waiting on the LLM hub (model ${label}, background job)`);
  return stats;
}
