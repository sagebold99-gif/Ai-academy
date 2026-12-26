// Run with: node --test deploy/clock-worker/index.test.mjs   (Node 22.18+, no install needed)
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { verifyRequest } from "../../packages/shared/src/service-auth.ts";
import { tick, WORKFLOWS } from "./src/index.js";

const SECRET = "s".repeat(32);
const env = { SITE_URL: "https://site.test", GITHUB_REPO: "o/r", OPS_CLOCK_SECRET: SECRET, GITHUB_TOKEN: "gh", NTFY_TOPIC_URL: "https://ntfy.test/topic" };
const quiet = { work: false, probe: false, start: [], alerts: [] };
const realFetch = globalThis.fetch;
const realLog = console.log;
console.log = () => {};
afterEach(() => { globalThis.fetch = realFetch; });
process.on("exit", () => { console.log = realLog; });

const isSite = (c) => new URL(c.url).host === "site.test";

/** Records every call; `site` answers the website, `other` everything else. */
function stub(site, other = () => new Response(null, { status: 204 })) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    const call = { url: String(url), headers: init.headers, body: init.body };
    calls.push(call);
    return isSite(call) ? site(JSON.parse(init.body), call) : other(call);
  };
  return calls;
}
const at = (minute) => Date.UTC(2026, 11, 24, 9, minute);
const noWait = async () => {};

test("signs each request the way the website checks it", async () => {
  const calls = stub(() => Response.json(quiet));
  await tick(env, at(4), noWait);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://site.test/api/ops/run");
  assert.ok(verifyRequest(SECRET, calls[0].headers["x-academy-signature"], "POST", "/api/ops/run", calls[0].body));
  assert.deepEqual(JSON.parse(calls[0].body), { job: "tick", dispatch: true, alert: true });
});

test("claims nothing it cannot carry out", async () => {
  const calls = stub(() => Response.json(quiet));
  await tick({ ...env, GITHUB_TOKEN: undefined, NTFY_TOPIC_URL: undefined }, at(4), noWait);
  assert.deepEqual(JSON.parse(calls[0].body), { job: "tick", dispatch: false, alert: false });
});

test("starts due workflows, work and probes", async () => {
  const start = [{ key: "news", workflow: "content-ingest.yml", inputs: { job: "all" } }];
  const calls = stub((b) => Response.json(b.job === "tick" ? { ...quiet, work: true, probe: true, start } : { ok: true }));
  await tick(env, at(4), noWait);
  const gh = calls.find((c) => new URL(c.url).host === "api.github.com");
  assert.equal(gh.url, "https://api.github.com/repos/o/r/actions/workflows/content-ingest.yml/dispatches");
  assert.deepEqual(JSON.parse(gh.body), { ref: "main", inputs: { job: "all" } });
  assert.equal(gh.headers.authorization, "Bearer gh");
  assert.deepEqual(calls.filter((c) => isSite(c)).map((c) => JSON.parse(c.body).job).sort(), ["probe", "tick", "work"]);
});

test("gives a job back when GitHub refuses, and never starts a workflow off its list", async () => {
  const start = [{ key: "email", workflow: "notify-email.yml", inputs: {} }, { key: "evil", workflow: "deploy.yml", inputs: {} }];
  const calls = stub((b) => Response.json(b.job === "tick" ? { ...quiet, start } : { ok: true }), () => new Response(null, { status: 403 }));
  await assert.rejects(tick(env, at(4), noWait), /could not start email, evil/);
  assert.equal(calls.filter((c) => c.url.includes("deploy.yml")).length, 0);
  const undo = calls.map((c) => c.body && JSON.parse(c.body)).find((b) => b?.job === "undo");
  assert.deepEqual(undo.keys, ["email", "evil"]);
});

test("sends failing and recovered checks as separate alerts", async () => {
  const alerts = [{ key: "help", label: "Help", ok: false, detail: "2 waiting" }, { key: "email", label: "Emails", ok: true, detail: null }];
  const calls = stub(() => Response.json({ ...quiet, alerts }));
  await tick(env, at(4), noWait);
  const sent = calls.filter((c) => c.url === env.NTFY_TOPIC_URL);
  assert.deepEqual(sent.map((c) => c.body), ["Help: 2 waiting", "Emails"]);
});

test("a site that is down is tried twice and alerted at most every half hour", async () => {
  const down = () => new Response("no", { status: 503 });
  let calls = stub(down);
  await assert.rejects(tick(env, at(4), noWait), /HTTP 503/);
  assert.equal(calls.length, 2);
  calls = stub(down);
  await assert.rejects(tick(env, at(30), noWait), /HTTP 503/);
  assert.equal(calls.filter((c) => c.url === env.NTFY_TOPIC_URL).length, 1);
});

test("the list matches the workflows in the repository and the jobs in the database", () => {
  const root = new URL("../../", import.meta.url);
  for (const w of WORKFLOWS) {
    assert.ok(existsSync(new URL(`.github/workflows/${w}`, root)), w);
    assert.match(readFileSync(new URL(`.github/workflows/${w}`, root), "utf8"), /workflow_dispatch:/, w);
  }
  const dir = new URL("supabase/migrations/", root);
  // Every migration that adds clock jobs, not only the first one.
  const sql = readdirSync(dir).map((f) => readFileSync(new URL(f, dir), "utf8")).filter((t) => /insert into ops\.clock_jobs/.test(t)).join("\n");
  const used = new Set([...sql.matchAll(/'([a-z-]+\.yml)'/g)].map((m) => m[1]));
  assert.deepEqual([...used].sort(), [...WORKFLOWS].sort());
});
