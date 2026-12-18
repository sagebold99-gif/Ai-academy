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
});
export type Config = z.infer<typeof schema>;
export const loadConfig = (env: NodeJS.ProcessEnv = process.env): Config => schema.parse(env);
