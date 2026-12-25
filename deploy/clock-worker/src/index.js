// The operations clock and watchdog (docs/automation/clock-and-health.md). Every 2 minutes it asks the website what is
// due, then: calls the website's text agents when learners wait, starts GitHub workflows whose time has come, and
// sends alerts. It lives outside the website, the database and GitHub, so it can report when any of them is down.
// It keeps no state and sees no learner data: every decision and claim happens in the database (ops.clock_tick).

const RUN_PATH = "/api/ops/run";
/** What the clock may start on GitHub, whatever the database says. */
export const WORKFLOWS = new Set([
  "notify-email.yml", "content-ingest.yml", "content-brand.yml", "content-video.yml", "ops-learning.yml",
  "ops-digest.yml", "ops-agents.yml", "ops-plan.yml", "db-backup.yml",
  "live-sim.yml", // the 3-day live simulation with [TEST] accounts (docs/testing/live-sim.md)
]);

/** The website's request signature: packages/shared/src/service-auth.ts, with Web Crypto. */
export async function sign(secret, body, now = Date.now()) {
  const t = Math.floor(now / 1000);
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, enc.encode(`${t}.POST.${RUN_PATH}.${body}`));
  return `t=${t},v1=${[...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

async function callSite(env, command, timeoutMs) {
  const body = JSON.stringify(command);
  const res = await fetch(new URL(RUN_PATH, env.SITE_URL), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "user-agent": "ai-academy-clock/1.0",
      "x-academy-signature": await sign(env.OPS_CLOCK_SECRET, body),
    },
    body,
    redirect: "manual",
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`the website answered HTTP ${res.status}`);
  return res.json();
}

async function startWorkflow(env, job) {
  if (!WORKFLOWS.has(job.workflow)) throw new Error(`${job.workflow} is not on the clock's list`);
  const res = await fetch(`https://api.github.com/repos/${env.GITHUB_REPO}/actions/workflows/${job.workflow}/dispatches`, {
    method: "POST",
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${env.GITHUB_TOKEN}`,
      "content-type": "application/json",
      "user-agent": "ai-academy-clock/1.0",
      "x-github-api-version": "2026-03-10",
    },
    body: JSON.stringify({ ref: "main", inputs: job.inputs ?? {} }),
    signal: AbortSignal.timeout(20_000),
  });
  await res.body?.cancel();
  if (!res.ok) throw new Error(`GitHub answered HTTP ${res.status}`);
}

async function alert(env, title, message, priority) {
  if (!env.NTFY_TOPIC_URL) return;
  const headers = { title, priority: String(priority), "user-agent": "ai-academy-clock/1.0" };
  if (env.NTFY_TOKEN) headers.authorization = `Bearer ${env.NTFY_TOKEN}`;
  const res = await fetch(env.NTFY_TOPIC_URL, { method: "POST", headers, body: message, signal: AbortSignal.timeout(15_000) });
  await res.body?.cancel();
  if (!res.ok) throw new Error(`the alert service answered HTTP ${res.status}`);
}

const why = (e) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

export async function tick(env, scheduledTime, wait = (ms) => new Promise((r) => setTimeout(r, ms))) {
  if (!env.OPS_CLOCK_SECRET) throw new Error("OPS_CLOCK_SECRET is not set");
  const ask = { job: "tick", dispatch: Boolean(env.GITHUB_TOKEN), alert: Boolean(env.NTFY_TOPIC_URL) };
  let plan;
  try {
    plan = await callSite(env, ask, 30_000).catch(async () => {
      await wait(10_000);
      return callSite(env, ask, 30_000);
    });
  } catch (e) {
    // The website or its database is down, so nothing there can remember that an alert went out: repeat it every
    // half hour, on the first tick after :00 and :30.
    if (new Date(scheduledTime).getUTCMinutes() % 30 < 2) {
      await alert(env, "AI Academy: the site is not answering the clock", why(e), 5);
    }
    throw e;
  }

  const errors = [];
  const attempt = (name, p) => p.catch((e) => { errors.push(`${name}: ${why(e)}`); });
  const start = async () => {
    // One after another: Workers allow 6 connections at a time, and a refused token fails the same way for all.
    const refused = [];
    let reason = "";
    for (const job of plan.start) {
      try {
        await startWorkflow(env, job);
      } catch (e) {
        refused.push(job.key);
        reason = why(e);
      }
    }
    if (refused.length === 0) return;
    errors.push(`could not start ${refused.join(", ")}: ${reason}`);
    await callSite(env, { job: "undo", keys: refused, error: reason }, 30_000);
  };
  const report = async () => {
    const line = (a) => (a.detail ? `${a.label}: ${a.detail}` : a.label);
    const failing = plan.alerts.filter((a) => !a.ok);
    const fine = plan.alerts.filter((a) => a.ok);
    if (failing.length) await alert(env, "AI Academy: needs a look", failing.map(line).join("\n"), 4);
    if (fine.length) await alert(env, "AI Academy: working again", fine.map((a) => a.label).join("\n"), 2);
  };
  await Promise.all([
    attempt("start", start()),
    attempt("alerts", report()),
    plan.probe ? attempt("probe", callSite(env, { job: "probe" }, 60_000)) : null,
    // The website stops by itself within 300 seconds.
    plan.work ? attempt("work", callSite(env, { job: "work" }, 310_000)) : null,
  ]);
  console.log(JSON.stringify({ started: plan.start.map((j) => j.key), alerts: plan.alerts.map((a) => a.key), work: plan.work, probe: plan.probe, errors }));
  if (errors.length) throw new Error(errors.join("; "));
}

export default {
  async scheduled(controller, env) {
    await tick(env, controller.scheduledTime);
  },
};
