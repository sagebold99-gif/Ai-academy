#!/usr/bin/env node
// AI Academy: 3-day simulated live use. See docs/testing/live-sim.md.
//
// Signs in as the [TEST] accounts only (a sign-in link made with the Supabase admin API, so no email is sent), then
// acts as learners, the instructor and the admin on the live site, following PLAN in lib.mjs. Each step is recorded
// as pass, fail or skip. It never pays, never publishes, never approves anything on the approval desk, and only
// [TEST]-marked help requests, class and notes are created.
//
//   node sim.mjs --results ../../sim-results              # full run (day and slot from the clock)
//   node sim.mjs --results DIR --mode smoke               # sign in and read pages only
//   node sim.mjs --results DIR --day 2 --slot class       # force a day and slot (manual runs)
//
// Settings (environment):
//   SIM_SITE_URL               default https://shipaiacademy.com
//   SIM_SUPABASE_URL           default https://svspqgjnfktwywpcgcta.supabase.co (production)
//   SIM_SUPABASE_SECRET_KEY    Supabase secret key (falls back to SUPABASE_SECRET_KEY). Needed to sign in.
//   SIM_DATABASE_URL           optional read-only Postgres login for the agent checks (falls back to
//                              READINESS_DATABASE_URL). Without it the agent checks are skipped.

import { mkdirSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";
import {
  ALLOWED_ACCOUNTS, CLASS_MINUTES, CLASS_TITLE, FREE_COURSE, PLACEHOLDER_JOIN_URL, PLACEHOLDER_RECORDING_URL,
  SIM_DAYS, STARTER_CODE, STARTER_EXPECT, TEST_COURSE, adaQuestion, classFormTime, classPhase, classStart, isTestName,
  PAGES, enhancementFor, istParts, parseStep, redact, runMarkdown, simDay, slotFor, stepsFor,
} from "./lib.mjs";

const { values: args } = parseArgs({
  options: {
    results: { type: "string", default: "sim-results" },
    mode: { type: "string", default: "full" },
    day: { type: "string" },
    slot: { type: "string" },
  },
});
const SITE = (process.env.SIM_SITE_URL || "https://shipaiacademy.com").replace(/\/$/, "");
const SB_URL = process.env.SIM_SUPABASE_URL || "https://svspqgjnfktwywpcgcta.supabase.co";
const SB_KEY = process.env.SIM_SUPABASE_SECRET_KEY || process.env.SUPABASE_SECRET_KEY || "";
const DB_URL = process.env.SIM_DATABASE_URL || process.env.READINESS_DATABASE_URL || "";
const MODE = args.mode === "smoke" ? "smoke" : "full";
const OUT = args.results;
const SPEAKER_MARK = "SIM-SPEAKER-NOTE";
const LEARNER_MARK = "SIM-LEARNER-NOTE";
const INSTRUCTOR_ONLY_TITLE = "[TEST] Instructor-only answer key";
const LEARNER_MATERIAL_TITLE = "[TEST] Python tutorial reading";

// ---------------------------------------------------------------------------------------------------------------
// Results

const results = [];
async function step(actor, name, fn) {
  const t0 = Date.now();
  try {
    const out = await fn();
    const r = typeof out === "object" && out ? out : { status: "pass", note: out ?? "" };
    results.push({ actor, step: name, status: r.status ?? "pass", ms: Date.now() - t0, note: redact(r.note) });
  } catch (e) {
    results.push({ actor, step: name, status: "fail", ms: Date.now() - t0, note: redact(e?.message ?? e) });
  }
  const last = results.at(-1);
  if (last.status === "fail") findings.push({ who: actor, where: name, kind: "fail", detail: last.note, enhancement: "Fix this step: it failed for a [TEST] user" });
  console.log(`${last.status.padEnd(4)} ${actor} ${name} (${last.ms} ms) ${last.note}`);
  return last;
}
const findings = [];
/** A problem worth fixing, with the enhancement it calls for. */
function finding(who, where, kind, detail) {
  findings.push({ who, where, kind, detail: redact(detail), enhancement: enhancementFor(kind) });
}
const skip = (note) => ({ status: "skip", note });
const pass = (note = "") => ({ status: "pass", note });
const fail = (note) => ({ status: "fail", note });

// ---------------------------------------------------------------------------------------------------------------
// State kept on the results branch

const statePath = join(OUT, "state.json");
function readState() {
  try { return JSON.parse(readFileSync(statePath, "utf8")); } catch { return {}; }
}

// ---------------------------------------------------------------------------------------------------------------
// Supabase admin (only for: finding the [TEST] accounts, making their sign-in links, and reading test rows)

const admin = SB_KEY ? createClient(SB_URL, SB_KEY, { auth: { persistSession: false, autoRefreshToken: false } }) : null;

/** The allowlisted accounts that exist, are not suspended, carry a [TEST] name and are not superadmins. */
async function findAccounts() {
  if (!admin) throw new Error("No Supabase secret key: add SIM_SUPABASE_SECRET_KEY (docs/testing/live-sim.md)");
  const users = [];
  for (let page = 1; page <= 10; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(`listUsers: ${error.message}`);
    users.push(...data.users);
    if (data.users.length < 200) break;
  }
  const found = [];
  for (const a of ALLOWED_ACCOUNTS) {
    const u = users.find((x) => x.email?.toLowerCase() === a.email);
    if (!u) continue;
    const { data: p } = await admin.from("profiles").select("full_name, is_suspended").eq("id", u.id).maybeSingle();
    const { data: roles } = await admin.from("user_roles").select("role").eq("user_id", u.id);
    const r = (roles ?? []).map((x) => x.role);
    if (!p || !isTestName(p.full_name) || p.is_suspended || r.includes("superadmin")) continue;
    found.push({ ...a, id: u.id, name: p.full_name, roles: r });
  }
  return found;
}

/** Signs a browser context in through the site's own email-link route, with a link that is never emailed. */
async function signIn(browser, account) {
  if (!ALLOWED_ACCOUNTS.some((a) => a.email === account.email) || !isTestName(account.name)) throw new Error("not a test account");
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email: account.email });
  if (error) throw new Error(`generateLink: ${error.message}`);
  const hash = data?.properties?.hashed_token;
  if (!hash) throw new Error("no token in the generated link");
  const ctx = await browser.newContext({ timezoneId: "Asia/Kolkata", locale: "en-IN", viewport: { width: 1366, height: 900 } });
  ctx.setDefaultTimeout(30_000);
  const page = await ctx.newPage();
  await page.goto(`${SITE}/auth/confirm?token_hash=${encodeURIComponent(hash)}&type=email&next=/dashboard`, { waitUntil: "domcontentloaded" });
  if (!new URL(page.url()).pathname.startsWith("/dashboard")) {
    await ctx.close();
    throw new Error(`sign-in ended on ${new URL(page.url()).pathname}${new URL(page.url()).search.replace(/=[^&]+/g, "=…")}`);
  }
  return { ctx, page, account };
}

async function courseBySlug(slug) {
  const { data, error } = await admin.from("courses").select("id, slug, title, status").eq("slug", slug).maybeSingle();
  if (error || !data) throw new Error(`course ${slug} not found`);
  return data;
}

/** Lessons in learning order (module position, then lesson position). */
async function lessonsOf(courseId) {
  const { data: mods } = await admin.from("course_modules").select("id, position").eq("course_id", courseId);
  const { data: ls, error } = await admin.from("lessons").select("id, slug, kind, position, module_id").eq("course_id", courseId);
  if (error) throw new Error(error.message);
  const mpos = new Map((mods ?? []).map((m) => [m.id, m.position]));
  return (ls ?? []).sort((a, b) => (mpos.get(a.module_id) ?? 0) - (mpos.get(b.module_id) ?? 0) || a.position - b.position);
}

async function doneLessonIds(userId, courseId) {
  const { data } = await admin.from("lesson_progress").select("lesson_id, completed_at").eq("user_id", userId).eq("course_id", courseId);
  return new Set((data ?? []).filter((r) => r.completed_at).map((r) => r.lesson_id));
}

async function isEnrolled(userId, courseId) {
  const { data } = await admin.from("enrollments").select("course_id").eq("user_id", userId).eq("course_id", courseId).maybeSingle();
  return !!data;
}

async function simClass() {
  const course = await courseBySlug(TEST_COURSE);
  const { data } = await admin.from("live_sessions").select("id, starts_at, duration_minutes, status, recording_url")
    .eq("course_id", course.id).eq("title", CLASS_TITLE).order("created_at", { ascending: false }).limit(1);
  return { course, cls: data?.[0] ?? null };
}

// ---------------------------------------------------------------------------------------------------------------
// Page helpers

const BROKEN = /Application error|Internal Server Error|Something went wrong|This page couldn.t load/i;

/** Opens a path and checks it rendered for this person (no redirect to sign-in or forbidden, no error page). */
async function open(page, path, { expect } = {}) {
  const res = await page.goto(`${SITE}${path}`, { waitUntil: "load" });
  const status = res?.status() ?? 0;
  const where = new URL(page.url()).pathname;
  if (status >= 400) throw new Error(`${path}: HTTP ${status}`);
  if (where.startsWith("/login") || where.startsWith("/forbidden")) throw new Error(`${path}: sent to ${where}`);
  const read = () => page.locator("body").innerText({ timeout: 15_000 });
  let body = await read();
  // Pages stream their content in and can show it a moment after "load", so give the expected text 10 s to appear.
  for (const end = Date.now() + 10_000; expect && !expect.test(body) && !BROKEN.test(body) && Date.now() < end; body = await read())
    await page.waitForTimeout(250);
  if (BROKEN.test(body)) throw new Error(`${path}: error page`);
  if (expect && !expect.test(body)) throw new Error(`${path}: expected text not found (${expect.source})`);
  return body;
}

async function clickIfVisible(locator) {
  if (await locator.first().isVisible().catch(() => false)) { await locator.first().click(); return true; }
  return false;
}

/** Answers every quiz question with its first option and submits. Returns the score text. */
async function doQuiz(page) {
  const groups = page.locator('[role="radiogroup"], [role="group"][aria-label^="Question"]');
  // The quiz streams in after the lesson text, so wait for its first question before counting.
  await groups.first().waitFor({ timeout: 15_000 }).catch(() => {});
  const n = await groups.count();
  if (n === 0) return null;
  if (await page.getByText(/You scored/).isVisible().catch(() => false)) await clickIfVisible(page.getByRole("button", { name: /Retake/ }));
  for (let i = 0; i < n; i++) {
    const opt = groups.nth(i).locator('[role="radio"], [role="checkbox"]').first();
    if ((await opt.getAttribute("aria-checked")) !== "true") await opt.click();
  }
  await page.getByRole("button", { name: /Submit answers/ }).click();
  const score = page.getByText(/You scored \d+\/\d+/);
  await score.waitFor({ timeout: 30_000 });
  return (await score.innerText()).match(/You scored \d+\/\d+/)?.[0] ?? "scored";
}

/** Runs the Python runner on the visible tab and waits for the expected output. */
async function runCode(page) {
  const run = page.getByRole("button", { name: /^Run$/ }).first();
  await run.click();
  await page.getByText(STARTER_EXPECT).first().waitFor({ timeout: 150_000 });
}

async function askAda(page, message, from = "/dashboard") {
  const t0 = Date.now();
  const status = await page.request.get(`${SITE}/api/ada`).then((r) => r.json()).catch(() => ({}));
  const res = await page.request.post(`${SITE}/api/ada`, {
    data: { message, history: [], page: from },
    headers: { origin: SITE, "content-type": "application/json" },
    timeout: 60_000,
  });
  if (!res.ok()) throw new Error(`HTTP ${res.status()}`);
  const events = (await res.text()).split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return {}; } });
  const text = events.filter((e) => e.type === "delta").map((e) => e.text).join("");
  const err = events.find((e) => e.type === "error");
  if (err) throw new Error(`Ada error: ${err.message}`);
  if (text.trim().length < 20) throw new Error("empty answer");
  const tools = events.find((e) => e.type === "tools")?.used ?? [];
  return pass(`${status.llm ? "model" : "help articles only"}, ${text.length} chars in ${Date.now() - t0} ms${tools.length ? `, checked ${tools.join("+")}` : ""}${events.some((e) => e.type === "handoff") ? ", offered help desk" : ""}`);
}

// ---------------------------------------------------------------------------------------------------------------
// Steps

function makeSteps({ day, slot, state, sessions, learners }) {
  const instructor = sessions.find((s) => s.account.role === "instructor");
  const adminS = sessions.find((s) => s.account.role === "admin");

  const forLearners = async (name, fn) => {
    if (learners.length === 0) return step("student", name, () => skip("no test learner signed in"));
    for (const [i, s] of learners.entries()) await step(s.account.email.split("@")[0].replace(/^rushipanchal2\+/, ""), name, () => fn(s, i));
  };
  const asInstructor = (name, fn) => step("instructor", name, () => (instructor ? fn(instructor) : skip("test instructor not signed in")));
  const asAdmin = (name, fn) => step("admin", name, () => (adminS ? fn(adminS) : skip("test admin not signed in")));

  return {
    async health() {
      await step("site", "health", async () => {
        const r = await fetch(`${SITE}/api/health`);
        return r.ok ? pass(`HTTP ${r.status}`) : fail(`HTTP ${r.status}`);
      });
    },

    async site() {
      const ctx = await browserRef.newContext({ timezoneId: "Asia/Kolkata" });
      const page = await ctx.newPage();
      for (const [path, expect] of [["/", /course/i], ["/courses", /course/i], [`/courses/${FREE_COURSE}`, /LLM/], ["/news", null], ["/certificates", null]]) {
        await step("visitor", `open ${path}`, async () => { await open(page, path, { expect }); return pass(); });
      }
      await step("visitor", "test course kept off public pages", async () => {
        const body = await open(page, "/courses");
        return /\[TEST\]/.test(body) ? fail("a [TEST] course is listed on /courses") : pass();
      });
      await step("visitor", "dashboard needs sign-in", async () => {
        await page.goto(`${SITE}/dashboard`);
        return new URL(page.url()).pathname.startsWith("/login") ? pass() : fail(`ended on ${new URL(page.url()).pathname}`);
      });
      await ctx.close();
    },

    "sweep.visitor": async () => {
      const ctx = await browserRef.newContext({ timezoneId: "Asia/Kolkata" });
      await sweep("visitor", ctx, PAGES.visitor, { phone: true });
      await ctx.close();
    },
    "sweep.student": () => (learners[0] ? sweep("student", learners[0].ctx, PAGES.student, { phone: true }) : step("student", "page sweep", () => skip("no learner"))),
    "sweep.instructor": async () => {
      if (!instructor) return step("instructor", "page sweep", () => skip("no instructor"));
      const course = await courseBySlug(TEST_COURSE);
      const { data: ls } = await admin.from("lessons").select("id").eq("course_id", course.id).limit(1);
      const paths = PAGES.instructor.map((p) => p.replace("@course", `/instructor/courses/${course.id}`));
      if (ls?.[0]) paths.push(`/instructor/courses/${course.id}/lessons/${ls[0].id}`);
      return sweep("instructor", instructor.ctx, paths);
    },
    "sweep.admin": () => (adminS ? sweep("admin", adminS.ctx, PAGES.admin, { screenshots: false }) : step("admin", "page sweep", () => skip("no admin"))),

    "student.discussion": () => forLearners("post a [TEST] question in the [TEST] course", async ({ page, account }) => {
      const course = await courseBySlug(TEST_COURSE);
      if (!(await isEnrolled(account.id, course.id))) return skip("not enrolled in the [TEST] course");
      const title = `[TEST] Sim day ${day}: how do I run the class code at home?`;
      const body = await open(page, `/dashboard/courses/${TEST_COURSE}/discussion`);
      if (body.includes(title)) return skip("already posted today");
      await page.locator("#title").fill(title);
      await page.locator("#body").fill("[TEST] Automated question from the live simulation. Can I run the class starter code outside the class page?");
      await page.getByRole("button", { name: /Post question/ }).click();
      await page.waitForTimeout(3000);
      // The question list streams in after the form, so wait for the new title like other page checks do.
      const expect = new RegExp(title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
      const after = await open(page, `/dashboard/courses/${TEST_COURSE}/discussion`, { expect }).catch((e) => e.message);
      return after.includes(title) ? pass() : fail("question not listed after posting");
    }),

    "student.dashboard": () => forLearners("dashboard", async ({ page }) => { await open(page, "/dashboard"); await open(page, "/dashboard/certificates"); await open(page, "/profile"); return pass(); }),

    "student.enrollFree": () => forLearners("enroll in the free course", async ({ page, account }) => enroll(page, account, FREE_COURSE)),
    "student.enrollTest": () => forLearners("enroll in the [TEST] course", async ({ page, account }) => enroll(page, account, TEST_COURSE)),

    "student.readLesson": () => forLearners("open a lesson (read only)", async ({ page }) => {
      const course = await courseBySlug(FREE_COURSE);
      const [first] = await lessonsOf(course.id);
      await open(page, `/learn/${FREE_COURSE}/${first.slug}`);
      return pass(first.slug);
    }),

    "student.lessons": (n = 1) => forLearners(`complete ${n} lesson(s)`, async ({ page, account }) => {
      const course = await courseBySlug(FREE_COURSE);
      if (!(await isEnrolled(account.id, course.id))) {
        const r = await enroll(page, account, FREE_COURSE);
        if (r.status === "fail") return fail(`not enrolled: ${r.note}`);
      }
      const done = await doneLessonIds(account.id, course.id);
      const todo = (await lessonsOf(course.id)).filter((l) => !done.has(l.id) && l.kind !== "quiz").slice(0, n);
      if (todo.length === 0) return skip("no lessons left (quizzes run separately)");
      const notes = [];
      for (const l of todo) {
        const t0 = Date.now();
        await open(page, `/learn/${FREE_COURSE}/${l.slug}`);
        const btn = page.getByRole("button", { name: /Complete & continue|Mark complete/ });
        await btn.first().click();
        for (let i = 0; i < 15 && !(await doneLessonIds(account.id, course.id)).has(l.id); i++) await page.waitForTimeout(1000);
        if (!(await doneLessonIds(account.id, course.id)).has(l.id)) throw new Error(`${l.slug} not saved as complete`);
        notes.push(`${l.slug} ${Date.now() - t0} ms`);
      }
      return pass(notes.join(", "));
    }),

    "student.quiz": () => forLearners("take the next quiz", async ({ page, account }) => {
      const course = await courseBySlug(FREE_COURSE);
      const done = await doneLessonIds(account.id, course.id);
      const quiz = (await lessonsOf(course.id)).find((l) => l.kind === "quiz" && !done.has(l.id)) ?? (await lessonsOf(course.id)).find((l) => l.kind === "quiz");
      if (!quiz) return skip("no quiz in the free course");
      await open(page, `/learn/${FREE_COURSE}/${quiz.slug}`);
      const score = await doQuiz(page);
      return score ? pass(`${quiz.slug}: ${score}`) : fail(`${quiz.slug}: no questions shown`);
    }),

    "student.tutor": () => forLearners("ask the lesson tutor", async ({ page, account }) => {
      const course = await courseBySlug(FREE_COURSE);
      const lesson = (await lessonsOf(course.id)).find((l) => l.kind !== "quiz");
      await open(page, `/learn/${FREE_COURSE}/${lesson.slug}`);
      await clickIfVisible(page.getByRole("button", { name: /^Ask / }));
      const box = page.getByPlaceholder(/about this lesson/);
      if (!(await box.isVisible().catch(() => false))) return skip("tutor box not shown on this lesson");
      const panel = box.locator("xpath=ancestor::*[self::section or self::div][3]");
      const before = (await panel.innerText()).length;
      await box.fill("[TEST] In one or two sentences, what is the main idea of this lesson?");
      await box.press("Control+Enter");
      for (let i = 0; i < 60; i++) {
        await page.waitForTimeout(1000);
        if ((await panel.innerText()).length > before + 120) return pass(`answer after about ${i + 1} s`);
      }
      return fail("no answer within 60 s");
    }),

    "student.ada": (n = 1) => forLearners(`ask Ada ${n} question(s)`, async ({ page }, i) => {
      const notes = [];
      for (let k = 0; k < n; k++) notes.push((await askAda(page, adaQuestion(day, slot, i, k))).note);
      return pass(notes.join("; "));
    }),

    "student.help": () => forLearners("send a [TEST] help request", async ({ page }) => {
      const subject = `[TEST] Sim day ${day}: question about my learning`;
      const body0 = await open(page, "/dashboard/help");
      if (body0.includes(subject)) return skip("already sent today's request");
      await page.locator("#help-subject").fill(subject);
      await page.locator("#help-body").fill(
        `[TEST] Automated request from the 3-day live simulation (day ${day}, ${slot}). ` +
        "Please treat it as a test: I finished a few lessons of the free course and want to know which course to take next and how certificates work.");
      await page.getByRole("button", { name: /^Send$/ }).click();
      await page.getByText(subject).first().waitFor({ timeout: 20_000 }).catch(() => {});
      // The list streams in after the page loads, so wait for the request itself before saying it is missing.
      await page.goto(`${SITE}/dashboard/help`, { waitUntil: "load" });
      const listed = await page.getByText(subject).first().waitFor({ timeout: 20_000 }).then(() => true, () => false);
      return listed ? pass() : fail("request not listed after sending");
    }),

    "student.helpStatus": () => forLearners("check my help requests", async ({ page }) => {
      const body = await open(page, "/dashboard/help");
      const sent = (body.match(/\[TEST\] Sim day \d/g) ?? []).length;
      return pass(`${sent} sim request(s) listed`);
    }),

    "student.finishTest": () => forLearners("finish the [TEST] course", async ({ page, account }) => {
      const course = await courseBySlug(TEST_COURSE);
      if (!(await isEnrolled(account.id, course.id))) {
        const r = await enroll(page, account, TEST_COURSE);
        if (r.status === "fail") return fail(`not enrolled: ${r.note}`);
      }
      const notes = [];
      for (const l of await lessonsOf(course.id)) {
        if ((await doneLessonIds(account.id, course.id)).has(l.id)) { notes.push(`${l.slug} already done`); continue; }
        await open(page, `/learn/${TEST_COURSE}/${l.slug}`);
        if (l.kind === "quiz") {
          for (let attempt = 0; attempt < 4 && !(await doneLessonIds(account.id, course.id)).has(l.id); attempt++) {
            notes.push(`${l.slug} ${await doQuiz(page)}`);
            await page.waitForTimeout(1500);
          }
        } else {
          await page.getByRole("button", { name: /Complete & continue|Mark complete/ }).first().click();
          for (let i = 0; i < 15 && !(await doneLessonIds(account.id, course.id)).has(l.id); i++) await page.waitForTimeout(1000);
          notes.push(l.slug);
        }
      }
      const done = await doneLessonIds(account.id, course.id);
      const left = (await lessonsOf(course.id)).filter((l) => !done.has(l.id)).map((l) => l.slug);
      return left.length ? fail(`not complete: ${left.join(", ")} (${notes.join("; ")})`) : pass(notes.join("; "));
    }),

    "student.certificate": () => forLearners("get the [TEST] course certificate", async ({ page }) => {
      const body = await open(page, `/dashboard/courses/${TEST_COURSE}`);
      if (!(await clickIfVisible(page.getByRole("link", { name: /View certificate/ })))) {
        if (!(await clickIfVisible(page.getByRole("button", { name: /Get my certificate/ })))) {
          const why = body.match(/To get your certificate([\s\S]{0,200})/)?.[1] ?? "no certificate button";
          return fail(why);
        }
      }
      await page.waitForURL(/\/certificates\/[^/]+$/, { timeout: 30_000 });
      const code = new URL(page.url()).pathname.split("/").pop();
      const anon = await browserRef.newContext();
      const p2 = await anon.newPage();
      const pub = await open(p2, `/certificates/${code}`);
      await anon.close();
      return /\[TEST\]|Functional test course/i.test(pub) ? pass("public check page works") : fail("public check page missing the course");
    }),

    "student.classPage": () => forLearners("open the live class page", async ({ page, account }) => {
      const { course, cls } = await simClass();
      if (!cls) return skip("the sim class is not scheduled yet");
      if (!(await isEnrolled(account.id, course.id))) return skip("not enrolled in the [TEST] course yet");
      // Wait for the streamed class box: one of its four states, not just the first bytes.
      const body = await open(page, `/dashboard/courses/${TEST_COURSE}/live/${cls.id}`, { expect: /15 minutes before|Join now|Watch the recording|No recording yet|was cancelled/ });
      if (body.includes(SPEAKER_MARK)) return fail("SPEAKER NOTES SHOWN TO A LEARNER");
      if (body.includes(INSTRUCTOR_ONLY_TITLE)) return fail("INSTRUCTOR-ONLY MATERIAL SHOWN TO A LEARNER");
      const phase = classPhase(new Date(cls.starts_at), new Date(), cls.duration_minutes);
      const notes = [`phase ${phase}`, body.includes(LEARNER_MARK) ? "class notes shown" : "class notes missing"];
      if (phase === "before" && /Join now/.test(body) && Date.now() < new Date(cls.starts_at).getTime() - 15 * 60_000) return fail("join link shown more than 15 minutes early");
      if (phase === "before" && !/15 minutes before|Join now/.test(body)) return fail("join-link timing message missing");
      if (phase === "open") {
        if (!(await page.getByRole("link", { name: /Join now/ }).isVisible())) return fail("no Join now link during the class");
        notes.push("join link shown");
        if (MODE === "full") {
          await page.getByRole("tab", { name: /Try the code/ }).click();
          const t0 = Date.now();
          await runCode(page);
          notes.push(`code ran in ${Date.now() - t0} ms`);
        }
      }
      if (phase === "after") notes.push(/Watch the recording/.test(body) ? "recording shown" : "no recording yet");
      return body.includes(LEARNER_MARK) ? pass(notes.join(", ")) : fail(notes.join(", "));
    }),

    "instructor.home": () => asInstructor("instructor pages", async ({ page }) => {
      await open(page, "/instructor");
      const course = await courseBySlug(TEST_COURSE);
      for (const tab of ["", "/learners", "/live", "/grading"]) await open(page, `/instructor/courses/${course.id}${tab}`);
      return pass();
    }),

    "instructor.ensureClass": () => asInstructor("schedule the day-2 class", async ({ page }) => {
      const { course, cls } = await simClass();
      if (cls) return pass(`already scheduled for ${istParts(new Date(cls.starts_at)).day}`);
      if (MODE !== "full") return skip("smoke mode");
      await open(page, `/instructor/courses/${course.id}/live`);
      await page.locator("#title").fill(CLASS_TITLE);
      await page.locator("#topic").fill("[TEST] Prompt evaluation in practice");
      await page.locator("#starts_at").fill(classFormTime(state.startDay));
      await page.locator("#duration_minutes").fill(String(CLASS_MINUTES));
      await page.locator("#provider").selectOption("jitsi");
      await page.locator("#join_url").fill(PLACEHOLDER_JOIN_URL);
      await page.locator("#description").fill("[TEST] Simulated class: 1. warm-up, 2. live code, 3. questions.");
      await page.getByRole("button", { name: /^Schedule$/ }).click();
      for (let i = 0; i < 20; i++) {
        await page.waitForTimeout(1000);
        const { cls: made } = await simClass();
        if (made) {
          const off = Math.abs(new Date(made.starts_at).getTime() - classStart(state.startDay).getTime());
          return off < 60_000 ? pass(`scheduled for ${made.starts_at}`) : fail(`saved with the wrong time ${made.starts_at}`);
        }
      }
      return fail("class not saved");
    }),

    "instructor.classPlan": () => asInstructor("write the class plan", async ({ page }) => {
      const { course, cls } = await simClass();
      if (!cls) return skip("no sim class yet");
      await open(page, `/instructor/courses/${course.id}/live/${cls.id}`);
      await page.locator("#speaker_notes_md").fill(`${SPEAKER_MARK}: [TEST] open with the eval story, then live code, keep 10 minutes for questions.`);
      await page.locator("#learner_notes_md").fill(`${LEARNER_MARK}: [TEST] Read the Python tutorial before class and bring one question.`);
      await page.locator("#starter_code").fill(STARTER_CODE);
      await page.getByRole("button", { name: /Save class plan/ }).click();
      await page.waitForTimeout(3000);
      const { data: mats } = await admin.from("live_session_materials").select("title").eq("session_id", cls.id);
      const have = new Set((mats ?? []).map((m) => m.title));
      for (const [title, url, audience] of [[LEARNER_MATERIAL_TITLE, "https://docs.python.org/3/tutorial/", "learners"], [INSTRUCTOR_ONLY_TITLE, "https://docs.python.org/3/library/", "instructor"]]) {
        if (have.has(title)) continue;
        const form = page.locator("form").filter({ has: page.locator('input[name="url"]') }).first();
        await form.locator('input[name="url"]').fill(url);
        await form.locator('input[name="title"]').fill(title);
        await form.locator('select[name="kind"]').selectOption("link");
        await form.locator('select[name="audience"]').selectOption(audience);
        await form.getByRole("button", { name: /Add link/ }).click();
        await page.waitForTimeout(3000);
      }
      const { data: row } = await admin.from("live_sessions").select("speaker_notes_md, learner_notes_md, starter_code").eq("id", cls.id).single();
      const { data: mats2 } = await admin.from("live_session_materials").select("title").eq("session_id", cls.id);
      const problems = [];
      if (!row?.speaker_notes_md?.includes(SPEAKER_MARK)) problems.push("speaker notes not saved");
      if (!row?.learner_notes_md?.includes(LEARNER_MARK)) problems.push("class notes not saved");
      if (row?.starter_code !== STARTER_CODE) problems.push("starter code not saved");
      if ((mats2 ?? []).length < 2) problems.push(`${(mats2 ?? []).length} of 2 materials saved`);
      return problems.length ? fail(problems.join(", ")) : pass("notes, code and 2 materials saved");
    }),

    "instructor.classCheck": () => asInstructor("check the class plan page", async ({ page }) => {
      const { course, cls } = await simClass();
      if (!cls) return skip("no sim class yet");
      const title = new RegExp(LEARNER_MATERIAL_TITLE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
      const body = await open(page, `/instructor/courses/${course.id}/live/${cls.id}`).then(async () => {
        // The materials list streams in after the header, so give it the same 10 s as other pages.
        for (let end = Date.now() + 10_000; Date.now() < end; await page.waitForTimeout(250)) {
          const text = await page.locator("body").innerText();
          if (title.test(text)) return text;
        }
        return page.locator("body").innerText();
      });
      return title.test(body) ? pass() : fail("materials not listed");
    }),

    "instructor.teach": () => asInstructor("teach the live class", async ({ page }) => {
      const { course, cls } = await simClass();
      if (!cls) return fail("no sim class to teach");
      const phase = classPhase(new Date(cls.starts_at), new Date(), cls.duration_minutes);
      let body = await open(page, `/instructor/courses/${course.id}/live/${cls.id}/teach`);
      // The console streams in after the header, so give it the same 10 s as other pages before calling it missing.
      for (let end = Date.now() + 10_000; !body.includes(SPEAKER_MARK) && Date.now() < end; await page.waitForTimeout(250)) {
        body = await page.locator("body").innerText();
      }
      const notes = [`phase ${phase}`];
      if (!body.includes(SPEAKER_MARK)) {
        const seen = /No speaker notes/.test(body) ? "page says no speaker notes" : /not found|404/i.test(body) ? "page not found" : "notes not on the page";
        return fail(`speaker notes missing on the teaching console (${seen})`);
      }
      notes.push("speaker notes shown");
      await page.getByRole("tab", { name: /Live code/ }).click();
      const t0 = Date.now();
      await runCode(page);
      notes.push(`code ran in ${Date.now() - t0} ms`);
      if (phase !== "open") notes.push("run was outside class time");
      return pass(notes.join(", "));
    }),

    "instructor.recording": () => asInstructor("save the class recording link", async ({ page }) => {
      const { course, cls } = await simClass();
      if (!cls) return skip("no sim class");
      if (cls.recording_url) return pass("already saved");
      await open(page, `/instructor/courses/${course.id}/live`);
      await page.locator(`#rec-${cls.id}`).fill(PLACEHOLDER_RECORDING_URL);
      await page.locator("form").filter({ has: page.locator(`#rec-${cls.id}`) }).getByRole("button", { name: /Save recording/ }).click();
      for (let i = 0; i < 15; i++) {
        await page.waitForTimeout(1000);
        if ((await simClass()).cls?.recording_url) return pass();
      }
      return fail("recording link not saved");
    }),

    "admin.pages": () => asAdmin("admin pages load", async ({ page }) => {
      const slow = [];
      for (const p of ["/admin", "/admin/approvals", "/admin/team", "/admin/help", "/admin/sessions", "/admin/week", "/admin/learning", "/admin/courses"]) {
        const t0 = Date.now();
        await open(page, p);
        const ms = Date.now() - t0;
        if (ms > 4000) slow.push(`${p} ${ms} ms`);
      }
      return pass(slow.length ? `slow: ${slow.join(", ")}` : "8 pages");
    }),

    async guards() {
      await forLearners("learner kept out of /admin and /instructor", async ({ page }) => {
        for (const p of ["/admin", "/instructor"]) {
          await page.goto(`${SITE}${p}`);
          // The guard can redirect after the first bytes arrive, so give it up to 10 s before calling it a leak.
          const kept = () => page.waitForURL(/\/forbidden|\/login/, { timeout: 10000 }).then(() => true, () => false);
          const blocked = /forbidden|don.t have access|not allowed/i;
          if (!(await kept()) && !blocked.test(await page.locator("body").innerText())) {
            const heading = (await page.locator("h1").first().innerText().catch(() => "")).slice(0, 60);
            return fail(`${p} opened for a learner (still at ${new URL(page.url()).pathname}${heading ? `, heading "${heading}"` : ""})`);
          }
        }
        return pass();
      });
      await asInstructor("instructor kept out of /admin", async ({ page }) => {
        await page.goto(`${SITE}/admin`);
        const body = await page.locator("body").innerText();
        return new URL(page.url()).pathname.startsWith("/forbidden") || /forbidden|don.t have access|not allowed/i.test(body) ? pass() : fail("/admin opened for an instructor");
      });
    },

    async agents() {
      await step("agents", "agent team check", async () => {
        if (!DB_URL) return skip("no read-only database login for agent checks; reviewed by hand each day");
        const { default: pg } = await import("pg");
        const db = new pg.Client({ connectionString: DB_URL, ssl: { rejectUnauthorized: false }, statement_timeout: 15_000 });
        await db.connect();
        const notes = [];
        const q = async (label, sql) => {
          try { notes.push(`${label}: ${JSON.stringify((await db.query(sql)).rows[0])}`); } catch (e) { notes.push(`${label}: not readable (${e.code ?? e.message})`); }
        };
        try {
          await db.query("set transaction read only").catch(() => {});
          await q("agents", "select count(*) filter (where enabled) on_, count(*) filter (where consecutive_failures > 0) failing, count(*) filter (where stopped_at is not null) stopped, count(*) filter (where last_run_at > now() - interval '26 hours') ran_26h from ops.agents");
          await q("runs 6h", "select count(*) runs, count(*) filter (where ok is false) failed from ops.agent_runs where started_at > now() - interval '6 hours'");
          await q("llm today", "select coalesce(sum(s.calls),0) calls, (select sum(daily_calls) from ops.llm_budgets) budget from ops.llm_spend s where s.day = (now() at time zone 'utc')::date");
          await q("health", "select count(*) filter (where not ok) failing from ops.health_checks");
        } finally { await db.end(); }
        return pass(notes.join("; "));
      });
    },

    async final() {
      await step("system", "simulation finished", async () => pass(`ran ${state.runs?.length ?? 0} earlier runs since ${state.startDay}`));
      state.finished = true;
    },
  };

  /** Opens each path as this person and records speed, console errors, phone layout and a page title. */
  async function sweep(who, ctx, paths, { phone = false } = {}) {
    const page = await ctx.newPage();
    const consoleErrors = [];
    page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
    const summary = { ok: 0, slow: 0, bad: 0 };
    for (const path of paths) {
      const label = path.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ":id");
      consoleErrors.length = 0;
      const t0 = Date.now();
      try {
        if (/\.(txt|xml)$/.test(path) || path === "/login") {
          // Files, and the sign-in page (open() treats a landing on /login as a failed sign-in), are fetched as-is.
          const r = await page.request.get(`${SITE}${path}`);
          if (!r.ok()) throw new Error(`HTTP ${r.status()}`);
        } else {
          await open(page, path);
          await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
          const ms = Date.now() - t0;
          if (ms > 3000) { summary.slow++; finding(who, label, "slow", `${ms} ms to load`); }
          if (consoleErrors.length) finding(who, label, "console", consoleErrors.slice(0, 2).join(" / "));
          const title = await page.title();
          if (!title || /^AI Academy$/i.test(title.trim())) finding(who, label, "notitle", `title "${title}"`);
          if (who === "visitor" && /\[TEST\]/.test(await page.locator("body").innerText())) finding(who, label, "leak", "a [TEST] item shows on a public page");
          if (phone) {
            await page.setViewportSize({ width: 390, height: 844 });
            await page.waitForTimeout(300);
            const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
            if (wide > 4) finding(who, label, "overflow", `${wide}px wider than a 390px phone screen`);
            await page.setViewportSize({ width: 1366, height: 900 });
          }
        }
        summary.ok++;
      } catch (e) {
        summary.bad++;
        finding(who, label, "error", e.message);
      }
    }
    await page.close();
    return step(who, `page sweep (${paths.length} pages)`, () =>
      summary.bad ? fail(`${summary.bad} page(s) broken, ${summary.slow} slow`) : pass(`${summary.ok} pages ok, ${summary.slow} slow`));
  }

  async function enroll(page, account, slug) {
    const course = await courseBySlug(slug);
    if (await isEnrolled(account.id, course.id)) return pass("already enrolled");
    await open(page, `/courses/${slug}`);
    // The page streams in, and on wide screens the same button can sit in a hidden block: wait for a visible one.
    const btn = page.getByRole("button", { name: /Enroll for free|Enroll free/ }).filter({ visible: true }).first();
    if (!(await btn.waitFor({ timeout: 15000 }).then(() => true, () => false))) return fail("no free enroll button");
    await btn.click();
    for (let i = 0; i < 15; i++) {
      await page.waitForTimeout(1000);
      if (await isEnrolled(account.id, course.id)) return pass();
    }
    return fail("enrollment not saved");
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Main

let browserRef;
async function main() {
  mkdirSync(OUT, { recursive: true });
  const state = readState();
  const now = new Date();
  const startedAt = Date.now();
  // Day 1 is the day of the first full run that signs a [TEST] user in. Runs before that (no key yet, or no accounts)
  // don't use up the three days: until then each full run starts day 1 again, with the morning plan.
  const fresh = MODE === "full" && !state.signedIn;
  if (fresh) state.startDay = istParts(now).day;
  const startDay = state.startDay ?? istParts(now).day;
  const day = Number(args.day) || simDay(startDay, now);
  const slot = args.slot || (fresh ? "morning" : slotFor(now));
  const run = { mode: MODE, day, slot, startedIst: `${istParts(now).day} ${String(istParts(now).hour).padStart(2, "0")}:${String(istParts(now).minute).padStart(2, "0")}`, commit: process.env.GITHUB_SHA, results };

  if (!slot) {
    console.log("No run at this hour (00:00 to 07:00 IST). Nothing to do.");
    return;
  }

  if (MODE === "full" && (state.finished || day > SIM_DAYS)) {
    console.log(`Simulation finished (started ${startDay}). Nothing to do.`);
    return;
  }

  // The academy's clock and GitHub's own schedule can both start a slot; the second start does nothing.
  if (MODE === "full" && !fresh && !args.slot && state.runs?.some((r) => r.day === day && r.slot === slot)) {
    console.log(`Day ${day} ${slot} already ran. Nothing to do.`);
    return;
  }

  // A full run without the key can sign nobody in. Stop red, and before it uses up a slot of the three days.
  if (MODE === "full" && !SB_KEY) throw new Error("No Supabase secret key: add SIM_SUPABASE_SECRET_KEY (docs/testing/live-sim.md)");

  const sessions = [];
  let crashed = null;
  try {
    browserRef = await chromium.launch();
    let accounts = [];
    await step("system", "find [TEST] accounts", async () => {
      accounts = await findAccounts();
      return accounts.length ? pass(accounts.map((a) => `${a.role}:${a.email.split("@")[0].replace(/^rushipanchal2\+/, "")}`).join(", ")) : fail("no [TEST] accounts found");
    });
    for (const a of accounts) {
      await step(a.role, `sign in ${a.email.split("@")[0].replace(/^rushipanchal2\+/, "")}`, async () => { sessions.push(await signIn(browserRef, a)); return pass(); });
    }
    if (MODE === "full" && sessions.length) state.signedIn = true;
    const learners = sessions.filter((s) => s.account.role === "student");
    const steps = makeSteps({ day, slot, state: { ...state, startDay }, sessions, learners });
    for (const s of stepsFor(day, slot, MODE)) {
      const { actor, action, arg } = parseStep(s);
      const key = actor === "system" ? action : `${actor}.${action}`;
      const fn = steps[key];
      if (!fn) { await step(actor, s, () => fail("unknown step")); continue; }
      await fn(arg);
    }
    if (steps.final && stepsFor(day, slot, MODE).includes("final")) state.finished = true;
  } catch (e) {
    // Keep what ran so far and say where it stopped, so a crash still leaves a result to read.
    crashed = e;
    results.push({ actor: "system", step: "run stopped early", status: "fail", ms: Date.now() - startedAt, note: redact(e?.stack ?? e) });
  } finally {
    for (const s of sessions) {
      await s.page.goto(`${SITE}/auth/signout`).catch(() => {});
      await s.ctx.close().catch(() => {});
    }
    await browserRef?.close().catch(() => {});
  }

  run.ms = Date.now() - startedAt;
  const dir = join(OUT, MODE === "smoke" ? "smoke" : `day-${day}`);
  mkdirSync(dir, { recursive: true });
  const stamp = run.startedIst.replace(/[: ]/g, "-");
  run.findings = findings;
  writeFileSync(join(dir, `${stamp}-${slot}.json`), JSON.stringify(run, null, 2));
  const md = runMarkdown(run);
  const log = join(OUT, MODE === "smoke" ? "smoke/log.md" : "log.md");
  // Create the log with its heading only if it is new ("wx" fails when it exists), then append, with no check-then-write gap.
  try {
    writeFileSync(log, `# AI Academy live simulation log\n\nNewest runs at the bottom. Details per run in the day folders.\n\n`, { flag: "wx" });
  } catch (e) {
    if (e.code !== "EEXIST") throw e;
  }
  appendFileSync(log, `${md}\n`);
  if (MODE === "full") {
    state.runs = [...(state.runs ?? []), { day, slot, at: run.startedIst, pass: results.filter((r) => r.status === "pass").length, fail: results.filter((r) => r.status === "fail").length }];
    writeFileSync(statePath, JSON.stringify(state, null, 2));
  }
  writeFileSync(join(OUT, "last-run.md"), md);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
  if (!process.env.GITHUB_ACTIONS) console.log(md); // in Actions the step summary and the results comment show it
  if (crashed) process.exitCode = 1;
}

main().catch((e) => {
  console.error(redact(e?.stack ?? e));
  process.exit(1);
});
