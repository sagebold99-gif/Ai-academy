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
  CONTENT_MAX_ITEMS_PER_SOURCE: z.coerce.number().int().min(1).max(200).default(30),
  CONTENT_FETCH_TIMEOUT_MS: z.coerce.number().int().min(1_000).max(60_000).default(15_000),
  CONTENT_SUMMARY_BATCH: z.coerce.number().int().min(1).max(50).default(10),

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
});
export type Config = z.infer<typeof schema>;
export const loadConfig = (env: NodeJS.ProcessEnv = process.env): Config => schema.parse(env);
