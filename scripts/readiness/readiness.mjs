#!/usr/bin/env node
// AI Academy readiness suite: checks every service the academy needs and says which ones are still not switched on.
//
// READ ONLY. It sends GET requests to public pages and to read-only APIs, and runs SELECT queries in a read-only
// transaction. It never signs in, submits a form, pays, sends an email or posts anything.
//
//   node scripts/readiness/readiness.mjs                      # site, sign-in, LLM hub, domain checks
//   node scripts/readiness/readiness.mjs --md report.md       # also write a Markdown report
//   node scripts/readiness/readiness.mjs --print-db-sql       # print the database query (to run it by hand)
//
// Optional settings (each group is skipped, not failed, when its setting is missing):
//   READINESS_SITE_URL          site to test (default https://ai-academy-prod.vercel.app)
//   READINESS_DOMAIN            the custom domain once bought, e.g. shipaiacademy.com
//   READINESS_DATABASE_URL      a Postgres login that can read the ops, content, learn and notify schemas
//   NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY   public sign-in settings
//   SUPABASE_ACCESS_TOKEN       Supabase personal token: reads the auth config (custom SMTP, Site URL)
//   READINESS_HUB_URL           LLM hub dashboard (default https://llm-hub-dashboard.sagebold99.workers.dev)
//   READINESS_HUB_KEY           an app key for the hub: lists models (no model call, nothing is spent)
//   GITHUB_TOKEN, GITHUB_REPOSITORY   reads the latest run of each scheduled workflow
//   VERCEL_TOKEN, VERCEL_PROJECT_ID, VERCEL_TEAM_ID   reads environment variable NAMES (never values), domains, plan
//
// Statuses: pass = working; fail = should work and doesn't; todo = not switched on yet; skip = could not check;
// info = a number worth knowing. Exit code is 1 only for fail (or with --strict, for todo too).

import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve4, resolveCname, resolveMx, resolveNs, resolveTxt } from "node:dns/promises";
import { connect } from "node:tls";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");
export const ORDER = ["fail", "todo", "skip", "info", "pass"];

// ---------------------------------------------------------------------------------------------------------------
// Helpers (exported for readiness.test.mjs)

/** Joins the statements of db-checks.sql into one UNION ALL query, so one round trip returns every row. */
export function buildDbQuery(sqlText, newest) {
  if (!/^\d{14}$/.test(newest)) throw new Error(`bad migration version ${newest}`);
  const body = sqlText
    .split("\n")
    .filter((l) => !/^\s*--/.test(l))
    .join("\n")
    .replaceAll(":'newest'", `'${newest}'`);
  const parts = body
    .split(/;\s*(?:\n|$)/)
    .map((s) => s.trim())
    .filter(Boolean);
  for (const p of parts) if (!/^select\b/i.test(p)) throw new Error(`only SELECT is allowed: ${p.slice(0, 60)}`);
  return parts.map((p) => `(${p})`).join("\nunion all\n") + ";";
}

/** Newest migration version in supabase/migrations, e.g. 20261226300000. */
export function newestMigration(dir = join(REPO, "supabase", "migrations")) {
  return readdirSync(dir)
    .map((f) => f.match(/^(\d{14})_/)?.[1])
    .filter(Boolean)
    .sort()
    .at(-1);
}

export function summarize(results) {
  const counts = Object.fromEntries(ORDER.map((s) => [s, 0]));
  for (const r of results) counts[r.status]++;
  return counts;
}

export function toMarkdown(results, meta) {
  const c = summarize(results);
  const lines = [
    `# AI Academy readiness report`,
    ``,
    `Run ${meta.at} against ${meta.site}. Read only: nothing was changed or sent.`,
    ``,
    `**${c.pass} pass, ${c.fail} fail, ${c.todo} to do, ${c.skip} not checked, ${c.info} info.**`,
    ``,
    `Owner: R = Rishi (accounts, keys, purchases, decisions), C = Claude (code and checks).`,
    ``,
    `| Area | Check | Result | Detail | Owner | How to fix |`,
    `|---|---|---|---|---|---|`,
  ];
  const sorted = [...results].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || a.area.localeCompare(b.area));
  const cell = (s) => String(s ?? "").replaceAll("|", "/").replaceAll("\n", " ");
  for (const r of sorted) {
    lines.push(`| ${cell(r.area)} | ${cell(r.check)} | ${r.status.toUpperCase()} | ${cell(r.detail)} | ${cell(r.owner)} | ${cell(r.fix)} |`);
  }
  return lines.join("\n") + "\n";
}

// ---------------------------------------------------------------------------------------------------------------

const results = [];
function add(area, check, status, detail = "", owner = "C", fix = "") {
  if (!ORDER.includes(status)) throw new Error(`unknown status ${status}`);
  results.push({ area, check, status, detail: String(detail).slice(0, 400), owner, fix });
}

async function get(url, { headers = {}, redirect = "manual", timeout = 30000 } = {}) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const t0 = Date.now();
    try {
      const res = await fetch(url, { method: "GET", headers: { "user-agent": "ai-academy-readiness", ...headers }, redirect, signal: AbortSignal.timeout(timeout) });
      const text = await res.text();
      return { status: res.status, headers: res.headers, text, ms: Date.now() - t0 };
    } catch (e) {
      if (attempt === 1) return { status: 0, headers: new Headers(), text: "", ms: Date.now() - t0, error: e.cause?.code ?? e.name };
    }
  }
}

// 1. The website -------------------------------------------------------------------------------------------------

async function siteChecks(base) {
  const pages = [
    ["/", [200], "Home page"],
    ["/courses", [200], "Course catalogue (reads the database)"],
    ["/login", [200], "Sign-in page"],
    ["/certificates", [200], "Certificate lookup"],
    ["/careers", [200], "Career help page"],
    ["/news", [200, 307, 308, 404], "AI news page"],
    ["/newsletter", [200], "Newsletter sign-up page"],
    ["/dashboard", [302, 303, 307, 308], "Dashboard sends visitors to sign-in"],
    ["/admin", [302, 303, 307, 308, 403, 404], "Admin is closed to visitors"],
  ];
  for (const [path, ok, label] of pages) {
    const r = await get(base + path);
    if (ok.includes(r.status)) add("Website", label, "pass", `${r.status} in ${r.ms} ms`);
    else add("Website", label, "fail", `${path} answered ${r.status || r.error}, expected ${ok.join("/")}`, "C", "Vercel runtime logs for this path");
    if (path === "/" && r.status === 200 && r.ms > 3000) add("Website", "Home page speed", "todo", `${r.ms} ms (aim under 3000)`, "C");
    if (path === "/") {
      for (const h of ["strict-transport-security", "content-security-policy", "x-content-type-options", "referrer-policy"]) {
        add("Website", `Security header ${h}`, r.headers.get(h) ? "pass" : "fail", r.headers.get(h) ?? "missing", "C", "apps/web next.config headers");
      }
    }
  }

  const health = await get(base + "/api/health");
  add("Website", "Health endpoint", health.status === 200 && health.text.includes('"ok":true') ? "pass" : "fail", `${health.status} ${health.text.slice(0, 60)}`);
  const clock = await get(base + "/api/health/clock");
  add("Operations", "Operations clock ticking (public probe)", clock.status === 200 ? "pass" : "fail",
    clock.status === 200 ? "the clock ticked in the last 15 minutes" : `${clock.status}: no tick for 15 minutes, or the clock is not set up`,
    "R", "docs/automation/clock-and-health.md section 4");

  // Courses: every public course page opens; no test course is public.
  const catalogue = await get(base + "/courses");
  const slugs = [...new Set([...catalogue.text.matchAll(/href="\/courses\/([a-z0-9-]+)"/g)].map((m) => m[1]))].slice(0, 12);
  if (!slugs.length) add("Courses", "Course pages", "fail", "no course links on /courses", "C");
  for (const slug of slugs) {
    const r = await get(`${base}/courses/${slug}`);
    add("Courses", `Course page /courses/${slug}`, r.status === 200 ? "pass" : "fail", `${r.status} in ${r.ms} ms`);
    if (/\[TEST\]|test-functional/i.test(slug + r.text.slice(0, 20000))) {
      add("Courses", `Test course visible: ${slug}`, "todo", "a [TEST] course is public on the live site", "R", "Unpublish it before launch");
    }
  }
  const paid = slugs.find((s) => !/test/.test(s));
  if (paid) {
    const r = await get(`${base}/checkout/${paid}`);
    add("Payments", "Checkout asks visitors to sign in first", [302, 303, 307, 308].includes(r.status) ? "pass" : "fail",
      `${r.status} ${r.headers.get("location") ?? ""}`.trim());
  }
  for (const gw of ["cashfree", "razorpay"]) {
    const r = await get(`${base}/api/payments/${gw}`);
    add("Payments", `${gw} webhook address exists`, r.status === 405 ? "pass" : "fail", `GET answered ${r.status} (405 means POST-only, as expected)`);
  }

  // Legal pages and the business details shown on them (Vercel LEGAL_* variables).
  for (const p of ["/terms", "/privacy", "/refunds", "/contact"]) {
    const r = await get(base + p);
    add("Legal", `Policy page ${p}`, r.status === 200 ? "pass" : "fail", `${r.status}`, "C", "docs/policy-pages.md");
  }
  const contact = await get(base + "/contact");
  const hasEmail = /mailto:/.test(contact.text);
  const hasPhone = /tel:/.test(contact.text);
  add("Legal", "Support email and phone on the contact page", hasEmail && hasPhone ? "pass" : "todo",
    `email ${hasEmail ? "shown" : "missing"}, phone ${hasPhone ? "shown" : "missing"}`,
    "R", "Vercel > ai-academy-prod > env: SUPPORT_EMAIL, SUPPORT_PHONE, LEGAL_NAME, LEGAL_ADDRESS, GRIEVANCE_OFFICER, JURISDICTION_CITY (docs/policy-pages.md)");

  const robots = await get(base + "/robots.txt");
  const closed = /Disallow:\s*\/\s*$/m.test(robots.text) && !/Allow:\s*\/\s*$/m.test(robots.text);
  if (robots.status !== 200) add("Launch", "robots.txt", "fail", `${robots.status || robots.error}`);
  else add("Launch", "Search engines may index the site", closed ? "todo" : "pass",
    closed ? "robots.txt closes the whole site (right while private)" : "open", "R", "Vercel env ALLOW_INDEXING=true on launch day");
  const sitemap = await get(base + "/sitemap.xml");
  add("Launch", "Sitemap", sitemap.status === 200 ? "pass" : "info", `${sitemap.status}`);

  // TLS certificate on the live host.
  const host = new URL(base).host;
  const days = await certDaysLeft(host).catch(() => null);
  add("Website", `TLS certificate for ${host}`, days == null ? "skip" : days > 14 ? "pass" : "fail", days == null ? "could not connect" : `${days} days left`);
}

function certDaysLeft(host) {
  return new Promise((res, rej) => {
    const s = connect({ host, port: 443, servername: host, timeout: 15000 }, () => {
      const c = s.getPeerCertificate();
      s.end();
      res(Math.floor((new Date(c.valid_to) - Date.now()) / 86400000));
    });
    s.on("error", rej);
    s.on("timeout", () => { s.destroy(); rej(new Error("timeout")); });
  });
}

// 2. Sign-in (Supabase Auth) ---------------------------------------------------------------------------------------

async function authChecks(site) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) {
    add("Sign-in", "Sign-in settings", "skip", "NEXT_PUBLIC_SUPABASE_URL / _PUBLISHABLE_KEY not given");
  } else {
    const r = await get(`${url}/auth/v1/settings`, { headers: { apikey: key } });
    if (r.status !== 200) add("Sign-in", "Sign-in settings", "fail", `auth settings answered ${r.status}`);
    else {
      const s = JSON.parse(r.text);
      const ext = s.external ?? {};
      add("Sign-in", "Email sign-in (code or link)", ext.email ? "pass" : "fail", ext.email ? "on" : "off");
      add("Sign-in", "New learners can sign up", s.disable_signup ? "fail" : "pass", s.disable_signup ? "sign-ups are off" : "open");
      for (const [k, label] of [["google", "Google"], ["github", "GitHub"], ["linkedin_oidc", "LinkedIn"]]) {
        add("Sign-in", `${label} sign-in`, ext[k] ? "pass" : "todo", ext[k] ? "on" : "off", "R", "docs/social-sign-in.md and docs/prod-setup.md section 3");
      }
    }
  }
  const token = process.env.SUPABASE_ACCESS_TOKEN;
  const ref = url?.match(/https:\/\/([a-z0-9]+)\.supabase\.co/)?.[1];
  if (!token || !ref) {
    add("Sign-in", "Custom SMTP sender and Site URL", "skip", "needs SUPABASE_ACCESS_TOKEN (checked by hand: see the report)");
    return;
  }
  const r = await get(`https://api.supabase.com/v1/projects/${ref}/config/auth`, { headers: { authorization: `Bearer ${token}` } });
  if (r.status !== 200) return add("Sign-in", "Auth config", "skip", `management API answered ${r.status}`);
  const c = JSON.parse(r.text);
  add("Sign-in", "Custom SMTP sender", c.smtp_host ? "pass" : "fail", c.smtp_host ? `host ${c.smtp_host}, sender ${c.smtp_admin_email ?? "?"}` : "Supabase test sender (2 emails an hour)", "R", "docs/sign-in-email.md");
  add("Sign-in", "Email rate limit", (c.rate_limit_email_sent ?? 0) >= 30 ? "pass" : "todo", `${c.rate_limit_email_sent ?? "?"} an hour`, "R", "Authentication > Rate Limits: 30 or more");
  add("Sign-in", "Site URL is the live site", c.site_url && site.startsWith(c.site_url.replace(/\/$/, "")) ? "pass" : "todo", c.site_url ?? "unset", "R", "Authentication > URL Configuration");
}

// 3. LLM hub ------------------------------------------------------------------------------------------------------

async function hubChecks() {
  const hub = (process.env.READINESS_HUB_URL || "https://llm-hub-dashboard.sagebold99.workers.dev").replace(/\/(v1)?\/?$/, "");
  const home = await get(hub + "/");
  add("LLM hub", "Hub dashboard answers", [200, 301, 302, 303, 307, 308, 401].includes(home.status) ? "pass" : "fail", `${home.status || home.error} in ${home.ms} ms`, "C", "docs/llm-hub.md");
  const open = await get(hub + "/v1/models");
  add("LLM hub", "Hub refuses calls without a key", [401, 403].includes(open.status) ? "pass" : open.status === 404 ? "info" : "fail",
    `/v1/models without a key answered ${open.status || open.error}`);
  const key = process.env.READINESS_HUB_KEY;
  if (!key) return add("LLM hub", "App key works (lists models, no model call)", "skip", "READINESS_HUB_KEY not given");
  const r = await get(hub + "/v1/models", { headers: { authorization: `Bearer ${key}` } });
  let ids = [];
  try { ids = JSON.parse(r.text).data?.map((m) => m.id) ?? []; } catch {}
  add("LLM hub", "App key works (lists models, no model call)", r.status === 200 ? "pass" : "fail", r.status === 200 ? `models: ${ids.join(", ")}` : `answered ${r.status}`);
}

// 4. Domain, DNS and email from the domain --------------------------------------------------------------------------

async function domainChecks() {
  const domain = process.env.READINESS_DOMAIN?.trim();
  if (!domain) {
    add("Domain", "Custom domain", "todo", "none yet: the site lives on ai-academy-prod.vercel.app", "R", "Buy the domain, then set READINESS_DOMAIN (docs/custom-domain.md)");
    return;
  }
  const safe = async (fn) => { try { return await fn(); } catch { return null; } };
  const ns = await safe(() => resolveNs(domain));
  add("Domain", `Domain ${domain} registered and delegated`, ns?.length ? "pass" : "fail", ns?.join(", ") ?? "no name servers", "R", "Registrar: point name servers at the DNS host you chose");
  const a = await safe(() => resolve4(domain));
  add("Domain", "Apex points at Vercel", a?.some((ip) => ip.startsWith("76.76.21.") || ip.startsWith("216.198.79.")) ? "pass" : "todo", a?.join(", ") ?? "no A record", "C", "docs/custom-domain.md section 2");
  const www = await safe(() => resolveCname(`www.${domain}`));
  add("Domain", "www points at Vercel", www?.some((c) => /vercel/.test(c)) ? "pass" : "todo", www?.join(", ") ?? "no CNAME", "C", "docs/custom-domain.md section 2");
  const h = await get(`https://${domain}/api/health`);
  add("Domain", "Site answers on the domain over HTTPS", h.status === 200 ? "pass" : "todo", `${h.status || h.error}`, "C", "Add the domain to the Vercel project, then NEXT_PUBLIC_SITE_URL and Supabase Site URL");
  const mx = await safe(() => resolveMx(domain));
  add("Email", "Mail server (MX) for the domain", mx?.length ? "pass" : "todo", mx?.map((m) => m.exchange).join(", ") ?? "none", "R", "Mail host (Zoho Mail free) MX records");
  const txt = (await safe(() => resolveTxt(domain)))?.map((t) => t.join("")) ?? [];
  add("Email", "SPF record", txt.some((t) => t.startsWith("v=spf1")) ? "pass" : "todo", txt.find((t) => t.startsWith("v=spf1")) ?? "none", "R");
  const dmarc = (await safe(() => resolveTxt(`_dmarc.${domain}`)))?.map((t) => t.join("")) ?? [];
  add("Email", "DMARC record", dmarc.some((t) => t.startsWith("v=DMARC1")) ? "pass" : "todo", dmarc[0] ?? "none", "R");
  let dkim = null;
  for (const sel of ["zmail", "resend", "google", "default"]) {
    const t = await safe(() => resolveTxt(`${sel}._domainkey.${domain}`));
    if (t?.length) { dkim = sel; break; }
  }
  add("Email", "DKIM signing record", dkim ? "pass" : "todo", dkim ? `selector ${dkim}` : "none found (zmail, resend, google, default)", "R");
}

// 5. GitHub Actions: the latest run of each scheduled job ----------------------------------------------------------

const WORKFLOWS = [
  ["db-backup.yml", "Backups", "Nightly backup"],
  ["db-keepalive.yml", "Database", "Keep-alive (stops the free database pausing)"],
  ["db-migrate-prod.yml", "Database", "Production migrations workflow"],
  ["db-migrate-dev.yml", "Database", "Test database migrations workflow"],
  ["notify-email.yml", "Email", "App email sender"],
  ["content-ingest.yml", "Content", "AI news fetch"],
  ["content-brand.yml", "Social", "LinkedIn / Instagram posts"],
  ["content-video.yml", "Social", "Videos and YouTube"],
  ["ops-agents.yml", "Agents", "Agent team runner"],
  ["ops-learning.yml", "Agents", "Course drafts and nudges"],
  ["ops-digest.yml", "Agents", "Daily digest"],
  ["ops-plan.yml", "Agents", "Weekly plan"],
  ["search-console.yml", "Agents", "Weekly search numbers"],
  ["security-alerts.yml", "Monitoring", "Security alerts"],
];

async function githubChecks() {
  const token = process.env.GITHUB_TOKEN;
  const repo = process.env.GITHUB_REPOSITORY || "sagebold99-gif/Ai-academy";
  if (!token) return add("GitHub", "Scheduled jobs", "skip", "GITHUB_TOKEN not given");
  const api = (p) => get(`https://api.github.com/repos/${repo}/${p}`, { headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json" }, redirect: "follow" })
    .then((r) => (r.status === 200 ? JSON.parse(r.text) : null));
  for (const [file, area, label] of WORKFLOWS) {
    const runs = await api(`actions/workflows/${file}/runs?branch=main&status=completed&per_page=5`);
    const run = runs?.workflow_runs?.find((r) => r.event !== "pull_request");
    if (!run) { add(area, label, "skip", "no completed run on main"); continue; }
    const age = Math.round((Date.now() - new Date(run.updated_at)) / 3600000);
    const jobs = await api(`actions/runs/${run.id}/jobs`);
    const notes = [];
    for (const j of jobs?.jobs ?? []) {
      const ann = await api(`check-runs/${j.id}/annotations`);
      for (const a of ann ?? []) {
        if (/Node\.js \d+ is deprecated|Process completed with exit code/.test(a.message)) continue;
        notes.push(a.message.split("\n")[0].slice(0, 160));
      }
    }
    const missing = notes.find((n) => /not set|not configured|missing/i.test(n));
    const status = run.conclusion === "success" ? (missing ? "todo" : "pass") : missing ? "todo" : "fail";
    add(area, `${label} (${file})`, status, `${run.conclusion} ${age} h ago${notes.length ? `: ${notes.join(" / ")}` : ""}`,
      missing ? "R" : "C", missing ? "Add the missing GitHub secret or variable named above (docs/SETUP-CHECKLIST.md)" : "");
  }
}

// 6. Vercel: variable names, domains and plan ---------------------------------------------------------------------

const VERCEL_GROUPS = [
  ["Website", "Core settings", ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "NEXT_PUBLIC_SITE_URL", "SUPABASE_SECRET_KEY"], "C"],
  ["Operations", "Operations clock secret", ["OPS_CLOCK_SECRET"], "R"],
  ["LLM hub", "Instant tutor hub address and key", ["TUTOR_HUB_URL", "TUTOR_HUB_KEY"], "R"],
  ["Payments", "Cashfree keys", ["CASHFREE_CLIENT_ID", "CASHFREE_CLIENT_SECRET", "CASHFREE_ENV"], "R"],
  ["Agents", "Telegram approvals bot", ["TELEGRAM_BOT_TOKEN"], "R"],
  ["Legal", "Business details on policy pages", ["LEGAL_NAME", "LEGAL_ADDRESS", "SUPPORT_EMAIL", "SUPPORT_PHONE", "GRIEVANCE_OFFICER", "JURISDICTION_CITY"], "R"],
];

async function vercelChecks(site) {
  const token = process.env.VERCEL_TOKEN, project = process.env.VERCEL_PROJECT_ID, team = process.env.VERCEL_TEAM_ID;
  if (!token || !project) return add("Hosting", "Vercel settings", "skip", "VERCEL_TOKEN / VERCEL_PROJECT_ID not given");
  const q = team ? `?teamId=${team}` : "";
  const api = (p) => get(`https://api.vercel.com${p}${p.includes("?") ? q.replace("?", "&") : q}`, { headers: { authorization: `Bearer ${token}` }, redirect: "follow" })
    .then((r) => (r.status === 200 ? JSON.parse(r.text) : null));
  const envs = await api(`/v10/projects/${project}/env`);
  const names = new Set((envs?.envs ?? []).filter((e) => e.target?.includes("production")).map((e) => e.key));
  for (const [area, label, keys, owner] of VERCEL_GROUPS) {
    const miss = keys.filter((k) => !names.has(k));
    add(area, `Vercel: ${label}`, miss.length ? "todo" : "pass", miss.length ? `missing ${miss.join(", ")}` : "all set", owner, "Vercel > ai-academy-prod > Settings > Environment Variables");
  }
  add("Launch", "Vercel: ALLOW_INDEXING", names.has("ALLOW_INDEXING") ? "pass" : "todo", names.has("ALLOW_INDEXING") ? "set" : "not set (right while private)", "R");
  const domains = await api(`/v9/projects/${project}/domains`);
  const custom = (domains?.domains ?? []).filter((d) => !d.name.endsWith(".vercel.app"));
  add("Domain", "Custom domain attached to the Vercel project", custom.length ? (custom.every((d) => d.verified) ? "pass" : "fail") : "todo",
    custom.map((d) => `${d.name}${d.verified ? "" : " (not verified)"}`).join(", ") || "only ai-academy-prod.vercel.app", "C", "docs/custom-domain.md section 2");
  const deps = await api(`/v6/deployments?projectId=${project}&target=production&limit=1`);
  const d = deps?.deployments?.[0];
  add("Hosting", "Latest production deployment", d?.state === "READY" || d?.readyState === "READY" ? "pass" : "fail", d ? `${d.state ?? d.readyState}, ${d.meta?.githubCommitSha?.slice(0, 7) ?? ""}` : "none");
  if (team) {
    const t = await get(`https://api.vercel.com/v2/teams/${team}`, { headers: { authorization: `Bearer ${token}` } }).then((r) => (r.status === 200 ? JSON.parse(r.text) : null));
    const plan = t?.billing?.plan;
    add("Hosting", "Hosting plan allows selling courses", plan && plan !== "hobby" ? "pass" : "todo", plan ? `Vercel ${plan}` : "unknown",
      "R", "Vercel Hobby is for non-commercial use: move to Pro (or another host) before real payments");
  }
}

// 7. Database (read-only) --------------------------------------------------------------------------------------------

function dbChecks() {
  const url = process.env.READINESS_DATABASE_URL;
  if (!url) return add("Database", "Database checks", "skip", "READINESS_DATABASE_URL not given");
  const sql = buildDbQuery(readFileSync(join(HERE, "db-checks.sql"), "utf8"), newestMigration());
  const r = spawnSync("psql", [url, "-X", "-At", "-F", "\u001f", "-v", "ON_ERROR_STOP=1"], {
    input: `set default_transaction_read_only = on;\nbegin read only;\n${sql}\nrollback;\n`,
    encoding: "utf8",
    env: { ...process.env, PGOPTIONS: "-c default_transaction_read_only=on -c statement_timeout=30000", PGAPPNAME: "ai-academy-readiness" },
  });
  if (r.status !== 0) return add("Database", "Database checks", "fail", (r.stderr || r.error?.message || "psql failed").slice(0, 300), "C");
  for (const line of r.stdout.split("\n")) {
    const f = line.split("\u001f");
    if (f.length === 6) add(f[0], f[1], f[2], f[3], f[4], f[5]);
  }
}

// ---------------------------------------------------------------------------------------------------------------

async function main(argv) {
  const arg = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
  if (argv.includes("--print-db-sql")) {
    process.stdout.write(buildDbQuery(readFileSync(join(HERE, "db-checks.sql"), "utf8"), newestMigration()) + "\n");
    return 0;
  }
  const site = (process.env.READINESS_SITE_URL || "https://ai-academy-prod.vercel.app").replace(/\/$/, "");
  const groups = [() => siteChecks(site), () => authChecks(site), hubChecks, domainChecks, githubChecks, () => vercelChecks(site), async () => dbChecks()];
  for (const g of groups) {
    try { await g(); } catch (e) { add("Suite", `Check group ${g.name || "?"}`, "fail", e.message, "C"); }
  }
  const sorted = [...results].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status));
  for (const r of sorted) console.log(`${r.status.toUpperCase().padEnd(5)} ${r.area.padEnd(11)} ${r.check} :: ${r.detail}${r.status === "todo" && r.fix ? `  -> ${r.owner}: ${r.fix}` : ""}`);
  const c = summarize(results);
  console.log(`\n${c.pass} pass, ${c.fail} fail, ${c.todo} to do, ${c.skip} not checked, ${c.info} info`);
  const meta = { at: new Date().toISOString(), site };
  if (arg("--md")) writeFileSync(arg("--md"), toMarkdown(results, meta));
  if (arg("--json")) writeFileSync(arg("--json"), JSON.stringify({ ...meta, counts: c, results }, null, 2));
  return c.fail > 0 || (argv.includes("--strict") && c.todo > 0) ? 1 : 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2)).then((code) => process.exit(code));
}
