import { z } from "zod";

const schema = z.object({
  PORT: z.coerce.number().int().default(8081),
  // Connect as a LOGIN user that is a member of `notifications_service` (see migration 0200).
  DATABASE_URL: z.string().startsWith("postgres"),
  // Signs calls to the HTTP API. Not used in drain mode, which runs no server.
  INTERNAL_HMAC_SECRET: z.string().min(32).optional(),
  RESEND_API_KEY: z.string().optional(),
  // SMTP sender, used when RESEND_API_KEY is unset. Gmail: smtp.gmail.com, 465, the address, an app password.
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().default(465),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  // Pending emails older than this are not sent (a welcome or reminder days late does more harm than good).
  MAX_AGE_HOURS: z.coerce.number().int().min(1).max(24 * 30).default(72),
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
export const loadConfig = (env: NodeJS.ProcessEnv = process.env): Config => {
  const cfg = schema.parse(Object.fromEntries(Object.entries(env).map(([k, v]) => [k, v === "" ? undefined : v])));
  if (cfg.WORKER_MODE !== "drain" && !cfg.INTERNAL_HMAC_SECRET) {
    throw new Error("INTERNAL_HMAC_SECRET (32+ characters) is needed unless WORKER_MODE=drain");
  }
  if (!cfg.RESEND_API_KEY && cfg.SMTP_HOST && !(cfg.SMTP_USER && cfg.SMTP_PASS)) {
    throw new Error("SMTP_HOST is set but SMTP_USER or SMTP_PASS is missing");
  }
  return cfg;
};

/** Which email sender the config picks: Resend's API, SMTP, or the console (logs only, sends nothing). */
export const emailSender = (cfg: Config): "resend" | "smtp" | "console" =>
  cfg.RESEND_API_KEY ? "resend" : cfg.SMTP_HOST ? "smtp" : "console";
