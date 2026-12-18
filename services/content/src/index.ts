import pg from "pg";
import { loadConfig } from "./config.js";
import { pgRepo } from "./db.js";
import { httpFetcher, runIngest, runSummaries } from "./jobs.js";

// Usage: node dist/index.js [ingest|summarise|all]   (default: all)
const job = process.argv[2] ?? "all";
if (!["ingest", "summarise", "all"].includes(job)) {
  console.error("usage: content [ingest|summarise|all]");
  process.exit(2);
}

const cfg = loadConfig();
const pool = new pg.Pool({ connectionString: cfg.DATABASE_URL, max: 2 });
const repo = pgRepo(pool);
const log = (m: string) => console.log(`[content] ${m}`);

try {
  if (job === "ingest" || job === "all") {
    await runIngest(repo, httpFetcher({ timeoutMs: cfg.CONTENT_FETCH_TIMEOUT_MS, maxItems: cfg.CONTENT_MAX_ITEMS_PER_SOURCE }), log);
  }
  if (job === "summarise" || job === "all") {
    const llm = cfg.CONTENT_LLM_BASE_URL
      ? { baseUrl: cfg.CONTENT_LLM_BASE_URL, model: cfg.CONTENT_LLM_MODEL, apiKey: cfg.CONTENT_LLM_API_KEY, timeoutMs: cfg.CONTENT_LLM_TIMEOUT_MS }
      : null;
    await runSummaries(repo, llm, cfg.CONTENT_SUMMARY_BATCH, log);
  }
} catch (e) {
  // Message only, never the connection string or headers.
  console.error(`[content] ${job} failed: ${e instanceof Error ? e.message : String(e)}`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
