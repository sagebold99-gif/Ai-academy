import {
  assessmentAnswer, assessmentExamInput, assessmentPoolInput, assessmentQuizInput, question,
  type AssessmentExamInput, type AssessmentPoolInput, type AssessmentQuizInput, type OutwardFields, type Question, fitInput,
} from "./contracts.js";
import { askModel, DATA_RULE } from "../model.js";
import { TaskProblem } from "../problem.js";
import type { Handler, HandlerResult, MemoryItem, TaskContext } from "../runtime.js";
import { llmForRoute, type LlmOptions } from "../../llm.js";
import type { AgentSpec } from "../r4.js";
import { withPersona } from "@academy/shared/personas";

export const ASSESSMENT_PROMPT = "assessment-draft@2";
export const ASSESSMENT_ROUTE = "hub-json" as const;
export const EXAM_SIZE = 20;
export const QUIZ_SIZE = 5;

export function assessmentSystem(count: number, what: "final exam" | "lesson quiz" | "final exam's question pool"): string {
  return withPersona("assessment-designer", [
    `You write multiple-choice questions for a ${what} at an online AI academy.`,
    DATA_RULE,
    `Write exactly ${count} questions that test the course outcomes and the lesson texts you get. Use only facts in`,
    "the texts; do not test trivia. Each question has 2 to 6 options with short ids (a, b, c, d...), one or more",
    "correct options, and a one or two sentence explanation of the right answer. Set multi to true only when more",
    "than one option is correct, and then say \"Choose all that apply.\" in the prompt. No two prompts may be the same.",
    'Reply with one JSON object and nothing else: {"questions": [{"prompt": "...", "multi": false, "options":',
    '[{"id": "a", "text": "..."}, {"id": "b", "text": "..."}], "correct_option_ids": ["a"], "explanation": "..."}]}.',
  ].join("\n"));
}

/** A prompt reduced to letters and digits, to spot the same question twice (as ops.prompt_key does). */
export const promptKey = (p: string): string => p.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Checks each question the model wrote and keeps only good ones: 2-6 options with unique ids, the correct ids a
 * non-empty subset of them, the multi flag matching the number of correct options, a prompt and an explanation,
 * and no prompt twice (nor one of `existing`). Returns the kept questions (at most `max`) and how many were dropped.
 */
export function validQuestions(raw: unknown[], max: number, existing: string[] = []): { kept: Question[]; dropped: number } {
  const kept: Question[] = [];
  const seen = new Set<string>(existing.map(promptKey));
  for (const r of raw) {
    const p = question.safeParse(r);
    if (!p.success) continue;
    const q = p.data;
    const ids = q.options.map((o) => o.id);
    const correct = [...new Set(q.correct_option_ids)];
    if (new Set(ids).size !== ids.length) continue;
    if (!correct.every((c) => ids.includes(c))) continue;
    if (q.multi !== correct.length > 1) continue;
    const key = promptKey(q.prompt);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    kept.push({ ...q, correct_option_ids: correct });
    if (kept.length >= max) break;
  }
  return { kept, dropped: raw.length - kept.length };
}

/** The questions as plain text for the superadmin, in sections of 5. */
export function questionSections(qs: Question[]): { label: string; text: string }[] {
  const out: { label: string; text: string }[] = [];
  for (let i = 0; i < qs.length && out.length < 7; i += 5) {
    const part = qs.slice(i, i + 5).map((q, j) => [
      `${i + j + 1}. ${q.prompt}`,
      ...q.options.map((o) => `   ${q.correct_option_ids.includes(o.id) ? "[x]" : "[ ]"} ${o.id}) ${o.text}`),
      `   Why: ${q.explanation}`,
    ].join("\n")).join("\n\n");
    out.push({ label: `Questions ${i + 1}-${Math.min(i + 5, qs.length)}`, text: part.slice(0, 3000) });
  }
  return out;
}

/** The exam's time limit, as the approval's effect sets it (2 minutes a question, 10 to 120). */
export const examMinutes = (n: number) => Math.min(120, Math.max(10, n * 2));

function examMessage(t: AssessmentExamInput): string {
  return JSON.stringify({ course: { title: t.course_title, level: t.level, outcomes: t.outcomes }, lessons: t.lessons });
}

function quizMessage(t: AssessmentQuizInput): string {
  return JSON.stringify({
    course: { title: t.course_title, level: t.level },
    module: { title: t.module_title, other_lessons: t.module_lessons },
    quiz_lesson: { title: t.lesson_title, text: t.lesson_text },
  });
}

function poolMessage(t: AssessmentPoolInput): string {
  return JSON.stringify({
    course: { title: t.course_title, level: t.level, outcomes: t.outcomes },
    lessons: t.lessons,
    existing_questions: t.existing_prompts,
  });
}

/** Nothing to test yet: the lessons are still empty, so no model is asked and nothing goes to the desk. */
function nothingToTest(kind: string, texts: string[]): HandlerResult | null {
  if (texts.some((t) => t.trim())) return null;
  return { output: { kind, questions: 0, skipped: "The course's lessons have no text to write questions from yet." } };
}

export const REVIEW_LABEL = "Gauri's last review of this course: still to fix";
/** What Gauri (curriculum-reviewer) noted at the course's last review, for the superadmin next to the questions. */
export function reviewSection(memory: MemoryItem[]): { label: string; text: string }[] {
  const v = memory.find((m) => m.scope.startsWith("course:") && m.key === "review")?.value as { passed?: unknown; findings?: unknown } | undefined;
  const findings = Array.isArray(v?.findings) ? v.findings.filter((f): f is string => typeof f === "string").slice(0, 6) : [];
  if (v?.passed !== false || findings.length === 0) return [];
  return [{ label: REVIEW_LABEL, text: findings.map((f) => `- ${f}`).join("\n").slice(0, 2000) }];
}

/** For the pool: new questions only, never one of the exam's existing ones in other words. */
export const POOL_RULE =
  "The exam already has the questions listed in existing_questions. Write new ones that test other facts or skills; never repeat or reword an existing question.";

/**
 * The Assessment designer (academics): a 20-question final exam for a published course with none, 5 questions for
 * an empty quiz lesson, or (from the day plan) up to 10 more questions for a final exam's pool of 60. Bad questions
 * are dropped in code; fewer than half left fails the task (it is retried). Approving (assessment.save) saves a
 * draft exam, adds the pool's questions to a draft exam (or a draft copy of a published one), or fills the empty
 * quiz; nothing is published.
 */
export function assessmentHandler(llm: LlmOptions): Handler {
  return async (task, ctx) => {
    const review = reviewSection(ctx.memory);
    if (task.type === "assessment.pool") return poolResult(llm, assessmentPoolInput.parse(task.input), review, ctx);
    const exam = task.type === "assessment.exam";
    const t = exam ? assessmentExamInput.parse(task.input) : assessmentQuizInput.parse(task.input);
    const count = exam ? EXAM_SIZE : QUIZ_SIZE;
    const empty = nothingToTest(exam ? "exam" : "quiz", exam
      ? (t as AssessmentExamInput).lessons.map((l) => l.text)
      : [(t as AssessmentQuizInput).lesson_text, ...(t as AssessmentQuizInput).module_lessons.map((l) => l.text)]);
    if (empty) return empty;
    const a = await askModel({
      llm, system: assessmentSystem(count, exam ? "final exam" : "lesson quiz"), schema: assessmentAnswer,
      user: exam ? examMessage(t as AssessmentExamInput) : quizMessage(t as AssessmentQuizInput),
    });
    const { kept, dropped } = validQuestions(a.value.questions, count);
    if (kept.length * 2 < count || kept.length * 2 < a.value.questions.length) {
      throw new TaskProblem(`only ${kept.length} of ${a.value.questions.length} drafted questions passed the checks`);
    }
    const questions = exam ? examSave(t as AssessmentExamInput, kept, review) : quizSave(t as AssessmentQuizInput, kept, review);
    return {
      output: { kind: exam ? "exam" : "quiz", questions: kept.length, dropped, _meta: { prompt: ASSESSMENT_PROMPT, route: llm.model, model: a.model } },
      handoffs: [{ type: exam ? checkFirst(ctx) : "assessment.save", input: questions }],
    };
  };
}

/** Handed over: Vera answers the questions herself first (handed/exam-check.ts). A quiz always goes straight to the superadmin. */
const checkFirst = (ctx: TaskContext) => (ctx.handed?.includes("assessment.draft") ? "assessment.check" : "assessment.save");

type Sections = { label: string; text: string }[];
/** What approving saves, and what the card says about it. */
export function examSave(t: AssessmentExamInput, kept: Question[], review: Sections) {
  const outward: OutwardFields = {
    owner_brief: {
      title: `Draft final exam: ${t.course_title}`.slice(0, 120),
      summary: `${kept.length} questions for the course "${t.course_title}". Approving saves them as a DRAFT exam (${examMinutes(kept.length)} minutes, pass mark 60%, 2 attempts); publishing it stays with you or the instructor.`.slice(0, 600),
      risk: "low",
    },
    sections: [...review, ...questionSections(kept)].slice(0, 8),
    to: "The course (a draft exam)",
  };
  return fitInput({ kind: "exam", course_id: t.course_id, course_title: t.course_title, questions: kept, ...outward });
}

function quizSave(t: AssessmentQuizInput, kept: Question[], review: Sections) {
  const outward: OutwardFields = {
    owner_brief: {
      title: `Quiz questions: ${t.lesson_title}`.slice(0, 120),
      summary: `${kept.length} questions for the quiz "${t.lesson_title}" in "${t.course_title}", which has none. Approving adds them to the quiz, which learners then see.`.slice(0, 600),
      risk: "medium",
    },
    sections: [...review, ...questionSections(kept)].slice(0, 8),
    to: "Learners of the course (quiz questions)",
  };
  return fitInput({
    kind: "quiz", course_id: t.course_id, course_title: t.course_title, lesson_id: t.lesson_id, lesson_title: t.lesson_title, questions: kept, ...outward,
  });
}

export function poolSave(t: AssessmentPoolInput, kept: Question[], review: Sections) {
  const outward: OutwardFields = {
    owner_brief: {
      title: `More exam questions: ${t.course_title}`.slice(0, 120),
      summary: `${kept.length} new questions for "${t.exam_title}", which has ${t.existing_count} (${t.existing_count + kept.length} with these; the aim is 60). Approving adds them to the exam if it is a draft nobody has taken, otherwise to a new DRAFT copy of it; learners see no change until you or the instructor publish it.`.slice(0, 600),
      risk: "low",
    },
    sections: [...review, ...questionSections(kept)].slice(0, 8),
    to: "The course (a draft exam)",
  };
  return fitInput({ kind: "pool", course_id: t.course_id, course_title: t.course_title, exam_id: t.exam_id, questions: kept, ...outward });
}

async function poolResult(llm: LlmOptions, t: AssessmentPoolInput, review: Sections, ctx: TaskContext): Promise<HandlerResult> {
  const empty = nothingToTest("pool", t.lessons.map((l) => l.text));
  if (empty) return empty;
  const a = await askModel({
    llm, system: `${assessmentSystem(t.count, "final exam's question pool")}\n${POOL_RULE}`, schema: assessmentAnswer, user: poolMessage(t),
  });
  const { kept, dropped } = validQuestions(a.value.questions, t.count, t.existing_prompts);
  if (kept.length * 2 < t.count || kept.length * 2 < a.value.questions.length) {
    throw new TaskProblem(`only ${kept.length} of ${a.value.questions.length} drafted questions passed the checks`);
  }
  return {
    output: { kind: "pool", questions: kept.length, dropped, _meta: { prompt: ASSESSMENT_PROMPT, route: llm.model, model: a.model } },
    handoffs: [{ type: checkFirst(ctx), input: poolSave(t, kept, review) }],
  };
}

export const assessmentDesigner: AgentSpec = {
  agent: "assessment-designer",
  job: "assessment-draft",
  make: (d) => {
    const llm = llmForRoute(d.llm, ASSESSMENT_ROUTE, "assessment-draft");
    return llm ? assessmentHandler(llm) : "no model route (hub-json)";
  },
};
