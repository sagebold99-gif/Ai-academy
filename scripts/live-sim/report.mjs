#!/usr/bin/env node
// Keeps the live simulation's results and state in a GitHub issue, because the branch ruleset doesn't let workflows
// push branches. Each run adds one comment: its table, findings, which job steps failed and the end of its log.
// The newest comment written by the workflow itself also carries the state (start day, runs so far).
//
//   node report.mjs state <dir>   writes <dir>/state.json from the issue (empty on the first run)
//   node report.mjs post <dir>    posts <dir>/last-run.md as a comment (on the pull request in smoke mode)
//
// Needs GITHUB_TOKEN (issues: write) and GITHUB_REPOSITORY. Optional: OUTCOMES, SIM_LOG, MODE, PR_NUMBER, GITHUB_RUN_ID.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const ISSUE_TITLE = "Live simulation results (3-day test)";
export const BOT = "github-actions[bot]";
const MARK = /<!-- live-sim-state: (\{.*?\}) -->/s;

/** Newest state from comments the workflow itself wrote. Anyone can comment on a public issue, so others are ignored. */
export function latestState(comments) {
  for (const c of [...comments].reverse()) {
    if (c.user?.login !== BOT) continue;
    const m = c.body?.match(MARK);
    if (m) { try { return JSON.parse(m[1]); } catch { /* skip a broken one */ } }
  }
  return {};
}

export function commentBody({ md, state, outcomes, logTail, mode, runId }) {
  const parts = [md?.trim() || "_No results were written: the run stopped before the simulation._", ""];
  if (outcomes) parts.push(`Job steps: \`${outcomes}\`${runId ? ` (run ${runId})` : ""}`, "");
  if (logTail) parts.push("<details><summary>End of the run's log</summary>", "", "```", logTail.slice(-20_000), "```", "</details>", "");
  if (mode === "full" && state) parts.push(`<!-- live-sim-state: ${JSON.stringify(state)} -->`);
  return parts.join("\n").slice(0, 60_000);
}

async function gh(path, init = {}) {
  const res = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${process.env.GITHUB_TOKEN}`, accept: "application/vnd.github+json", "content-type": "application/json", ...init.headers },
  });
  if (!res.ok) throw new Error(`GitHub ${init.method ?? "GET"} ${path}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

async function findIssue(create) {
  let found = null;
  for (let page = 1; page <= 5 && !found; page++) {
    const list = await gh(`/issues?state=all&per_page=100&page=${page}&sort=created&direction=desc`);
    found = list.find((i) => i.title === ISSUE_TITLE && !i.pull_request && i.user?.login === BOT) ?? null;
    if (list.length < 100) break;
  }
  if (found || !create) return found ?? null;
  return gh("/issues", { method: "POST", body: JSON.stringify({
    title: ISSUE_TITLE,
    body: "Results of the 3-day live simulation (docs/testing/live-sim.md). The `live-sim` workflow adds one comment per run: what each [TEST] user did, what failed, and the enhancement each finding calls for.",
  }) });
}

async function allComments(number) {
  const out = [];
  for (let page = 1; page <= 20; page++) {
    const batch = await gh(`/issues/${number}/comments?per_page=100&page=${page}`);
    out.push(...batch);
    if (batch.length < 100) break;
  }
  return out;
}

async function main() {
  const [cmd, dir = "sim-results"] = process.argv.slice(2);
  mkdirSync(dir, { recursive: true });
  if (cmd === "state") {
    const issue = await findIssue(false);
    const state = issue ? latestState(await allComments(issue.number)) : {};
    writeFileSync(join(dir, "state.json"), JSON.stringify(state, null, 2));
    console.log(`state: ${JSON.stringify(state).slice(0, 200)}`);
  } else if (cmd === "post") {
    const read = (p) => { try { return readFileSync(p, "utf8"); } catch { return ""; } };
    const mode = process.env.MODE ?? "full";
    const state = (() => { try { return JSON.parse(read(join(dir, "state.json"))); } catch { return null; } })();
    const body = commentBody({
      md: read(join(dir, "last-run.md")),
      state,
      outcomes: process.env.OUTCOMES,
      logTail: read(process.env.SIM_LOG ?? "").split("\n").slice(-150).join("\n"),
      mode,
      runId: process.env.GITHUB_RUN_ID,
    });
    const target = mode === "smoke" && process.env.PR_NUMBER ? Number(process.env.PR_NUMBER) : (await findIssue(true)).number;
    await gh(`/issues/${target}/comments`, { method: "POST", body: JSON.stringify({ body }) });
    console.log(`posted to #${target}`);
  } else {
    throw new Error("usage: report.mjs state|post <dir>");
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => { console.error(String(e?.message ?? e).replace(/gh[pousr]_\w+/g, "[token]")); process.exit(1); });
}
