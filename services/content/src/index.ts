import pg from "pg";
import { loadConfig } from "./config.js";
import { pgRepo } from "./db.js";
import { httpFetcher, runIngest, runSummaries } from "./jobs.js";
import { pgBrandRepo } from "./brand/db.js";
import { supabaseImageHost } from "./brand/image.js";
import { runBrandDraft, runBrandPublish } from "./brand/jobs.js";

// Usage: node dist/index.js [ingest|summarise|all|brand-draft|brand-publish]   (default: all)
const JOBS = ["ingest", "summarise", "all", "brand-draft", "brand-publish"] as const;
const job = process.argv[2] ?? "all";
if (!(JOBS as readonly string[]).includes(job)) {
  console.error(`usage: content [${JOBS.join("|")}]`);
  process.exit(2);
}

const cfg = loadConfig();
const pool = new pg.Pool({ connectionString: cfg.DATABASE_URL, max: 2 });
const repo = pgRepo(pool);
const log = (m: string) => console.log(`[content] ${m}`);
const llm = cfg.CONTENT_LLM_BASE_URL
  ? { baseUrl: cfg.CONTENT_LLM_BASE_URL, model: cfg.CONTENT_LLM_MODEL, apiKey: cfg.CONTENT_LLM_API_KEY, timeoutMs: cfg.CONTENT_LLM_TIMEOUT_MS }
  : null;

try {
  if (job === "ingest" || job === "all") {
    await runIngest(repo, httpFetcher({ timeoutMs: cfg.CONTENT_FETCH_TIMEOUT_MS, maxItems: cfg.CONTENT_MAX_ITEMS_PER_SOURCE }), log);
  }
  if (job === "summarise" || job === "all") {
    await runSummaries(repo, llm, cfg.CONTENT_SUMMARY_BATCH, log);
  }
  if (job === "brand-draft") {
    await runBrandDraft({ repo: pgBrandRepo(pool), llm, days: cfg.BRAND_DRAFT_DAYS, log });
  }
  if (job === "brand-publish") {
    await runBrandPublish({
      repo: pgBrandRepo(pool),
      linkedin: cfg.LINKEDIN_ACCESS_TOKEN && cfg.LINKEDIN_AUTHOR_URN
        ? { token: cfg.LINKEDIN_ACCESS_TOKEN, author: cfg.LINKEDIN_AUTHOR_URN, version: cfg.LINKEDIN_API_VERSION }
        : null,
      instagram: cfg.IG_ACCESS_TOKEN && cfg.IG_USER_ID
        ? { token: cfg.IG_ACCESS_TOKEN, userId: cfg.IG_USER_ID, version: cfg.IG_API_VERSION }
        : null,
      images: cfg.SUPABASE_URL && cfg.SUPABASE_SECRET_KEY ? supabaseImageHost(cfg.SUPABASE_URL, cfg.SUPABASE_SECRET_KEY) : null,
      log,
    });
  }
} catch (e) {
  // Message only, never the connection string, tokens or headers.
  console.error(`[content] ${job} failed: ${e instanceof Error ? e.message : String(e)}`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
