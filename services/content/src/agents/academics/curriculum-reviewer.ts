import { CRITERIA_TEXT, curriculumAnswer, curriculumReviewInput, fitInput, type CurriculumReviewInput } from "./contracts.js";
import { checklistLines, readiness } from "./readiness.js";
import { askModel, DATA_RULE } from "../model.js";
import type { Handler } from "../runtime.js";
import { llmForRoute, type LlmOptions } from "../../llm.js";
import type { AgentSpec } from "../r4.js";

export const CURRICULUM_PROMPT = "curriculum-review@1";
export const CURRICULUM_ROUTE = "hub-long" as const;

export const CURRICULUM_SYSTEM = [
  "You review the outline of a draft course at an online AI academy before it is published.",
  DATA_RULE,
  "You get the course's title, level, learning outcomes and its modules and lessons (titles, kinds, durations,",
  "whether each has content, quiz question counts). Judge each criterion separately:",
  ...Object.entries(CRITERIA_TEXT).map(([id, text]) => `- ${id}: ${text}`),
  "Say fail only for a real problem you can point to, and name it in the note (one short sentence).",
  'Reply with one JSON object and nothing else: {"criteria": [{"id": "outcomes_clear", "pass": true or false,',
  '"note": "..."}, ...]} with each criterion exactly once.',
].join("\n");

export function outlineText(t: CurriculumReviewInput): string {
  const o = t.outline;
  const lines = [
    `${t.course_title} (${o.level}${o.price_paise > 0 ? `, ₹${(o.price_paise / 100).toLocaleString("en-IN")} + GST` : ", free"})`,
    `${o.module_count} modules, ${o.lesson_total} lessons, ${o.exam_count} exams, description ${o.description_length} characters.`,
    "Outcomes:", ...o.outcomes.map((x) => `- ${x}`),
    ...o.modules.flatMap((m, i) => [
      `${i + 1}. ${m.title} (${m.lesson_count} lessons)`,
      ...m.lessons.map((l) => `   - ${l.title} [${l.kind}, ${l.duration_minutes} min${l.has_content ? "" : ", no content"}${l.kind === "quiz" ? `, ${l.quiz_questions} questions` : ""}]`),
    ]),
  ];
  return lines.join("\n").slice(0, 3000);
}

/**
 * The Curriculum reviewer (academics). The rubric is code (readiness.ts, the same list instructors get); the model
 * only judges four fixed criteria pass or fail with a note. The result goes to the superadmin as a report and into
 * the course's memory, so the course is reviewed again only after it changes.
 */
export function curriculumHandler(llm: LlmOptions): Handler {
  return async (task) => {
    const t = curriculumReviewInput.parse(task.input);
    const rubric = readiness(t.outline);
    const a = await askModel({
      llm, system: CURRICULUM_SYSTEM, schema: curriculumAnswer,
      user: JSON.stringify({ course: { title: t.course_title, level: t.outline.level, outcomes: t.outline.outcomes }, modules: t.outline.modules }),
    });
    const failedRubric = rubric.filter((r) => !r.pass);
    const failedModel = a.value.criteria.filter((c) => !c.pass);
    const passed = failedRubric.length === 0 && failedModel.length === 0;
    const findings = [
      ...failedRubric.map((r) => `${r.label}: ${r.detail}`),
      ...failedModel.map((c) => `${CRITERIA_TEXT[c.id]} ${c.note}`.trim()),
    ].map((f) => f.slice(0, 300)).slice(0, 10);
    const report = fitInput({
      course_id: t.course_id,
      owner_brief: {
        title: `Curriculum review: ${t.course_title}`.slice(0, 120),
        summary: (passed
          ? "The draft course meets the rubric and the reviewer found no problems. Publishing stays with you."
          : `${findings.length} thing${findings.length === 1 ? "" : "s"} to fix before publishing: ${findings.slice(0, 2).join(" ")}`).slice(0, 600),
        risk: passed ? "low" as const : "medium" as const,
      },
      sections: [
        { label: "Rubric", text: checklistLines(rubric).join("\n") },
        { label: "Reviewer", text: a.value.criteria.map((c) => `${c.pass ? "Pass" : "Fail"}: ${CRITERIA_TEXT[c.id]}${c.note ? ` ${c.note}` : ""}`).join("\n").slice(0, 3000) },
        { label: "Outline", text: outlineText(t) },
      ],
    });
    return {
      output: {
        passed, findings: findings.length, rubric_failed: failedRubric.map((r) => r.id), criteria_failed: failedModel.map((c) => c.id),
        _meta: { prompt: CURRICULUM_PROMPT, route: llm.model, model: a.model },
      },
      handoffs: [{ type: "owner.report", input: report }],
      memory: [{
        scope: `course:${t.course_id}`, key: "review",
        value: { course_updated_at: t.course_updated_at, passed, findings: findings.map((f) => f.slice(0, 200)).slice(0, 6) },
      }],
    };
  };
}

export const curriculumReviewer: AgentSpec = {
  agent: "curriculum-reviewer",
  job: "curriculum-review",
  make: (d) => {
    const llm = llmForRoute(d.llm, CURRICULUM_ROUTE, "curriculum-review");
    return llm ? curriculumHandler(llm) : "no model route (hub-long)";
  },
};
