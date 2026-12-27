import pg from "pg";
import { fileURLToPath } from "node:url";
import { llmConfig, loadConfig, toolConfig } from "./config.js";
import { pgResearchRepo, researchForStory } from "./research/db.js";
import { runResearchFind, runResearchRender, runResearchSample } from "./research/jobs.js";
import { parseTopics } from "./research/topics.js";
import { pgRepo } from "./db.js";
import { httpFetcher, runIngest, runSummaries } from "./jobs.js";
import { googleIdTokens, isHubModel, llmForJob, onCloudflare, onHubDashboard, pickRoute } from "./llm.js";
import { budgetMeter, DEFAULT_LIVE_RESERVE, fitBudget, pgBudgetRepo } from "./budget.js";
import { capacityGate, capacityLine, capacitySnapshot, fetchCapacity, openGate, type CapacityGate } from "./hub-capacity.js";
import { agentForJob } from "@academy/shared/agents";
import { ASSESSMENT_ROUTE } from "./agents/academics/assessment-designer.js";
import { CURRICULUM_ROUTE } from "./agents/academics/curriculum-reviewer.js";
import { pgBrandRepo } from "./brand/db.js";
import { supabaseImageHost } from "./brand/image.js";
import { runBrandDraft, runBrandPublish } from "./brand/jobs.js";
import { pgVideoRepo, pgYoutubeRepo } from "./video/db.js";
import { pgInsightsRepo, runInsights } from "./video/insights.js";
import { pgSearchRepo, runSearchConsole } from "./search/console.js";
import { runVideoCleanup, runVideoPublish, runVideoRender, runVideoSample, runYoutubePublish } from "./video/jobs.js";
import type { Toolchain } from "./video/render.js";
import { supabaseVideoStore } from "./video/storage.js";
import { asAgent, pgOpsRepo, runDigest, runPlanWeek } from "./ops.js";
import { appendFileSync } from "node:fs";
import { pgLearnRepo } from "./learn/db.js";
import { runCourseDrafts, runLearnPending, runNudges, runTutor } from "./learn/jobs.js";
import { pgTaskRepo } from "./agents/runtime.js";
import { runHelpDesk } from "./learner-work.js";
import { runR4Agents } from "./agents/r4.js";

// Usage: node dist/index.js [ingest|summarise|all|brand-draft|brand-publish|video-render|video-publish|youtube-publish|video-insights|video-cleanup|video-sample|ops-digest|plan-week|course-draft|tutor-answer|learner-nudges|learn-pending|agents|agents-pending|audit]
// (default: all). video-sample needs no database: it renders a built-in story to ./video-sample.
// research-find (daily, needs the database) finds papers for the enabled topics and queues research videos for video-render.
// research-render renders the saved plans in research-samples/ to ./research-sample; research-sample finds this week's
// papers for RESEARCH_TOPICS, plans each through the AI model and renders it there too. Neither needs a database or posts.
const JOBS = ["ingest", "summarise", "all", "brand-draft", "brand-publish", "video-render", "video-publish", "youtube-publish", "video-insights", "video-cleanup", "video-sample", "ops-digest", "plan-week", "course-draft", "tutor-answer", "learner-nudges", "learn-pending", "agents", "agents-pending", "audit", "research-sample", "research-render", "research-find", "search-console"] as const;
const job = process.argv[2] ?? "all";
if (!(JOBS as readonly string[]).includes(job)) {
  console.error(`usage: content [${JOBS.join("|")}]`);
  process.exit(2);
}
const log = (m: string) => console.log(`[content] ${m}`);

function tools(c: { VIDEO_MODEL_DIR: string; VIDEO_PYTHON: string; VIDEO_WHISPER_MODEL: string; FFMPEG_PATH: string; FFPROBE_PATH: string }): Toolchain {
  return {
    python: c.VIDEO_PYTHON,
    narrateScript: fileURLToPath(new URL("../py/narrate.py", import.meta.url)),
    modelDir: c.VIDEO_MODEL_DIR,
    whisperModel: c.VIDEO_WHISPER_MODEL,
    ffmpeg: c.FFMPEG_PATH,
    ffprobe: c.FFPROBE_PATH,
  };
}

if (job === "video-sample") {
  try {
    await runVideoSample({ tools: tools(toolConfig.parse(process.env)), outDir: "video-sample", voice: process.env.VIDEO_VOICE || "af_heart", log });
  } catch (e) {
    console.error(`[content] video-sample failed: ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
  }
  process.exit();
}

if (job === "research-render" || job === "research-sample") {
  const t = tools(toolConfig.parse(process.env));
  const voice = process.env.VIDEO_VOICE || "af_heart";
  try {
    if (job === "research-render") {
      const only = (process.env.RESEARCH_ONLY ?? "").split(",").map((s) => s.trim()).filter(Boolean);
      await runResearchRender({ tools: t, dir: fileURLToPath(new URL("../research-samples", import.meta.url)), outDir: "research-sample", voice, only, log });
    } else {
      const c = llmConfig.parse(process.env);
      const llm = c.CONTENT_LLM_BASE_URL
        ? llmForJob({ baseUrl: c.CONTENT_LLM_BASE_URL, model: c.CONTENT_LLM_MODEL, apiKey: c.CONTENT_LLM_API_KEY, timeoutMs: c.CONTENT_LLM_TIMEOUT_MS, gateway: c.CONTENT_LLM_GATEWAY }, "research-plan")
        : null;
      const perTopic = Math.max(1, Math.min(3, Number(process.env.RESEARCH_PER_TOPIC || 1)));
      await runResearchSample({ tools: t, topics: parseTopics(process.env.RESEARCH_TOPICS), llm, outDir: "research-sample", voice, perTopic, log });
    }
  } catch (e) {
    console.error(`[content] ${job} failed: ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
  }
  process.exit();
}

const cfg = loadConfig();
const pool = new pg.Pool({ connectionString: cfg.DATABASE_URL, max: 2 });
const repo = pgRepo(pool);
// Stage S1 (agent team): each job runs as its agent, which the owner can switch off on Admin > Agent team.
const ops = pgOpsRepo(pool);
const as = <T>(name: string, fn: () => Promise<T>) => asAgent(ops, name, fn, log);
// The day's model budget (docs/automation/llm-budget.md): calls to the LLM hub count against their team's share.
const budget = pgBudgetRepo(pool);
const llmBase = cfg.CONTENT_LLM_BASE_URL
  ? {
      baseUrl: cfg.CONTENT_LLM_BASE_URL,
      model: cfg.CONTENT_LLM_MODEL,
      apiKey: cfg.CONTENT_LLM_API_KEY,
      timeoutMs: cfg.CONTENT_LLM_TIMEOUT_MS,
      // Private LLM hub: a Google ID token for the hub's address (its origin, without /v1) on every call.
      idToken: cfg.CONTENT_LLM_HUB_SA && cfg.CONTENT_LLM_GOOGLE_ACCESS_TOKEN
        ? googleIdTokens({
            serviceAccount: cfg.CONTENT_LLM_HUB_SA,
            accessToken: cfg.CONTENT_LLM_GOOGLE_ACCESS_TOKEN,
            audience: new URL(cfg.CONTENT_LLM_BASE_URL).origin,
          })
        : undefined,
      gateway: cfg.CONTENT_LLM_GATEWAY,
      privateGateway: cfg.CONTENT_LLM_PRIVATE_GATEWAY,
    }
  : null;
// Each agent's model route from the database (docs/automation/agents-24x7.md A1), read once at the start of the run.
// Before migration 20261226700000, or if it can't be read, the routes written in code are used.
const agentRoutes = llmBase
  ? await pgTaskRepo(pool).routes?.().catch((e: unknown) => {
      log(`model routes: couldn't read them from the database (${e instanceof Error ? e.message.slice(0, 120) : "error"}); using the code's`);
      return undefined;
    })
  : undefined;
// The hub's capacity check for this run (docs/automation/agents-24x7.md, "Capacity check"), made the first time a job
// asks for it. Calls this run hands the hub after it are taken off the room it found.
let gateNow: CapacityGate | null = null;
const countHere = (n: number) => gateNow?.spent(n);
const meter = budgetMeter(budget);
// Only calls to the hub are counted: a local model (Ollama) has no daily limit.
const llm = llmBase && (onHubDashboard(llmBase) || onCloudflare(llmBase) || isHubModel(llmBase.model))
  ? { ...llmBase, meter: async (tag: string, n: number) => { countHere(n); await meter(tag, n); }, agentRoutes, routeLog: log }
  : llmBase && { ...llmBase, agentRoutes, routeLog: log };
let gateP: Promise<CapacityGate> | null = null;
/**
 * Bulk work's room on the hub and whether a route is failing, from GET /v1/capacity (null answer: an open gate, as
 * before). The snapshot goes to ops.hub_capacity for the morning report and Admin > Agent team.
 */
const gate = (): Promise<CapacityGate> =>
  (gateP ??= (async () => {
    const cap = await fetchCapacity(llm);
    if (!cap) return (gateNow = openGate());
    const reserve = await budget.liveReserve().catch(() => DEFAULT_LIVE_RESERVE);
    gateNow = capacityGate(cap, reserve);
    log(capacityLine(cap, gateNow.room()));
    await budget.saveCapacity(capacitySnapshot(cap, reserve))
      .catch((e: unknown) => log(`hub capacity: couldn't keep the snapshot (${e instanceof Error ? e.message.slice(0, 120) : "error"})`));
    return gateNow;
  })());
/** The route a job's calls use this run (for holding work on a failing route). */
const R4_CODE_ROUTES: Record<string, string> = { "assessment-draft": ASSESSMENT_ROUTE, "curriculum-review": CURRICULUM_ROUTE };
function routeOf(job: string): string | null {
  const code = R4_CODE_ROUTES[job];
  if (!code) return llmForJob(llm, job)?.model.replace(/^dynamic\//, "") ?? null;
  const agent = agentForJob(job)?.agent;
  return pickRoute(code, agent ? agentRoutes?.get(agent) : null, agent ?? job);
}
/** Calls a job may make now: its team's share left today, and for bulk work the hub's room too (live: unchanged). */
async function allowance(job: string): Promise<number> {
  return (await gate()).allow(job, await budget.left(job));
}
/** Why a non-urgent job waits this run, logged as "<job>: held, <why>; next run tries again". */
async function held(job: string): Promise<boolean> {
  const why = (await gate()).hold(job, routeOf(job));
  if (why) log(`${job}: held, ${why}; next run tries again`);
  return Boolean(why);
}
/** Lesson drafts the filler may queue per run (the course assistant writes up to 10 per hourly run). */
const FILL_PER_RUN = 20;
/** Queues lesson drafts for published lessons with no notes or quiz, within today's learning budget. */
async function fillLessonDrafts(): Promise<number> {
  // The learn-pending step runs before the workflow sets the model's address, so LLM_MODE says whether one will run.
  const modelOn = Boolean(llm) || ["api", "ollama"].includes(process.env.LLM_MODE ?? "");
  if (!modelOn || !(await budget.available())) return 0;
  const n = await budget.fillDrafts(fitBudget(FILL_PER_RUN, await allowance("course-draft")));
  if (n) log(`course-draft: queued ${n} lesson draft(s) for review`);
  return n;
}

try {
  if (job === "ingest" || job === "all") {
    await as("ingest", () => runIngest(repo, httpFetcher({ timeoutMs: cfg.CONTENT_FETCH_TIMEOUT_MS, maxItems: cfg.CONTENT_MAX_ITEMS_PER_SOURCE }), log));
  }
  if (job === "summarise" || job === "all") {
    const left = await budget.left("summarise");
    const batch = fitBudget(cfg.CONTENT_SUMMARY_BATCH, (await gate()).allow("summarise", left));
    if (batch === 0) {
      log(left > 0
        ? "summarise: the hub has no room left today for background work; new stories wait"
        : "summarise: today's model budget is used; new stories wait for tomorrow");
    }
    await as("summarise", () =>
      runSummaries(repo, llmForJob(llm, "summarise"), batch, log, { jobs: cfg.CONTENT_LLM_JOBS === "on", waitMs: cfg.CONTENT_JOB_WAIT_MS }));
  }
  if (job === "brand-draft") {
    await as(job, async () => {
      const lj = llmForJob(llm, job);
      // Held: no drafting this run (maxCalls 0), but the token warnings still run.
      const max = lj ? ((await held(job)) ? 0 : await allowance(job)) : undefined;
      return runBrandDraft({ repo: pgBrandRepo(pool), llm: lj, days: cfg.BRAND_DRAFT_DAYS, log, ...(max !== undefined ? { maxCalls: max } : {}) });
    });
  }
  if (job === "brand-publish") {
    await as(job, () => runBrandPublish({
      repo: pgBrandRepo(pool),
      linkedin: cfg.LINKEDIN_ACCESS_TOKEN && cfg.LINKEDIN_AUTHOR_URN
        ? { token: cfg.LINKEDIN_ACCESS_TOKEN, author: cfg.LINKEDIN_AUTHOR_URN, version: cfg.LINKEDIN_API_VERSION }
        : null,
      instagram: cfg.IG_ACCESS_TOKEN && cfg.IG_USER_ID
        ? { token: cfg.IG_ACCESS_TOKEN, userId: cfg.IG_USER_ID, version: cfg.IG_API_VERSION }
        : null,
      images: cfg.SUPABASE_URL && cfg.SUPABASE_SECRET_KEY ? supabaseImageHost(cfg.SUPABASE_URL, cfg.SUPABASE_SECRET_KEY) : null,
      log,
    }));
  }
  const store = cfg.SUPABASE_URL && cfg.SUPABASE_SECRET_KEY ? supabaseVideoStore(cfg.SUPABASE_URL, cfg.SUPABASE_SECRET_KEY) : null;
  if (job === "video-render") {
    await as(job, () => runVideoRender({
      repo: pgVideoRepo(pool), store, llm: llmForJob(llm, job), tools: tools(cfg), limit: cfg.CONTENT_VIDEO_PER_RUN, log, youtube: pgYoutubeRepo(pool),
      research: (storyId) => researchForStory(pool, storyId),
    }));
  }
  if (job === "research-find") {
    await as(job, async () => {
      const lj = llmForJob(llm, "research-plan");
      if (lj && (await held("research-plan"))) return { found: 0, queued: 0, failed: 0 };
      return runResearchFind({ repo: pgResearchRepo(pool), llm: lj, log, ...(lj ? { maxCalls: await allowance("research-plan") } : {}) });
    });
  }
  if (job === "video-publish") {
    await as(job, () => runVideoPublish({
      repo: pgVideoRepo(pool),
      instagram: cfg.IG_ACCESS_TOKEN && cfg.IG_USER_ID
        ? { token: cfg.IG_ACCESS_TOKEN, userId: cfg.IG_USER_ID, version: cfg.IG_API_VERSION }
        : null,
      store,
      log,
    }));
  }
  if (job === "youtube-publish") {
    await as(job, () => runYoutubePublish({
      repo: pgYoutubeRepo(pool),
      videos: pgVideoRepo(pool),
      youtube: cfg.YT_CLIENT_ID && cfg.YT_CLIENT_SECRET && cfg.YT_REFRESH_TOKEN
        ? { clientId: cfg.YT_CLIENT_ID, clientSecret: cfg.YT_CLIENT_SECRET, refreshToken: cfg.YT_REFRESH_TOKEN }
        : null,
      store,
      log,
    }));
  }
  if (job === "ops-digest") {
    await as(job, () => runDigest(ops, log));
  }
  if (job === "plan-week") {
    await as(job, () => runPlanWeek(ops, log));
  }
  // Stage S4 (learning team).
  if (job === "course-draft") {
    await as(job, async () => {
      // Held (route failing, free providers nearly used): no new drafts this run, but finished hub jobs are still read.
      const hold = await held(job);
      if (!hold) await fillLessonDrafts();
      const limit = hold ? 0 : fitBudget(10, await allowance(job));
      if (limit === 0 && !hold) log("course-draft: no model calls left for learning today; drafts wait");
      return runCourseDrafts({
        repo: pgLearnRepo(pool), llm: llmForJob(llm, job), limit, log,
        jobs: { jobs: cfg.CONTENT_LLM_JOBS === "on", waitMs: cfg.CONTENT_JOB_WAIT_MS },
      });
    });
  }
  if (job === "tutor-answer") {
    await as(job, () => runTutor({ repo: pgLearnRepo(pool), llm: llmForJob(llm, job), limit: 10, log }));
  }
  if (job === "learner-nudges") {
    await as(job, () => runNudges(pgLearnRepo(pool), log));
  }
  if (job === "learn-pending") {
    // Not an agent's job: it only tells the workflow whether to start a model. The filler runs first, so lessons
    // still missing notes or a quiz count as waiting (as the scanners do for agents-pending).
    await fillLessonDrafts().catch((e) => log(`course-draft: filler skipped (${e instanceof Error ? e.message.slice(0, 120) : "error"})`));
    const n = await runLearnPending(pgLearnRepo(pool), log);
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `pending=${n}\n`);
  }
  // Agent team version 2 (docs/automation/v2-runtime.md): the help-ticket chain, in hand-off order.
  if (job === "agents") {
    const tasks = pgTaskRepo(pool);
    await runHelpDesk({
      tasks, ops, llm, limit: cfg.AGENT_TASKS_PER_RUN, log,
      siteHost: cfg.ACADEMY_SITE_URL ? new URL(cfg.ACADEMY_SITE_URL).host : null,
    });
    // Step R4 (docs/automation/r4-agents.md): the scanners, then the later departments' agents.
    await runR4Agents({
      tasks, ops, limit: cfg.AGENT_TASKS_PER_RUN, log, left: allowance,
      hold: async (j) => (await gate()).hold(j, routeOf(j)),
      deps: {
        llm, siteUrl: cfg.ACADEMY_SITE_URL ?? null,
        images: cfg.SUPABASE_URL && cfg.SUPABASE_SECRET_KEY ? supabaseImageHost(cfg.SUPABASE_URL, cfg.SUPABASE_SECRET_KEY) : null,
        youtube: cfg.YT_CLIENT_ID && cfg.YT_CLIENT_SECRET && cfg.YT_REFRESH_TOKEN
          ? { clientId: cfg.YT_CLIENT_ID, clientSecret: cfg.YT_CLIENT_SECRET, refreshToken: cfg.YT_REFRESH_TOKEN }
          : null,
        instagram: cfg.IG_ACCESS_TOKEN && cfg.IG_USER_ID
          ? { token: cfg.IG_ACCESS_TOKEN, userId: cfg.IG_USER_ID, version: cfg.IG_API_VERSION }
          : null,
        fetchImpl: fetch, now: () => new Date(), log,
      },
    });
  }
  if (job === "agents-pending") {
    // Not an agent's job: tells the workflow whether anything waits. Writes a count, nothing else.
    const tasks = pgTaskRepo(pool);
    // The scanners first, so work they find counts as waiting (the clock's tick runs them too).
    if (await tasks.available()) await tasks.scan?.(false).catch(() => ({}));
    const pending = (await tasks.available()) ? await tasks.pending() : {};
    const n = Object.values(pending).reduce((a, b) => a + b, 0);
    log(`agents-pending: ${n} task(s) waiting`);
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `pending=${n}\n`);
  }
  if (job === "audit") {
    await as(job, async () => {
      const tasks = pgTaskRepo(pool);
      if (!(await tasks.available())) {
        log("audit: the v2 runtime migration isn't applied yet; nothing to do");
        return 0;
      }
      const n = await tasks.audit();
      log(n === 0 ? "audit: no problems" : `audit: ${n} problem(s); see Admin > Agent team`);
      return n;
    });
  }
  if (job === "video-insights") {
    await as(job, () => runInsights({
      repo: pgInsightsRepo(pool),
      instagram: cfg.IG_ACCESS_TOKEN && cfg.IG_USER_ID
        ? { token: cfg.IG_ACCESS_TOKEN, userId: cfg.IG_USER_ID, version: cfg.IG_API_VERSION }
        : null,
      youtube: cfg.YT_CLIENT_ID && cfg.YT_CLIENT_SECRET && cfg.YT_REFRESH_TOKEN
        ? { clientId: cfg.YT_CLIENT_ID, clientSecret: cfg.YT_CLIENT_SECRET, refreshToken: cfg.YT_REFRESH_TOKEN }
        : null,
      log,
    }));
  }
  if (job === "search-console") {
    await as(job, () => runSearchConsole({
      repo: pgSearchRepo(pool),
      options: cfg.GSC_CLIENT_ID && cfg.GSC_CLIENT_SECRET && cfg.GSC_REFRESH_TOKEN
        ? { clientId: cfg.GSC_CLIENT_ID, clientSecret: cfg.GSC_CLIENT_SECRET, refreshToken: cfg.GSC_REFRESH_TOKEN, site: cfg.GSC_SITE }
        : null,
      now: new Date(),
      weeks: cfg.GSC_WEEKS,
      log,
    }));
  }
  if (job === "video-cleanup") {
    await as(job, () => runVideoCleanup({ repo: pgVideoRepo(pool), store, log }));
  }
} catch (e) {
  // Message only, never the connection string, tokens or headers.
  console.error(`[content] ${job} failed: ${e instanceof Error ? e.message : String(e)}`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
