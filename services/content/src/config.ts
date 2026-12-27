import { z } from "zod";

const optionalUrl = z.preprocess((v) => (v === "" ? undefined : v), z.url().optional());
const optionalText = z.preprocess((v) => (v === "" ? undefined : v), z.string().optional());

const schema = z.object({
  // A LOGIN user that is a member of `content_service` (see migration 20261218090000).
  DATABASE_URL: z.string().startsWith("postgres"),
  // Any OpenAI-compatible chat endpoint: Ollama (local Llama) or a free API tier. Unset = no summaries.
  CONTENT_LLM_BASE_URL: optionalUrl,
  CONTENT_LLM_MODEL: z.string().min(1).default("llama3.2:3b"),
  CONTENT_LLM_API_KEY: optionalText,
  CONTENT_LLM_TIMEOUT_MS: z.coerce.number().int().min(5_000).max(600_000).default(120_000),
  // Private LLM hub (docs/llm-hub.md): the academy's hub identity and the Google access token the workflow's
  // Google sign-in gives. Both set = every model call carries a Google ID token. Unset = no Google sign-in.
  CONTENT_LLM_HUB_SA: z.preprocess((v) => (v === "" ? undefined : v), z.email().optional()),
  CONTENT_LLM_GOOGLE_ACCESS_TOKEN: optionalText,
  // The LLM hub on Cloudflare's AI Gateway (docs/llm-hub.md). CONTENT_LLM_GATEWAY is only for the account API address
  // (https://api.cloudflare.com/client/v4/accounts/<id>/ai/v1); the gateway's own address already names its gateway.
  // CONTENT_LLM_PRIVATE_GATEWAY (llm-hub-private) takes everything with people's own words.
  CONTENT_LLM_GATEWAY: z.preprocess((v) => (v === "" ? undefined : v), z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/).optional()),
  CONTENT_LLM_PRIVATE_GATEWAY: z.preprocess((v) => (v === "" ? undefined : v), z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/).optional()),
  // The academy's own address; the quality gate allows links to it and no others.
  ACADEMY_SITE_URL: optionalUrl,
  AGENT_TASKS_PER_RUN: z.coerce.number().int().min(1).max(50).default(10),
  CONTENT_MAX_ITEMS_PER_SOURCE: z.coerce.number().int().min(1).max(200).default(30),
  CONTENT_FETCH_TIMEOUT_MS: z.coerce.number().int().min(1_000).max(60_000).default(15_000),
  CONTENT_SUMMARY_BATCH: z.coerce.number().int().min(1).max(50).default(25),
  // Through the LLM hub dashboard (a hubk_ key), news summaries go to the hub as one background job per run and are
  // collected when they finish (docs/llm-hub.md, "Background jobs"). "off" goes back to one direct call per story.
  CONTENT_LLM_JOBS: z.preprocess((v) => (v === "" ? undefined : v), z.enum(["on", "off"]).default("on")),
  // How long a run waits for its own job before leaving the answers to the next run (every 4 hours).
  CONTENT_JOB_WAIT_MS: z.preprocess((v) => (v === "" ? undefined : v), z.coerce.number().int().min(0).max(600_000).default(180_000)),

  // Branding agents (stage CB). Each network is skipped while its secrets are unset.
  BRAND_DRAFT_DAYS: z.coerce.number().int().min(1).max(14).default(3),
  // Images for Instagram (and LinkedIn when on) go to a private Supabase Storage bucket for a few minutes.
  SUPABASE_URL: optionalUrl,
  SUPABASE_SECRET_KEY: optionalText,
  LINKEDIN_ACCESS_TOKEN: optionalText,
  // urn:li:person:<id> (Share on LinkedIn) or urn:li:organization:<id> (company page, Community Management API).
  LINKEDIN_AUTHOR_URN: z.preprocess((v) => (v === "" ? undefined : v), z.string().regex(/^urn:li:(person|organization):[A-Za-z0-9_-]+$/).optional()),
  // LinkedIn versions are YYYYMM and each one is retired after about a year: bump it when LinkedIn says so.
  LINKEDIN_API_VERSION: z.string().regex(/^\d{6}$/).default("202611"),
  IG_ACCESS_TOKEN: optionalText,
  IG_USER_ID: z.preprocess((v) => (v === "" ? undefined : v), z.string().regex(/^\d+$/).optional()),
  IG_API_VERSION: z.string().regex(/^v\d+\.\d$/).default("v24.0"),

  // Videos (stage C2): local, free tools. The workflow installs them (.github/workflows/content-video.yml).
  CONTENT_VIDEO_PER_RUN: z.coerce.number().int().min(1).max(5).default(2),
  VIDEO_MODEL_DIR: z.string().min(1).default("services/content/.models"),
  VIDEO_PYTHON: z.string().min(1).default("python3"),
  VIDEO_WHISPER_MODEL: z.enum(["tiny.en", "base.en", "small.en", "none"]).default("base.en"),
  FFMPEG_PATH: z.string().min(1).default("ffmpeg"),
  FFPROBE_PATH: z.string().min(1).default("ffprobe"),

  // YouTube (stage C3): an OAuth client the owner makes in Google Cloud, and a refresh token from signing in
  // to the academy's channel once (docs/content-engine/c3-youtube.md). Unset = nothing goes to YouTube.
  YT_CLIENT_ID: z.preprocess((v) => (v === "" ? undefined : v), z.string().regex(/^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/).optional()),
  YT_CLIENT_SECRET: optionalText,
  YT_REFRESH_TOKEN: optionalText,

  // Google Search Console, read once a week (docs/search-numbers.md): an OAuth client and a refresh token with the
  // read-only scope webmasters.readonly, from signing in once as the account that can open the site in Search Console.
  // Unset = the weekly read does nothing.
  GSC_CLIENT_ID: z.preprocess((v) => (v === "" ? undefined : v), z.string().regex(/^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/).optional()),
  GSC_CLIENT_SECRET: optionalText,
  GSC_REFRESH_TOKEN: optionalText,
  // The property as Search Console names it: sc-domain:<domain> for a domain property, or the full address with a slash.
  GSC_SITE: z.preprocess((v) => (v === "" ? undefined : v), z.string().regex(/^(sc-domain:[a-z0-9.-]{3,100}|https:\/\/[a-z0-9.-]{3,100}\/)$/).default("sc-domain:shipaiacademy.com")),
  GSC_WEEKS: z.preprocess((v) => (v === "" ? undefined : v), z.coerce.number().int().min(1).max(12).default(4)),
});
export type Config = z.infer<typeof schema>;

/** The video tools alone, for the sample render that needs no database. */
export const toolConfig = schema.pick({ VIDEO_MODEL_DIR: true, VIDEO_PYTHON: true, VIDEO_WHISPER_MODEL: true, FFMPEG_PATH: true, FFPROBE_PATH: true });
/** The AI model settings alone, for the research sample run that needs no database. */
export const llmConfig = schema.pick({ CONTENT_LLM_BASE_URL: true, CONTENT_LLM_MODEL: true, CONTENT_LLM_API_KEY: true, CONTENT_LLM_TIMEOUT_MS: true, CONTENT_LLM_GATEWAY: true });
export const loadConfig = (env: NodeJS.ProcessEnv = process.env): Config => schema.parse(env);
