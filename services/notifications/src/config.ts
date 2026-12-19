import { z } from "zod";

const schema = z.object({
  PORT: z.coerce.number().int().default(8081),
  // Connect as a LOGIN user that is a member of `notifications_service` (see migration 0200).
  DATABASE_URL: z.string().startsWith("postgres"),
  INTERNAL_HMAC_SECRET: z.string().min(32),
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().default("AI Academy <noreply@example.com>"),
  SITE_URL: z.url().default("http://localhost:3000"),
  WORKER_BATCH: z.coerce.number().int().min(1).max(100).default(20),
  WORKER_INTERVAL_MS: z.coerce.number().int().min(200).default(2000),
  MAX_ATTEMPTS: z.coerce.number().int().min(1).max(20).default(8),
  // "loop": HTTP server + worker that polls forever (a server or VM).
  // "request": HTTP server only; POST /v1/drain sends what is due (a private Cloud Run service that
  //   Cloud Scheduler calls every minute; request-based billing, so idle time costs nothing).
  // "drain": no server; send what is due, then exit (a cron job on a VM).
  WORKER_MODE: z.enum(["loop", "request", "drain"]).default("loop"),
  DRAIN_MAX_BATCHES: z.coerce.number().int().min(1).max(1000).default(50),
});
export type Config = z.infer<typeof schema>;
export const loadConfig = (env: NodeJS.ProcessEnv = process.env): Config => schema.parse(env);
