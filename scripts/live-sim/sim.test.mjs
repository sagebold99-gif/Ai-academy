import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ALLOWED_ACCOUNTS, PLAN, SMOKE_PLAN, adaQuestion, classFormTime, classPhase, classStart, isTestName, istParts,
  parseStep, redact, runMarkdown, simDay, slotFor, stepsFor,
} from "./lib.mjs";

test("only [TEST] names count as test accounts", () => {
  assert.equal(isTestName("[TEST] Student"), true);
  assert.equal(isTestName("[test] someone"), true);
  assert.equal(isTestName("Rishi"), false);
  assert.equal(isTestName("Student [TEST]"), false);
  assert.equal(isTestName(null), false);
});

test("allowlist holds no real accounts", () => {
  for (const a of ALLOWED_ACCOUNTS) {
    assert.ok(a.email.startsWith("rushipanchal2+aa-") || /^student\d@shipaiacademy\.com$/.test(a.email), a.email);
    assert.notEqual(a.email, "sagebold99@gmail.com");
  }
  assert.equal(ALLOWED_ACCOUNTS.filter((a) => a.role === "instructor").length, 1);
  assert.equal(ALLOWED_ACCOUNTS.filter((a) => a.role === "admin").length, 1);
});

test("IST days and slots", () => {
  assert.deepEqual(istParts(new Date("2026-12-24T20:00:00Z")), { day: "2026-12-25", hour: 1, minute: 30 });
  assert.equal(simDay("2026-12-25", new Date("2026-12-25T03:30:00Z")), 1);
  assert.equal(simDay("2026-12-25", new Date("2026-12-26T18:29:00Z")), 2);
  assert.equal(simDay("2026-12-25", new Date("2026-12-26T18:31:00Z")), 3);
  assert.equal(simDay("2026-12-25", new Date("2026-12-27T19:00:00Z")), 4);
  assert.equal(slotFor(new Date("2026-12-27T18:36:00Z")), null); // 00:06 IST: a late schedule takes no slot
  assert.equal(slotFor(new Date("2026-12-25T03:30:00Z")), "morning"); // 09:00 IST
  assert.equal(slotFor(new Date("2026-12-25T07:30:00Z")), "midday"); // 13:00
  assert.equal(slotFor(new Date("2026-12-25T13:40:00Z")), "class"); // 19:10
  assert.equal(slotFor(new Date("2026-12-25T16:30:00Z")), "evening"); // 22:00
});

test("day-2 class is 19:15 IST the day after the start", () => {
  assert.equal(classStart("2026-12-25").toISOString(), "2026-12-26T13:45:00.000Z");
  assert.equal(classFormTime("2026-12-25"), "2026-12-26T19:15");
  const s = classStart("2026-12-25");
  assert.equal(classPhase(s, new Date("2026-12-26T13:00:00Z")), "before");
  assert.equal(classPhase(s, new Date("2026-12-26T13:40:00Z")), "open");
  assert.equal(classPhase(s, new Date("2026-12-26T15:10:00Z")), "open");
  assert.equal(classPhase(s, new Date("2026-12-26T15:16:00Z"), 90), "after");
});

test("every planned step parses and every run checks health and agents", () => {
  for (const day of [1, 2, 3]) for (const slot of ["morning", "midday", "class", "evening"]) {
    const steps = stepsFor(day, slot);
    assert.equal(steps[0], "health");
    assert.equal(steps.at(-1), "agents");
    for (const s of steps) assert.ok(["system", "student", "instructor", "admin"].includes(parseStep(s).actor), s);
  }
  assert.deepEqual(parseStep("student.lessons:2"), { actor: "student", action: "lessons", arg: 2 });
  assert.deepEqual(parseStep("site"), { actor: "system", action: "site", arg: undefined });
  assert.deepEqual(stepsFor(9, "morning"), ["health", "agents"]);
});

test("the plan covers the asked-for journeys", () => {
  const all = Object.values(PLAN).flatMap((d) => Object.values(d)).flat().join(" ");
  for (const s of ["student.enrollFree", "student.quiz", "student.ada", "student.help", "student.certificate", "instructor.teach", "instructor.classPlan", "admin.pages", "guards"]) assert.ok(all.includes(s), s);
  assert.ok(PLAN[2].class.includes("instructor.teach"));
  assert.ok(PLAN[2].class.includes("student.classPage"));
});

test("smoke mode never writes", () => {
  for (const s of SMOKE_PLAN) assert.ok(!/enroll|help$|lessons|quiz|ada|tutor|ensureClass|classPlan|teach|recording|certificate|finish/.test(s), s);
});

test("Ada questions vary", () => {
  const qs = new Set();
  for (const slot of ["morning", "midday", "class", "evening"]) for (let i = 0; i < 2; i++) qs.add(adaQuestion(1, slot, 0, i));
  assert.ok(qs.size >= 4);
});

test("redact keeps tokens out of public results", () => {
  const t = redact("go to /auth/confirm?token_hash=abc123&type=email with eyJhbGciOi.eyJzdWIi.sig and sb_secret_xyz");
  assert.ok(!t.includes("abc123"));
  assert.ok(!t.includes("eyJ"));
  assert.ok(!t.includes("sb_secret_xyz"));
});

test("markdown table", () => {
  const md = runMarkdown({ day: 1, slot: "morning", startedIst: "2026-12-25 09:00", mode: "full", ms: 5000, commit: "abcdef123", results: [
    { actor: "student", step: "enroll", status: "pass", ms: 10, note: "a|b" },
    { actor: "admin", step: "pages", status: "fail", ms: 20, note: "x" },
  ] });
  assert.match(md, /1 passed, 1 failed, 0 skipped/);
  assert.match(md, /\*\*fail\*\*/);
  assert.match(md, /a\/b/);
});

test("findings come with an enhancement", async () => {
  const { enhancementFor, PAGES } = await import("./lib.mjs");
  for (const k of ["slow", "console", "overflow", "notitle", "error", "leak"]) assert.ok(enhancementFor(k).length > 20, k);
  const md = runMarkdown({ day: 1, slot: "morning", startedIst: "x", mode: "full", ms: 1, results: [], findings: [{ who: "visitor", where: "/", kind: "slow", detail: "5000 ms", enhancement: "Load faster" }] });
  assert.match(md, /Findings and the enhancement/);
  for (const role of ["visitor", "student", "instructor", "admin"]) assert.ok(PAGES[role].length >= 8, role);
  assert.deepEqual(parseStep("sweep.admin"), { actor: "system", action: "sweep.admin", arg: undefined });
});

test("state comes only from the workflow's own comments", async () => {
  const { latestState, commentBody, BOT } = await import("./report.mjs");
  const mine = (st) => ({ user: { login: BOT }, body: `x\n<!-- live-sim-state: ${JSON.stringify(st)} -->` });
  const comments = [mine({ startDay: "2026-12-25", runs: [1] }), { user: { login: "someone" }, body: '<!-- live-sim-state: {"finished":true} -->' }];
  assert.deepEqual(latestState(comments), { startDay: "2026-12-25", runs: [1] });
  assert.deepEqual(latestState([]), {});
  const body = commentBody({ md: "### Day 1", state: { startDay: "2026-12-25" }, outcomes: "simulate=success", logTail: "line", mode: "full", runId: "9" });
  assert.deepEqual(latestState([{ user: { login: BOT }, body }]), { startDay: "2026-12-25" });
  assert.ok(!commentBody({ md: "x", state: { a: 1 }, mode: "smoke" }).includes("live-sim-state"));
  assert.match(commentBody({ md: "", mode: "full", state: {} }), /stopped before the simulation/);
});
