import { describe, expect, it } from "vitest";
import { agentForJob } from "@academy/shared/agents";
import type { LlmOptions } from "../src/llm.js";
import type { ClaimedTask, TaskContext } from "../src/agents/runtime.js";
import type { R4Deps } from "../src/agents/r4.js";
import { academicsAgents } from "../src/agents/academics/index.js";
import { fitInput, outwardFields, type Outline } from "../src/agents/academics/contracts.js";
import { checklistLines, onboarding, readiness } from "../src/agents/academics/readiness.js";
import { gradingHandler } from "../src/agents/academics/grading-assistant.js";
import { assessmentHandler, questionSections, reviewSection, validQuestions } from "../src/agents/academics/assessment-designer.js";
import { curriculumHandler } from "../src/agents/academics/curriculum-reviewer.js";
import { instructorHandler } from "../src/agents/academics/instructor-success.js";
import { admissionsHandler, beginnerPick, RULE_NOTE, safeNote } from "../src/agents/academics/admissions-advisor.js";

const EMPTY: TaskContext = { chain: [], memory: [] };
const task = (type: string, input: Record<string, unknown>): ClaimedTask => ({ id: 9, type, input, attempts: 1, parent_id: null, root_id: 9 });
const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

type Hub = LlmOptions & { requests: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] };
/** A model endpoint that answers with the given replies in order and records each request (no network). */
function hub(...replies: unknown[]): Hub {
  const requests: Hub["requests"] = [];
  let i = 0;
  const fetchImpl = (async (url: string, init: { body: string; headers: Record<string, string> }) => {
    requests.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    const r = replies[Math.min(i++, replies.length - 1)];
    return new Response(JSON.stringify({ model: "groq/gpt-oss-120b", choices: [{ message: { content: typeof r === "string" ? r : JSON.stringify(r) } }] }), { status: 200 });
  }) as unknown as typeof fetch;
  return {
    baseUrl: "https://api.cloudflare.com/client/v4/accounts/acc/ai/v1", model: "hub-json", apiKey: "cf-token", timeoutMs: 1000,
    gateway: "llm-hub", privateGateway: "llm-hub-private", fetchImpl, requests,
  };
}
const deps = (llm: LlmOptions | null): R4Deps => ({
  llm, siteUrl: "https://ai-academy-prod.vercel.app", images: null, youtube: null, instagram: null,
  fetchImpl: fetch, now: () => new Date("2026-12-24T06:00:00Z"), log: () => {},
});
/** The handler an agent spec makes with this hub (throws if it waits). */
function handlerOf(agent: string, llm: LlmOptions | null) {
  const h = academicsAgents.find((a) => a.agent === agent)!.make(deps(llm));
  if (typeof h === "string") throw new Error(h);
  return h;
}
const userText = (h: Hub, n = 0) => JSON.parse(String((h.requests[n]!.body.messages as { content: string }[])[1]!.content));
const expectOutward = (input: Record<string, unknown>) => {
  expect(outwardFields.safeParse(input).success).toBe(true);
  expect(new TextEncoder().encode(JSON.stringify(input)).length).toBeLessThan(32_000);
  expect(JSON.stringify(input)).not.toMatch(/@[a-z]+\.[a-z]/i);
};

const OUTLINE: Outline = {
  level: "beginner", price_paise: 0, description_length: 80, outcomes: ["Embed text", "Retrieve chunks"], outcome_count: 2,
  exam_count: 0, module_count: 2, lesson_total: 3, lessons_empty: 1, quizzes_with_questions: 0,
  modules: [
    { title: "Embeddings", lesson_count: 2, lessons: [
      { title: "What embeddings are", kind: "article", duration_minutes: 5, has_content: true, quiz_questions: 0 },
      { title: "Making embeddings", kind: "video", duration_minutes: 8, has_content: false, quiz_questions: 0 },
    ] },
    { title: "Retrieval", lesson_count: 1, lessons: [{ title: "Vector search", kind: "article", duration_minutes: 5, has_content: true, quiz_questions: 0 }] },
  ],
};
const READY: Outline = {
  ...OUTLINE, description_length: 450, outcomes: ["a", "b", "c"], outcome_count: 3, lessons_empty: 0, quizzes_with_questions: 1,
  modules: OUTLINE.modules.map((m) => ({ ...m, lesson_count: 2 })),
};

describe("academics agents", () => {
  it("are listed with the job names the run history knows", () => {
    expect(academicsAgents.map((a) => a.agent)).toEqual(["assessment-designer", "curriculum-reviewer", "instructor-success", "grading-assistant", "admissions-advisor"]);
    for (const a of academicsAgents) expect(agentForJob(a.job)?.agent).toBe(a.agent);
  });

  it("wait without their model route; people's own words never leave the private route", () => {
    const noPrivate = { ...hub(), privateGateway: undefined };
    expect(academicsAgents.find((a) => a.agent === "grading-assistant")!.make(deps(noPrivate))).toMatch(/hub-private/);
    expect(academicsAgents.find((a) => a.agent === "admissions-advisor")!.make(deps(noPrivate))).toMatch(/hub-private/);
    expect(academicsAgents.find((a) => a.agent === "assessment-designer")!.make(deps(null))).toMatch(/hub-json/);
    expect(academicsAgents.find((a) => a.agent === "curriculum-reviewer")!.make(deps(null))).toMatch(/hub-long/);
    // The checklist never needs a model: Instructor success runs with a fixed opening line.
    expect(typeof academicsAgents.find((a) => a.agent === "instructor-success")!.make(deps(null))).toBe("function");
  });
});

describe("readiness rubric", () => {
  it("is fixed code: the same outline gives the same checklist", () => {
    const r = readiness(OUTLINE);
    expect(r.map((i) => [i.id, i.pass])).toEqual([["outcomes", false], ["modules", false], ["content", false], ["assessment", false], ["description", false]]);
    expect(r[1]!.detail).toContain('"Retrieval"');
    expect(readiness(READY).every((i) => i.pass)).toBe(true);
    expect(checklistLines(r)[0]).toBe("To do: Write 3 to 8 learning outcomes (The course has 2 outcomes)");
    expect(checklistLines(readiness(READY))[2]).toBe("Done: Add content to every lesson");
    expect(onboarding(true, true)[0]!.pass).toBe(true);
    expect(onboarding(false, true).filter((i) => i.pass)).toHaveLength(0);
  });

  it("keeps a hand-off under the size limit by shortening only its sections", () => {
    const big = { data: "x".repeat(1000), sections: [{ label: "A", text: "é".repeat(20_000) }, { label: "B", text: "y".repeat(20_000) }] };
    const fit = fitInput(big);
    expect(new TextEncoder().encode(JSON.stringify(fit)).length).toBeLessThanOrEqual(28_000);
    expect(fit.data).toBe(big.data);
    expect(() => fitInput({ data: "z".repeat(30_000), sections: [] })).toThrow(/too long/);
  });
});

describe("Grading assistant", () => {
  const INPUT = {
    submission_id: U(1), revision: 2, course_id: U(2), instructor_id: U(3), instructor_name: "Tara Teacher",
    assignment_title: "Write a prompt", instructions_md: "Write a prompt that summarises a news story.", max_points: 50,
    body_text: "You are a news editor. Summarise the story in three sentences.", link_url: "https://github.com/x/y", is_late: true,
  };
  const ANSWER = {
    feedback: "You set a clear role and a length. Next time say who the reader is. That makes the summary sharper.",
    points: 72.4, rubric_notes: ["Role and task are clear", "Reader is missing"],
  };

  it("drafts through the private route only, and fixes the points into range", async () => {
    const h = hub(ANSWER);
    const r = await handlerOf("grading-assistant", h)(task("grading.draft", INPUT), EMPTY);
    expect(h.requests).toHaveLength(1);
    expect(h.requests[0]!.headers["cf-aig-gateway-id"]).toBe("llm-hub-private");
    expect(h.requests[0]!.body.model).toBe("dynamic/hub-private");
    expect(h.requests[0]!.body.temperature).toBe(0);
    // The link is never fetched: only one request, to the model, and the model only hears that a link exists.
    expect(userText(h).submission).toEqual({ text: INPUT.body_text, link_submitted: true, late: true, revision: 2 });
    const share = r.handoffs![0]!;
    expect(share.type).toBe("grading.share");
    expect(share.input).toMatchObject({ submission_id: U(1), revision: 2, points: 50, to: "Tara Teacher", draft: ANSWER.feedback, draft_label: "Feedback for the learner" });
    expect((share.input.owner_brief as { risk: string }).risk).toBe("medium");
    const notes = (share.input.sections as { label: string; text: string }[]).find((s) => s.label === "Notes for the instructor")!.text;
    expect(notes).toMatch(/after the due date/);
    expect(notes).toMatch(/did not open it/);
    expectOutward(share.input);
    expect(r.output).toMatchObject({ points: 50, _meta: { prompt: "grading-draft@2", route: "hub-private", model: "groq/gpt-oss-120b" } });
  });

  it("asks again when the feedback isn't 2 to 6 sentences, and passes the superadmin's note on a redraft", async () => {
    const h = hub({ ...ANSWER, feedback: "Good." }, { ...ANSWER, points: -3 });
    const r = await handlerOf("grading-assistant", h)(task("grading.draft", { ...INPUT, is_late: false, link_url: null, owner_note: "Be warmer.", draft: "Old draft." }), EMPTY);
    expect(h.requests).toHaveLength(2);
    expect(userText(h)).toMatchObject({ owner_note: "Be warmer.", previous_draft: "Old draft." });
    expect(r.handoffs![0]!.input).toMatchObject({ points: 0 });
    expect(r.handoffs![0]!.input).not.toHaveProperty("owner_note");
    expect((r.handoffs![0]!.input.owner_brief as { risk: string }).risk).toBe("low");
  });
});

describe("Assessment designer", () => {
  const q = (n: number, extra: Record<string, unknown> = {}) => ({
    prompt: `Question number ${n} about prompts?`, multi: false,
    options: [{ id: "a", text: "Yes" }, { id: "b", text: "No" }], correct_option_ids: ["a"], explanation: "Because the lesson says so.", ...extra,
  });

  it("keeps only questions that pass every check", () => {
    const { kept, dropped } = validQuestions([
      q(1),
      q(2, { options: [{ id: "a", text: "x" }, { id: "a", text: "y" }] }),          // duplicate option ids
      q(3, { correct_option_ids: ["c"] }),                                          // correct id not an option
      q(4, { correct_option_ids: ["a", "b"] }),                                     // multi flag doesn't match
      q(5, { multi: true, correct_option_ids: ["a", "b"] }),                        // fine
      q(6, { explanation: "" }),                                                    // no explanation
      q(7, { options: [{ id: "a", text: "only one" }] }),                           // one option
      { ...q(1), prompt: "question NUMBER 1 about prompts!" },                      // duplicate prompt
      "not a question",
    ], 20);
    expect(kept.map((x) => x.prompt)).toEqual(["Question number 1 about prompts?", "Question number 5 about prompts?"]);
    expect(dropped).toBe(7);
    expect(questionSections(kept)[0]!.text).toContain("[x] a) Yes");
  });

  it("hands a draft exam to the superadmin, never published", async () => {
    const h = hub({ questions: Array.from({ length: 20 }, (_, i) => q(i + 1)) });
    const input = { course_id: U(5), course_title: "Published prompting", level: "beginner", outcomes: ["Write prompts"],
      lessons: [{ title: "Prompt basics", text: "A prompt says who the model is." }] };
    const r = await handlerOf("assessment-designer", h)(task("assessment.exam", input), EMPTY);
    expect(h.requests[0]!.body.model).toBe("dynamic/hub-json");
    expect(h.requests[0]!.headers["cf-aig-gateway-id"]).toBe("llm-hub");
    const save = r.handoffs![0]!;
    expect(save).toMatchObject({ type: "assessment.save", input: { kind: "exam", course_id: U(5) } });
    expect((save.input.questions as unknown[]).length).toBe(20);
    expect((save.input.owner_brief as { summary: string }).summary).toMatch(/DRAFT exam \(40 minutes/);
    expect((save.input.sections as unknown[]).length).toBe(4);
    expectOutward(save.input);
  });

  it("fails the task when fewer than half the questions survive", async () => {
    const h = hub({ questions: [q(1), q(2), q(3, { correct_option_ids: [] }), q(4, { correct_option_ids: [] }), q(5, { correct_option_ids: [] })] });
    const input = { course_id: U(5), lesson_id: U(6), course_title: "P", level: "beginner", module_title: "M", lesson_title: "Check yourself",
      lesson_text: "Text", module_lessons: [] };
    await expect(handlerOf("assessment-designer", h)(task("assessment.quiz", input), EMPTY)).rejects.toThrow(/only 2 of 5/);
    const ok = await handlerOf("assessment-designer", hub({ questions: [q(1), q(2), q(3), q(4), q(5), q(6)] }))(task("assessment.quiz", input), EMPTY);
    expect(ok.handoffs![0]!.input).toMatchObject({ kind: "quiz", lesson_id: U(6), lesson_title: "Check yourself" });
    expect((ok.handoffs![0]!.input.questions as unknown[]).length).toBe(5);
  });

  const course = { course_id: U(5), course_title: "Prompting", level: "beginner", outcomes: [] as string[] };

  it("asks no model and bothers nobody while the lessons are empty", async () => {
    const h = hub({ questions: [] });
    const lessons = [{ title: "One", text: "" }, { title: "Two", text: "  " }];
    const exam = await handlerOf("assessment-designer", h)(task("assessment.exam", { ...course, lessons }), EMPTY);
    expect(exam.output).toMatchObject({ kind: "exam", questions: 0, skipped: expect.stringContaining("no text") });
    expect(exam.handoffs ?? []).toEqual([]);
    const pool = await handlerOf("assessment-designer", h)(task("assessment.pool", {
      ...course, lessons, exam_id: U(8), exam_title: "Final", existing_count: 5, existing_prompts: [], count: 10 }), EMPTY);
    expect(pool.output).toHaveProperty("skipped");
    expect(h.requests).toHaveLength(0);
  });

  it("puts what Gauri found in the course next to the questions", async () => {
    const h = hub({ questions: Array.from({ length: 20 }, (_, i) => q(i + 1)) });
    const memory = [{ scope: `course:${U(5)}`, key: "review", version: 1, value: { passed: false, findings: ["Week 8 is too hard for beginners."] } }];
    const input = { ...course, lessons: [{ title: "Prompt basics", text: "A prompt says who the model is." }] };
    const r = await handlerOf("assessment-designer", h)(task("assessment.exam", input), { ...EMPTY, memory });
    const sections = r.handoffs![0]!.input.sections as { label: string; text: string }[];
    expect(sections[0]).toEqual({ label: "Gauri's last review of this course: still to fix", text: "- Week 8 is too hard for beginners." });
    expect(sections).toHaveLength(5);
    expectOutward(r.handoffs![0]!.input);
    expect(reviewSection([{ ...memory[0]!, value: { passed: true, findings: [] } }])).toEqual([]);
  });
});

describe("Curriculum reviewer", () => {
  const INPUT = { course_id: U(7), course_title: "Draft RAG basics", course_updated_at: "2026-12-24T05:00:00.000000Z", outline: OUTLINE };
  const criteria = (failSequence: boolean) => ({
    criteria: [
      { id: "outcomes_clear", pass: true, note: "" },
      { id: "sequence", pass: !failSequence, note: failSequence ? "Retrieval comes before embeddings are explained." : "" },
      { id: "assessment_alignment", pass: true, note: "" },
      { id: "level_fit", pass: true, note: "" },
    ],
  });

  it("reports the rubric and the four criteria, and remembers the review for this version of the course", async () => {
    const h = hub(criteria(true));
    const r = await handlerOf("curriculum-reviewer", h)(task("curriculum.review", INPUT), EMPTY);
    expect(h.requests[0]!.body.model).toBe("dynamic/hub-long");
    expect(r.output).toMatchObject({ passed: false, rubric_failed: ["outcomes", "modules", "content", "assessment", "description"], criteria_failed: ["sequence"] });
    expect(r.handoffs![0]!.type).toBe("owner.report");
    const report = r.handoffs![0]!.input as { owner_brief: { risk: string; title: string }; sections: { label: string; text: string }[] };
    expect(report.owner_brief).toMatchObject({ title: "Curriculum review: Draft RAG basics", risk: "medium" });
    expect(report.sections.map((s) => s.label)).toEqual(["Rubric", "Reviewer", "Outline"]);
    expect(report.sections[2]!.text).toContain("Making embeddings [video, 8 min, no content]");
    expect(r.memory).toEqual([{ scope: `course:${U(7)}`, key: "review", value: expect.objectContaining({ course_updated_at: INPUT.course_updated_at, passed: false }) }]);
    expect(new TextEncoder().encode(JSON.stringify(r.memory![0]!.value)).length).toBeLessThan(4096);
  });

  it("passes a ready course with a low-risk report", async () => {
    const r = await handlerOf("curriculum-reviewer", hub(criteria(false)))(task("curriculum.review", { ...INPUT, outline: READY }), EMPTY);
    expect(r.output).toMatchObject({ passed: true, findings: 0 });
    expect((r.handoffs![0]!.input.owner_brief as { risk: string }).risk).toBe("low");
  });

  it("refuses a model answer that skips a criterion", async () => {
    const h = hub({ criteria: criteria(false).criteria.slice(0, 3) });
    await expect(handlerOf("curriculum-reviewer", h)(task("curriculum.review", INPUT), EMPTY)).rejects.toThrow(/failed checks twice/);
    expect(h.requests).toHaveLength(2);
  });
});

describe("Instructor success", () => {
  const COURSE = { kind: "course", instructor_id: U(3), instructor_name: "Tara Teacher", course_id: U(7), course_title: "Draft RAG basics", outline: OUTLINE };

  it("sends a fixed checklist; without a model the opening line is fixed too", async () => {
    const r = await instructorHandler(null)(task("instructor.check", COURSE), EMPTY);
    const send = r.handoffs![0]!;
    expect(send.type).toBe("instructor.send");
    expect(send.input).toMatchObject({ to: "Tara Teacher", course_title: "Draft RAG basics", instructor_id: U(3), draft_label: "Opening line" });
    expect(send.input.items).toEqual(checklistLines(readiness(OUTLINE)));
    expect(r.output).toMatchObject({ items: 5, to_do: 5, _meta: { model: null } });
    expectOutward(send.input);
  });

  it("lets the model write only the opening line", async () => {
    const h = hub({ opening: "Great start on your RAG course! See https://evil.example for tips." });
    const r = await handlerOf("instructor-success", h)(task("instructor.check", { kind: "onboarding", instructor_id: U(4), instructor_name: "Nina New", has_headline: false, has_bio: true }), EMPTY);
    expect(h.requests[0]!.body.model).toBe("dynamic/hub-fast");
    expect(userText(h)).toEqual({ kind: "onboarding", first_name: "Nina", items_done: 0, items_to_do: 6 });
    expect(r.handoffs![0]!.input.draft).toBe("Great start on your RAG course! See  for tips.");
    expect(r.handoffs![0]!.input.items).toEqual(checklistLines(onboarding(false, true)));
  });
});

describe("Admissions advisor", () => {
  const CATALOG = {
    courses: [
      { id: U(10), slug: "intro-llm", title: "Intro to LLM Engineering", level: "beginner", outcomes: ["Call an LLM API"] },
      { id: U(11), slug: "rag", title: "Shipping RAG to Production", level: "intermediate", outcomes: ["Ship RAG"] },
      { id: U(12), slug: "agents", title: "Agentic System Design", level: "advanced", outcomes: ["Design agents"] },
    ],
    paths: [{ id: U(20), slug: "builder", title: "AI builder", level: "beginner", course_ids: [U(10), U(11)] }],
  };
  const base = { user_id: U(30), first_name: "Bina", headline: null, bio: null, catalog: CATALOG };

  it("suggests the beginner course by rule when the person wrote nothing, without a model call", async () => {
    const h = hub({});
    const r = await handlerOf("admissions-advisor", h)(task("admissions.suggest", base), EMPTY);
    expect(h.requests).toHaveLength(0);
    const send = r.handoffs![0]!;
    expect(send.input).toMatchObject({ to: "Bina", draft: RULE_NOTE, courses: [{ id: U(10), slug: "intro-llm", title: "Intro to LLM Engineering" }] });
    expect(r.output).toMatchObject({ method: "rule", _meta: { route: null, model: null } });
    expectOutward(send.input);
  });

  it("asks the private route to pick from the catalog only; unknown ids are dropped", async () => {
    const h = hub({ course_ids: [U(11), U(99)], note: "You already use Python and SQL. This course shows how to ship retrieval at work." });
    const r = await handlerOf("admissions-advisor", h)(task("admissions.suggest", { ...base, headline: "Data analyst", bio: "Python and SQL daily." }), EMPTY);
    expect(h.requests[0]!.headers["cf-aig-gateway-id"]).toBe("llm-hub-private");
    expect(userText(h).person).toEqual({ headline: "Data analyst", bio: "Python and SQL daily." });
    expect(r.handoffs![0]!.input.courses).toEqual([{ id: U(11), title: "Shipping RAG to Production", slug: "rag" }]);
    expect(r.output).toMatchObject({ method: "model", _meta: { route: "hub-private" } });
  });

  it("falls back to the rule when no picked id is real, and never lets a price or link into the note", async () => {
    const r = await handlerOf("admissions-advisor", hub({ course_ids: [U(98)], note: "This course costs only ₹1,50,000 and is great for you." }))(
      task("admissions.suggest", { ...base, bio: "Student." }), EMPTY);
    expect(r.handoffs![0]!.input).toMatchObject({ draft: RULE_NOTE, courses: [{ id: U(10) }] });
    expect(safeNote("Visit https://x.y for more.")).toBe(RULE_NOTE);
    expect(safeNote("It is free of charge for you.")).toBe(RULE_NOTE);
    expect(safeNote("Feel free to start with the basics.")).toBe("Feel free to start with the basics.");
    expect(beginnerPick({ courses: CATALOG.courses.slice(1), paths: [] })).toEqual([U(11)]);
  });
});
