import { z } from "zod";
import { withPersona } from "@academy/shared/personas";
import type { LlmOptions } from "../../llm.js";
import { assessmentExamInput, assessmentPoolInput, question, section, uuid, type AssessmentExamInput, type AssessmentPoolInput, type Question } from "../academics/contracts.js";
import { examSave, poolSave, REVIEW_LABEL } from "../academics/assessment-designer.js";
import { askModel, DATA_RULE } from "../model.js";
import type { Handler } from "../runtime.js";

/**
 * The Quality gate sits the drafted exam (assessment.check, docs/automation/hand-overs.md): it answers every question from
 * the same lessons, without seeing which option is marked. A question it answers differently, or can't answer from the
 * lessons, is dropped. The database saves what is left to a draft exam while the superadmin has handed that over.
 */
export const EXAM_CHECK_PROMPT = "assessment-check@1";
export const examCheckInput = z.object({
  kind: z.enum(["exam", "pool"]), course_id: uuid, course_title: z.string().min(1).max(160),
  questions: z.array(question).min(1).max(40), sections: z.array(section).max(8).default([]),
});
export const examAnswers = z.object({
  answers: z.array(z.object({ n: z.number().int().min(1).max(40), ids: z.array(z.string().max(8)).max(6), in_lessons: z.boolean() })).min(1).max(40),
});

export const EXAM_CHECK_SYSTEM = withPersona("quality-gate", [
  "You sit a multiple-choice exam of an online AI academy to test whether its questions are fair.",
  DATA_RULE,
  "Answer every question from the lessons you get, and from nothing else. ids: the ids of every option that is right.",
  "in_lessons: true only when the lessons say enough to answer it; false when you would have to guess or know it from",
  "elsewhere, or when more options are right than the question lets you pick.",
  'Reply with one JSON object and nothing else: {"answers": [{"n": 1, "ids": ["a"], "in_lessons": true}]}, one for each question.',
].join("\n"));

/** The questions answered as they are marked, and why the others fell out. */
export function sameAnswers(questions: Question[], answers: z.infer<typeof examAnswers>["answers"]): { kept: Question[]; findings: string[] } {
  const byN = new Map(answers.map((a) => [a.n, a]));
  const kept: Question[] = [];
  const findings: string[] = [];
  questions.forEach((q, i) => {
    const a = byN.get(i + 1);
    const same = a && [...new Set(a.ids)].sort().join() === [...q.correct_option_ids].sort().join();
    if (a?.in_lessons && same) kept.push(q);
    else findings.push(`${!a ? "Not answered" : !a.in_lessons ? "Not in the lessons" : "Answered differently"}: ${q.prompt}`.slice(0, 200));
  });
  return { kept, findings };
}

type Review = Parameters<typeof examSave>[2];
const forExam = (t: AssessmentExamInput) => ({ lessons: t.lessons, save: (q: Question[], r: Review) => examSave(t, q, r) });
const forPool = (t: AssessmentPoolInput) => ({ lessons: t.lessons, save: (q: Question[], r: Review) => poolSave(t, q, r) });

export function examCheckHandler(llm: LlmOptions): Handler {
  return async (task, ctx) => {
    const t = examCheckInput.parse(task.input);
    // The lessons Nikhil wrote them from, and the card for whichever kind it is.
    const { lessons, save } = t.kind === "exam" ? forExam(assessmentExamInput.parse(ctx.source)) : forPool(assessmentPoolInput.parse(ctx.source));
    const a = await askModel({
      llm, system: EXAM_CHECK_SYSTEM, schema: examAnswers,
      user: JSON.stringify({
        lessons,
        questions: t.questions.map((q, i) => ({ n: i + 1, question: q.prompt, pick: q.multi ? "all that apply" : "one", options: q.options })),
      }),
    });
    const { kept, findings } = sameAnswers(t.questions, a.value.answers);
    const review = t.sections.filter((s) => s.label === REVIEW_LABEL);
    // Under half agreed: the draft as a whole is weak, so the superadmin sees all of it with what Vera found.
    const passed = kept.length * 2 >= t.questions.length;
    const output = {
      passed, model_review: true, questions: passed ? kept.length : t.questions.length, dropped: passed ? findings.length : 0, findings: findings.slice(0, 20),
      _meta: { prompt: EXAM_CHECK_PROMPT, route: llm.model, model: a.model },
    };
    const found = passed ? review : [{ label: "Vera answered these differently, or couldn't from the lessons", text: findings.map((f) => `- ${f}`).join("\n").slice(0, 3000) }, ...review];
    const saved = save(passed ? kept : t.questions, found);
    const said = passed ? "Vera answered each one from the lessons, without seeing the marked answer." : "Vera's own answers differ on more than half of them.";
    return {
      output,
      handoffs: [{ type: "assessment.save", input: { ...saved, owner_brief: { ...saved.owner_brief, summary: `${said} ${saved.owner_brief.summary}`.slice(0, 600) } } }],
    };
  };
}
