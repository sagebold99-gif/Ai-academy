import { serve } from "@hono/node-server";
import pg from "pg";
import { createApp } from "./app.js";
import { emailSender, loadConfig } from "./config.js";
import { drainOutbox, PgOutboxRepo, processBatch } from "./outbox.js";
import { ConsoleEmail, ResendEmail, SmtpEmail } from "./providers/email.js";
import { WhatsAppStub } from "./providers/whatsapp.js";

const cfg = loadConfig();
const pool = new pg.Pool({ connectionString: cfg.DATABASE_URL, max: 5 });
const repo = new PgOutboxRepo(pool);
const sender = emailSender(cfg);
const smtp = sender === "smtp"
  ? new SmtpEmail({ host: cfg.SMTP_HOST!, port: cfg.SMTP_PORT, user: cfg.SMTP_USER!, pass: cfg.SMTP_PASS! }, cfg.EMAIL_FROM)
  : null;
const providers = {
  email: sender === "resend" ? new ResendEmail(cfg.RESEND_API_KEY!, cfg.EMAIL_FROM) : smtp ?? new ConsoleEmail(),
  whatsapp: new WhatsAppStub(),
};

if (cfg.WORKER_MODE === "drain") {
  // Scheduled-job mode: no HTTP server, send what is due, then exit. Logs counts only, never addresses: the
  // GitHub job that runs this has public logs.
  if (sender === "console") {
    // The console provider would mark every email as sent without sending it.
    console.error(JSON.stringify({ level: "error", msg: "no email sender: set SMTP_* or RESEND_API_KEY" }));
    await pool.end();
    process.exit(1);
  }
  try {
    const r = await drainOutbox(repo, providers, {
      batch: cfg.WORKER_BATCH, maxAttempts: cfg.MAX_ATTEMPTS, siteUrl: cfg.SITE_URL, maxBatches: cfg.DRAIN_MAX_BATCHES,
      maxAgeHours: cfg.MAX_AGE_HOURS,
    });
    console.log(JSON.stringify({ level: "info", msg: "drain done", sender, ...r }));
    smtp?.close();
    await pool.end();
    process.exit(0);
  } catch (err) {
    console.error(JSON.stringify({ level: "error", msg: "drain", err: String(err) }));
    await pool.end().catch(() => undefined);
    process.exit(1);
  }
}

const drainOpts = {
  batch: cfg.WORKER_BATCH, maxAttempts: cfg.MAX_ATTEMPTS, siteUrl: cfg.SITE_URL, maxBatches: cfg.DRAIN_MAX_BATCHES,
  maxAgeHours: cfg.MAX_AGE_HOURS,
};
const app = createApp({
  repo,
  hmacSecret: cfg.INTERNAL_HMAC_SECRET!, // loadConfig requires it outside drain mode
  ready: () => pool.query("select 1").then(() => true, () => false),
  drain: cfg.WORKER_MODE === "request" ? () => drainOutbox(repo, providers, drainOpts) : undefined,
});
const server = serve({ fetch: app.fetch, port: cfg.PORT });
console.log(JSON.stringify({ level: "info", msg: "notifications listening", port: cfg.PORT, mode: cfg.WORKER_MODE }));

// Worker loop (WORKER_MODE=loop only): one in-flight batch at a time per replica; SKIP LOCKED makes replicas safe.
let stopping = false;
async function loop() {
  while (!stopping && cfg.WORKER_MODE === "loop") {
    try {
      const { sent, failed } = await processBatch(repo, providers, {
        batch: cfg.WORKER_BATCH, maxAttempts: cfg.MAX_ATTEMPTS, siteUrl: cfg.SITE_URL,
      });
      if (sent || failed) console.log(JSON.stringify({ level: "info", msg: "batch", sent, failed }));
      if (sent + failed > 0) continue; // drain without sleeping
    } catch (err) {
      console.error(JSON.stringify({ level: "error", msg: "worker", err: String(err) }));
    }
    await new Promise((r) => setTimeout(r, cfg.WORKER_INTERVAL_MS));
  }
}
const worker = loop();

async function shutdown() {
  stopping = true;
  server.close();
  await worker;
  await pool.end();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
