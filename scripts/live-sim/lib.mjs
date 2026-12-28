// Pure helpers for the 3-day live simulation (no network). Tested by sim.test.mjs.

export const IST_OFFSET_MIN = 330;
export const SIM_DAYS = 3;

/** The accounts the simulation may sign in as. Only these, and only while their site name starts with "[TEST]". */
export const ALLOWED_ACCOUNTS = [
  { email: "rushipanchal2+aa-student@gmail.com", role: "student" },
  { email: "rushipanchal2+aa-instructor@gmail.com", role: "instructor" },
  { email: "rushipanchal2+aa-admin@gmail.com", role: "admin" },
  // Extra learners, used only once they exist on the site with a [TEST] name.
  ...[1, 2, 3, 4, 5].map((n) => ({ email: `student${n}@shipaiacademy.com`, role: "student" })),
];

export const FREE_COURSE = "intro-to-llm-engineering";
export const TEST_COURSE = "test-functional-course";
export const CLASS_TITLE = "[TEST] Sim live class";
/** Day 2 class: 19:15 IST, 90 minutes. */
export const CLASS_START_IST = { hour: 19, minute: 15 };
export const CLASS_MINUTES = 90;
export const STARTER_CODE = 'nums = [6, 7]\nprint("sim", nums[0] * nums[1])';
export const STARTER_EXPECT = "sim 42";
export const PLACEHOLDER_JOIN_URL = "https://meet.jit.si/ai-academy-test-sim-class";
export const PLACEHOLDER_RECORDING_URL = "https://example.com/ai-academy-test-sim-recording";

/** Whether a site name marks a test account. */
export function isTestName(name) {
  return typeof name === "string" && /^\[test\]/i.test(name.trim());
}

/** IST calendar date (YYYY-MM-DD) and hour for a Date. */
export function istParts(date = new Date()) {
  const t = new Date(date.getTime() + IST_OFFSET_MIN * 60_000);
  return { day: t.toISOString().slice(0, 10), hour: t.getUTCHours(), minute: t.getUTCMinutes() };
}

/** Whole IST days from startDay to day (both YYYY-MM-DD). */
export function daysBetween(startDay, day) {
  return Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${startDay}T00:00:00Z`)) / 86_400_000);
}

/** Simulation day number, 1-based. Above SIM_DAYS means the simulation is over. */
export function simDay(startDay, now = new Date()) {
  return daysBetween(startDay, istParts(now).day) + 1;
}

/** Which of the four daily runs this is, from the IST hour. null at night (00:00 to 07:00 IST): a late GitHub schedule
 *  that fires after midnight must not take the next day's morning run, as one did at 00:06 IST on Dec 28. */
export function slotFor(now = new Date()) {
  const { hour } = istParts(now);
  if (hour < 7) return null;
  if (hour < 11) return "morning";
  if (hour < 17) return "midday";
  if (hour < 21) return "class";
  return "evening";
}

/** UTC Date of the day-2 class, given the simulation's start day. */
export function classStart(startDay) {
  const d = new Date(`${startDay}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  d.setUTCHours(CLASS_START_IST.hour, CLASS_START_IST.minute - IST_OFFSET_MIN, 0, 0);
  return d;
}

/** The class as the instructor's form wants it: local time "YYYY-MM-DDTHH:mm" in IST, plus the form's time zone. */
export function classFormTime(startDay) {
  const ist = new Date(classStart(startDay).getTime() + IST_OFFSET_MIN * 60_000);
  return ist.toISOString().slice(0, 16);
}

/** Where now sits against the class: "before" (more than 15 min to go), "open" (join window), "after". */
export function classPhase(start, now = new Date(), minutes = CLASS_MINUTES) {
  const t = now.getTime();
  if (t < start.getTime() - 15 * 60_000) return "before";
  if (t <= start.getTime() + minutes * 60_000) return "open";
  return "after";
}

/**
 * What each run does. Steps run for every learner (student.*), the instructor (instructor.*) or the admin
 * (admin.*); the rest run once. "agents" and "health" run in every slot.
 */
export const PLAN = {
  1: {
    morning: ["site", "sweep.visitor", "student.dashboard", "student.enrollFree", "student.lessons:2", "student.ada:2", "instructor.home", "admin.pages"],
    midday: ["site", "student.lessons:2", "student.quiz", "student.tutor", "student.help", "student.ada:1", "sweep.student"],
    class: ["instructor.ensureClass", "instructor.classPlan", "student.enrollTest", "student.classPage", "instructor.home"],
    evening: ["student.lessons:1", "student.ada:1", "student.helpStatus", "sweep.instructor", "sweep.admin", "guards"],
  },
  2: {
    morning: ["site", "instructor.ensureClass", "instructor.classPlan", "student.lessons:2", "student.ada:1", "admin.pages"],
    midday: ["student.enrollTest", "student.help", "student.quiz", "student.classPage", "instructor.classCheck"],
    class: ["instructor.ensureClass", "instructor.teach", "student.classPage", "student.ada:1"],
    evening: ["instructor.recording", "student.classPage", "student.discussion", "student.helpStatus", "admin.pages"],
  },
  3: {
    morning: ["site", "student.enrollTest", "student.finishTest", "student.certificate"],
    midday: ["student.help", "student.lessons:2", "student.quiz", "student.ada:2"],
    class: ["guards", "sweep.visitor", "sweep.student", "sweep.instructor", "sweep.admin"],
    evening: ["student.helpStatus", "student.ada:1", "admin.pages", "final"],
  },
};

/** Smoke mode (pull requests and first checks): signs in and reads pages, never submits, never calls the model. */
export const SMOKE_PLAN = ["site", "sweep.visitor", "sweep.student", "sweep.instructor", "sweep.admin", "student.dashboard", "student.readLesson", "student.classPage", "instructor.home", "instructor.classCheck", "admin.pages", "guards"];

export function stepsFor(day, slot, mode = "full") {
  const base = mode === "smoke" ? SMOKE_PLAN : PLAN[day]?.[slot] ?? [];
  return ["health", ...base, "agents"];
}

/** "student.lessons:2" -> { actor: "student", action: "lessons", arg: 2 } */
export function parseStep(s) {
  const [head, arg] = s.split(":");
  const [actor, action] = head.includes(".") ? head.split(".") : ["system", head];
  if (actor === "sweep") return { actor: "system", action: `sweep.${action}`, arg: undefined };
  return { actor, action, arg: arg === undefined ? undefined : Number(arg) };
}

/** Every page each kind of user can open, swept for errors, speed, console errors and phone layout. */
export const PAGES = {
  visitor: ["/", "/courses", "/courses/intro-to-llm-engineering", "/courses/shipping-rag-to-production", "/courses/agentic-system-design",
    "/news", "/certificates", "/careers", "/contact", "/newsletter", "/privacy", "/terms", "/refunds", "/login",
    "/robots.txt", "/sitemap.xml"],
  // /affiliate is left out: it needs the affiliate role, and learners are rightly sent to /forbidden.
  student: ["/dashboard", "/dashboard/certificates", "/dashboard/help", "/dashboard/orders", "/dashboard/sessions", "/profile",
    "/learn/intro-to-llm-engineering", "/dashboard/courses/intro-to-llm-engineering",
    "/dashboard/courses/intro-to-llm-engineering/discussion", "/checkout/shipping-rag-to-production"],
  instructor: ["/instructor", "@course", "@course/details", "@course/assignments", "@course/exams", "@course/learners",
    "@course/grading", "@course/live"],
  admin: ["/admin", "/admin/approvals", "/admin/audit", "/admin/billing", "/admin/content", "/admin/content/brand",
    "/admin/content/research", "/admin/content/sources", "/admin/content/videos", "/admin/courses", "/admin/discussions",
    "/admin/help", "/admin/inbox", "/admin/learning", "/admin/memory", "/admin/plan", "/admin/referrals", "/admin/reviews",
    "/admin/sessions", "/admin/team", "/admin/users", "/admin/week"],
};

/** Suggested enhancement for a finding the sweep records, so every result says what to improve. */
export function enhancementFor(kind) {
  return {
    slow: "Load faster: stream the slow part behind a loading state, cache read-only data, or trim database round trips",
    console: "Fix the browser console errors on this page (they often hide broken widgets)",
    overflow: "Fix the phone layout: something is wider than the screen and makes the page scroll sideways",
    notitle: "Give the page its own title so tabs, bookmarks and search results say what it is",
    error: "Fix the error: the page did not render for this user",
    leak: "Stop showing [TEST] items on public pages, or unpublish the [TEST] course, now that search engines can index the site",
  }[kind] ?? "Look into this finding";
}

/** Questions the learners ask Ada, picked by day, slot and learner so each run asks something different. */
export const ADA_QUESTIONS = [
  "How do I get a certificate for a course?",
  "What is the difference between self-paced and the live cohort?",
  "Where do I see my progress in the free course?",
  "Can you explain what a context window is in simple words?",
  "How do I join a live class and when does the link appear?",
  "What happened to the help request I sent?",
  "Which course should I take after the free intro course?",
  "How is my quiz score calculated and can I retake it?",
];

export function adaQuestion(day, slot, learnerIndex, n) {
  const slots = ["morning", "midday", "class", "evening"];
  const i = (day * 7 + slots.indexOf(slot) * 3 + learnerIndex * 2 + n) % ADA_QUESTIONS.length;
  return ADA_QUESTIONS[i];
}

/** Keeps anything token-like out of results, which are public in the repository. */
export function redact(text) {
  return String(text ?? "")
    .replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, "[jwt]")
    .replace(/(token_hash|access_token|refresh_token|code)=[^&\s"]+/gi, "$1=[hidden]")
    .replace(/sb_(secret|publishable)_[\w-]+/g, "[key]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);
}

/** Markdown summary of one run's results. */
export function runMarkdown(run) {
  const counts = { pass: 0, fail: 0, skip: 0 };
  for (const r of run.results) counts[r.status] = (counts[r.status] ?? 0) + 1;
  const lines = [
    `### Day ${run.day} · ${run.slot} · ${run.startedIst} IST${run.mode === "smoke" ? " (smoke)" : ""}`,
    "",
    `${counts.pass} passed, ${counts.fail} failed, ${counts.skip} skipped, in ${Math.round(run.ms / 1000)} s. Commit ${run.commit?.slice(0, 7) ?? "?"}.`,
    "",
    "| Who | Step | Result | Time | Note |",
    "|---|---|---|---|---|",
    ...run.results.map((r) => `| ${r.actor} | ${r.step} | ${r.status === "fail" ? "**fail**" : r.status} | ${r.ms ?? ""} ms | ${(r.note ?? "").replaceAll("|", "/")} |`),
    "",
  ];
  if (run.findings?.length) {
    lines.push("Findings and the enhancement each one calls for:", "", "| Who | Where | Finding | Enhancement |", "|---|---|---|---|");
    for (const f of run.findings) lines.push(`| ${f.who} | ${f.where} | ${f.kind}: ${(f.detail ?? "").replaceAll("|", "/")} | ${f.enhancement} |`);
    lines.push("");
  }
  return lines.join("\n");
}
