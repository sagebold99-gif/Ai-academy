import type { Outline } from "./contracts.js";

/**
 * The academy's course rubric, in code: the same input always gives the same checklist. The Curriculum reviewer
 * reports it to the superadmin; Instructor success sends it to the instructor. The model never decides these.
 */

export type ReadinessItem = { id: string; label: string; pass: boolean; detail: string };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function readiness(o: Outline): ReadinessItem[] {
  const thin = o.modules.filter((m) => m.lesson_count < 2);
  const assessed = o.quizzes_with_questions > 0 || o.exam_count > 0;
  return [
    {
      id: "outcomes",
      label: "Write 3 to 8 learning outcomes",
      pass: o.outcome_count >= 3 && o.outcome_count <= 8,
      detail: `The course has ${plural(o.outcome_count, "outcome")}.`,
    },
    {
      id: "modules",
      label: "Give every module at least 2 lessons",
      pass: o.module_count > 0 && thin.length === 0,
      detail: o.module_count === 0
        ? "The course has no modules yet."
        : thin.length === 0
          ? `All ${plural(o.module_count, "module")} have 2 or more lessons.`
          : `Fewer than 2 lessons in: ${thin.slice(0, 3).map((m) => `"${m.title}"`).join(", ")}${thin.length > 3 ? ` and ${thin.length - 3} more` : ""}.`,
    },
    {
      id: "content",
      label: "Add content to every lesson",
      pass: o.lesson_total > 0 && o.lessons_empty === 0,
      detail: o.lesson_total === 0 ? "The course has no lessons yet." : o.lessons_empty === 0
        ? `All ${plural(o.lesson_total, "lesson")} have content.`
        : `${plural(o.lessons_empty, "lesson")} of ${o.lesson_total} still ${o.lessons_empty === 1 ? "has" : "have"} no content.`,
    },
    {
      id: "assessment",
      label: "Add a quiz with questions or a final exam",
      pass: assessed,
      detail: assessed
        ? `${plural(o.quizzes_with_questions, "quiz", "quizzes")} with questions, ${plural(o.exam_count, "exam")}.`
        : "There is no quiz with questions and no exam yet.",
    },
    {
      id: "description",
      label: "Write a course description of at least 200 characters",
      pass: o.description_length >= 200,
      detail: `The description has ${o.description_length} characters.`,
    },
  ];
}

/** The onboarding checklist for a new instructor with no course yet. */
export function onboarding(hasHeadline: boolean, hasBio: boolean): ReadinessItem[] {
  return [
    {
      id: "profile", label: "Add a short headline and bio to your profile", pass: hasHeadline && hasBio,
      detail: hasHeadline && hasBio ? "Your profile has both." : "Learners see these next to your courses.",
    },
    { id: "course", label: "Create your first course as a draft in the Instructor area", pass: false, detail: "Nothing is public until it is published." },
    { id: "outcomes", label: "Write 3 to 8 learning outcomes and a description of at least 200 characters", pass: false, detail: "" },
    { id: "modules", label: "Group your lessons into modules, with at least 2 lessons each, and add content to every lesson", pass: false, detail: "" },
    { id: "assessment", label: "Add a quiz with questions or a final exam", pass: false, detail: "" },
    { id: "review", label: "When it is ready, ask the academy to review and publish it", pass: false, detail: "" },
  ];
}

/** Checklist lines for an email or a report: "Done: ..." or "To do: ... (detail)". */
export function checklistLines(items: ReadinessItem[]): string[] {
  return items.map((i) => (i.pass ? `Done: ${i.label}` : `To do: ${i.label}${i.detail ? ` (${i.detail.replace(/\.$/, "")})` : ""}`).slice(0, 300));
}
