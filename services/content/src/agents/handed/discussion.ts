import { z } from "zod";
import { fitLessonText } from "@academy/shared/lesson-text";
import { withPersona } from "@academy/shared/personas";
import type { LlmOptions } from "../../llm.js";
import { uuid } from "../academics/contracts.js";
import { withoutMarks } from "../desk.js";
import { askModel, DATA_RULE } from "../model.js";
import { codeChecks } from "../quality.js";
import type { Handler } from "../runtime.js";

/**
 * Course questions (docs/automation/hand-overs.md): Ada answers a question in a course discussion from the course's own
 * lessons, Vera checks the answer against the same lessons, and the database posts it under Ada's name while the
 * superadmin has handed that over. What the lessons don't settle stays open for the instructor, as before.
 */
export const DISCUSSION_PROMPT = "discussion-answer@1";
export const DISCUSSION_CHECK_PROMPT = "discussion-check@1";

const taskInput = z.object({ thread_id: uuid, course_id: uuid, course_title: z.string().max(160).default("the course") });
const checkInput = taskInput.extend({ answer: z.string().min(20).max(3000), lesson: z.string().max(200) });
/** What the database looks up for both steps (ops.task_source). */
const source = z.object({
  question: z.object({ title: z.string(), body: z.string() }),
  /** False once a person has answered, hidden or closed it. */
  open: z.boolean(),
  lessons: z.array(z.object({ id: uuid, title: z.string(), module: z.string().nullable(), path: z.string(), text: z.string() })).max(3),
}).nullable();

const answer = z.object({ answer: z.string().trim().max(2000), covered: z.boolean(), lesson: z.string().max(200).default("") });
const verdict = z.object({ answers: z.boolean(), in_lessons: z.boolean(), gives_away: z.boolean(), why: z.string().max(300).default("") });

export const DISCUSSION_SYSTEM = withPersona("tutor", [
  "You answer a question that a learner asked in a course discussion, where the whole class can read it.",
  DATA_RULE,
  "You get the question and up to three lessons of the course. Answer only from those lessons.",
  "covered: true only when the lessons answer the question fully. Set it to false for anything else: a topic they don't",
  "teach, a fault on the site, money, marks, dates, a complaint, or something only the instructor can decide.",
  "Never give the answer to a graded quiz, exam or assignment question; set covered to false for that too.",
  "answer: 3 to 8 short sentences in plain English, main idea first, with one everyday example where it helps. Plain text,",
  "no headings, no asterisks, no web addresses, no greeting and no sign-off.",
  "lesson: the title of the lesson it comes from, exactly as given.",
  'Reply with one JSON object and nothing else: {"answer": "...", "covered": true or false, "lesson": "..."}.',
].join("\n"));

export const DISCUSSION_CHECK_SYSTEM = withPersona("quality-gate", [
  "You check an answer that an online AI academy's tutor is about to post in a course discussion.",
  DATA_RULE,
  "answers: true when it answers what the learner asked.",
  "in_lessons: true when what it says about the topic is in the lessons and correct. An everyday example that fits is fine.",
  "gives_away: true when it gives the answer to a graded quiz, exam or assignment question.",
  'Reply with one JSON object and nothing else: {"answers": true or false, "in_lessons": true or false, "gives_away": true or false, "why": "one short sentence"}.',
].join("\n"));

const lessonsFor = (s: NonNullable<z.infer<typeof source>>) => {
  const q = `${s.question.title}\n${s.question.body}`;
  return s.lessons.map((l) => ({ title: l.title, module: l.module, text: fitLessonText(l.text, q, 5000) }));
};

export function discussionHandler(llm: LlmOptions): Handler {
  return async (task, ctx) => {
    const t = taskInput.parse(task.input);
    const s = source.parse(ctx.source ?? null);
    if (!s?.open) return { output: { covered: false, skipped: "The question is answered or gone." } };
    if (!s.lessons.length) return { output: { covered: false, why: "No lesson of the course is about it.", _meta: { prompt: DISCUSSION_PROMPT, route: null, model: null } } };
    const a = await askModel({ llm, system: DISCUSSION_SYSTEM, schema: answer, user: JSON.stringify({ course: t.course_title, question: s.question, lessons: lessonsFor(s) }) });
    const lesson = s.lessons.find((l) => l.title === a.value.lesson);
    const covered = a.value.covered && a.value.answer.length >= 20 && lesson !== undefined;
    const output = { covered, ...(covered ? {} : { why: "The lessons don't answer it, so it stays with the instructor." }), _meta: { prompt: DISCUSSION_PROMPT, route: llm.model, model: a.model } };
    return covered ? { output, handoffs: [{ type: "discussion.check", input: { ...t, answer: withoutMarks(a.value.answer), lesson: lesson.title } }] } : { output };
  };
}

/** The post: the checked answer, where it comes from, and the way back to a person. */
export const discussionPost = (text: string, lesson: string): string =>
  `${text}\n\nThis comes from the lesson "${lesson}".\n\nI'm Ada, the academy's AI tutor. If this doesn't settle it, reply here and it goes back to your instructor.`;

export function discussionCheckHandler(llm: LlmOptions, host: string | null): Handler {
  return async (task, ctx) => {
    const t = checkInput.parse(task.input);
    const s = source.parse(ctx.source ?? null);
    if (!s?.open) return { output: { passed: false, skipped: "The question is answered or gone." } };
    const findings = codeChecks(t.answer, host);
    const a = await askModel({ llm, system: DISCUSSION_CHECK_SYSTEM, schema: verdict, user: JSON.stringify({ question: s.question, lessons: lessonsFor(s), answer: t.answer }) });
    if (!a.value.answers) findings.push(`It doesn't answer the question. ${a.value.why}`.trim());
    if (!a.value.in_lessons) findings.push(`It says something the lessons don't. ${a.value.why}`.trim());
    if (a.value.gives_away) findings.push("It gives away a graded answer.");
    const passed = findings.length === 0;
    const output = { passed, model_review: true, findings, _meta: { prompt: DISCUSSION_CHECK_PROMPT, route: llm.model, model: a.model } };
    // Not passed: nothing is posted, and the question stays open for the instructor.
    if (!passed) return { output };
    return {
      output,
      handoffs: [{
        type: "discussion.reply",
        input: {
          thread_id: t.thread_id, course_id: t.course_id, draft: discussionPost(t.answer, t.lesson), draft_label: "Ada's answer", to: `The discussion of ${t.course_title}`.slice(0, 120),
          sections: [{ label: "They asked", text: `${s.question.title}\n\n${s.question.body}`.slice(0, 3000) }],
          owner_brief: { title: `Ada's answer in ${t.course_title}`.slice(0, 120), summary: "Written from the course's own lessons, and Vera's check passed. Approving posts it in the discussion under Ada's name and emails the person who asked.", risk: "low" },
        },
      }],
    };
  };
}
