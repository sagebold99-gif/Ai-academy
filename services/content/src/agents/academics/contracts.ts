import { z } from "zod";
import { ownerBrief } from "../contracts.js";

/**
 * Contracts of the academics, instructor relations and admissions agents (step R4, group W2). Inputs come from the
 * scanners in supabase/migrations/20261225120000_ops_r4_academics.sql; every model answer is checked here too.
 * Unknown keys are dropped, so a task the superadmin sent back (the outward input plus their note) parses the same.
 */

export const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
const level = z.enum(["beginner", "intermediate", "advanced"]);

/** What "Send back" adds to the redraft's input. */
const revision = {
  owner_note: z.string().max(1000).optional(),
  draft: z.string().max(6000).optional(),
};

/** Approvals page convention for outward inputs. */
export const section = z.object({ label: z.string().min(1).max(80), text: z.string().max(3000) });
export type Section = z.infer<typeof section>;
export const outwardFields = z.object({
  owner_brief: ownerBrief,
  sections: z.array(section).max(8),
  to: z.string().min(1).max(120),
  draft: z.string().max(6000).optional(),
  draft_label: z.string().max(80).optional(),
});
export type OutwardFields = z.infer<typeof outwardFields>;

/** A task input stays under the database's 32 KB: only the readable sections shrink; the data an effect needs never does. */
export const INPUT_BUDGET = 28_000;
export function fitInput<T extends { sections: { label: string; text: string }[] }>(input: T): T {
  const size = (x: unknown) => new TextEncoder().encode(JSON.stringify(x)).length;
  if (size(input) <= INPUT_BUDGET) return input;
  const bare = size({ ...input, sections: input.sections.map((s) => ({ ...s, text: "" })) });
  if (bare > INPUT_BUDGET) throw new Error("the hand-off is too long to keep (over 28 KB without its sections)");
  const cut = (each: number): T => ({
    ...input,
    sections: input.sections.map((s) => ({ ...s, text: s.text.length > each ? `${s.text.slice(0, Math.max(0, each - 1))}…` : s.text })),
  });
  // Characters first, then smaller while non-Latin text still takes more bytes than characters.
  let each = Math.max(0, Math.floor((INPUT_BUDGET - bare) / Math.max(1, input.sections.length)) - 20);
  let out = cut(each);
  while (size(out) > INPUT_BUDGET && each > 0) {
    each = Math.floor(each * 0.7);
    out = cut(each);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Course outline facts (shared by the curriculum reviewer and instructor success)
// ---------------------------------------------------------------------------
export const outlineLesson = z.object({
  title: z.string().max(160),
  kind: z.enum(["video", "article", "quiz", "lab"]),
  duration_minutes: z.number().int(),
  has_content: z.boolean(),
  quiz_questions: z.number().int().min(0),
});
export const outline = z.object({
  level,
  price_paise: z.number().int().min(0),
  description_length: z.number().int().min(0),
  outcomes: z.array(z.string().max(200)).max(12),
  outcome_count: z.number().int().min(0),
  exam_count: z.number().int().min(0),
  module_count: z.number().int().min(0),
  lesson_total: z.number().int().min(0),
  lessons_empty: z.number().int().min(0),
  quizzes_with_questions: z.number().int().min(0),
  modules: z.array(z.object({
    title: z.string().max(160),
    lesson_count: z.number().int().min(0),
    lessons: z.array(outlineLesson).max(80),
  })).max(20),
});
export type Outline = z.infer<typeof outline>;

// ---------------------------------------------------------------------------
// Grading assistant
// ---------------------------------------------------------------------------
export const gradingDraftInput = z.object({
  submission_id: uuid,
  revision: z.number().int().min(1),
  course_id: uuid,
  instructor_id: uuid.nullable(),
  instructor_name: z.string().max(120).nullable(),
  assignment_title: z.string().min(1).max(160),
  instructions_md: z.string().max(4000).nullable().default(""),
  max_points: z.number().int().min(1).max(1000),
  body_text: z.string().max(6000).nullable(),
  link_url: z.string().max(500).nullable(),
  is_late: z.boolean(),
  ...revision,
});
export type GradingDraftInput = z.infer<typeof gradingDraftInput>;

const sentences = (s: string) => s.split(/[.!?]+(?:\s+|$)/).map((x) => x.trim()).filter(Boolean).length;
export const gradingAnswer = z.object({
  feedback: z.string().trim().min(40).max(1500)
    .refine((s) => sentences(s) >= 2 && sentences(s) <= 6, { message: "write 2 to 6 sentences" }),
  points: z.number(),
  rubric_notes: z.array(z.string().trim().min(1).max(200)).min(1).max(6),
});

// ---------------------------------------------------------------------------
// Assessment designer
// ---------------------------------------------------------------------------
const textBit = z.object({ title: z.string().max(160), text: z.string().max(1500) });
export const assessmentExamInput = z.object({
  course_id: uuid,
  course_title: z.string().min(1).max(160),
  level,
  outcomes: z.array(z.string().max(200)).max(12),
  lessons: z.array(textBit).max(20),
});
export type AssessmentExamInput = z.infer<typeof assessmentExamInput>;
export const assessmentQuizInput = z.object({
  course_id: uuid,
  lesson_id: uuid,
  course_title: z.string().min(1).max(160),
  level,
  module_title: z.string().max(160),
  lesson_title: z.string().min(1).max(160),
  lesson_text: z.string().max(1500),
  module_lessons: z.array(textBit).max(10),
});
export type AssessmentQuizInput = z.infer<typeof assessmentQuizInput>;
/** More questions for a published course's final exam (the day plan, docs/automation/agents-24x7.md A2). */
export const assessmentPoolInput = assessmentExamInput.extend({
  exam_id: uuid,
  exam_title: z.string().min(1).max(160),
  existing_count: z.number().int().min(0).max(200),
  existing_prompts: z.array(z.string().max(400)).max(200),
  count: z.number().int().min(1).max(20),
});
export type AssessmentPoolInput = z.infer<typeof assessmentPoolInput>;

/** The model's list is checked one question at a time in code (bad ones are dropped), so only its shape is fixed here. */
export const assessmentAnswer = z.object({ questions: z.array(z.unknown()).min(1).max(40) });

export const question = z.object({
  prompt: z.string().trim().min(5).max(400),
  multi: z.boolean(),
  options: z.array(z.object({ id: z.string().regex(/^[a-z0-9]{1,8}$/), text: z.string().trim().min(1).max(200) })).min(2).max(6),
  correct_option_ids: z.array(z.string()).min(1),
  explanation: z.string().trim().min(5).max(400),
});
export type Question = z.infer<typeof question>;

// ---------------------------------------------------------------------------
// Curriculum reviewer
// ---------------------------------------------------------------------------
export const curriculumReviewInput = z.object({
  course_id: uuid,
  course_title: z.string().min(1).max(160),
  course_updated_at: z.string().min(10).max(40),
  outline,
  /** A published course from the review rota (the day plan): the report is for reading, nothing to approve. */
  published: z.boolean().optional(),
});
export type CurriculumReviewInput = z.infer<typeof curriculumReviewInput>;

export const CRITERIA = ["outcomes_clear", "sequence", "assessment_alignment", "level_fit"] as const;
export type Criterion = (typeof CRITERIA)[number];
export const CRITERIA_TEXT: Record<Criterion, string> = {
  outcomes_clear: "The learning outcomes are specific and checkable (what a learner can do at the end).",
  sequence: "Modules and lessons go from basics to harder topics in a sensible order.",
  assessment_alignment: "Quizzes and exams test the stated outcomes.",
  level_fit: "The content matches the stated level (beginner, intermediate or advanced).",
};
export const curriculumAnswer = z.object({
  criteria: z.array(z.object({ id: z.enum(CRITERIA), pass: z.boolean(), note: z.string().trim().max(300).default("") }))
    .length(CRITERIA.length),
}).refine((v) => new Set(v.criteria.map((c) => c.id)).size === CRITERIA.length, { message: "each criterion once" });

// ---------------------------------------------------------------------------
// Instructor success
// ---------------------------------------------------------------------------
const instructorBase = {
  instructor_id: uuid,
  instructor_name: z.string().max(120).nullable(),
  ...revision,
};
export const instructorCheckInput = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("course"), course_id: uuid, course_title: z.string().min(1).max(160), outline, ...instructorBase }),
  z.object({ kind: z.literal("onboarding"), has_headline: z.boolean(), has_bio: z.boolean(), ...instructorBase }),
]);
export type InstructorCheckInput = z.infer<typeof instructorCheckInput>;
export const openingAnswer = z.object({ opening: z.string().trim().min(10).max(240) });

// ---------------------------------------------------------------------------
// Admissions advisor
// ---------------------------------------------------------------------------
export const catalogCourse = z.object({
  id: uuid, slug: z.string().max(120), title: z.string().max(160), level, outcomes: z.array(z.string().max(200)).max(6),
});
export const catalog = z.object({
  courses: z.array(catalogCourse).max(30),
  paths: z.array(z.object({ id: uuid, slug: z.string().max(120), title: z.string().max(160), level, course_ids: z.array(uuid).max(40) })).max(10),
});
export type Catalog = z.infer<typeof catalog>;
export const admissionsSuggestInput = z.object({
  user_id: uuid,
  first_name: z.string().max(60).nullable(),
  headline: z.string().max(160).nullable(),
  bio: z.string().max(600).nullable(),
  catalog,
  ...revision,
});
export type AdmissionsSuggestInput = z.infer<typeof admissionsSuggestInput>;
export const admissionsAnswer = z.object({
  course_ids: z.array(z.string()).min(1).max(2),
  note: z.string().trim().min(20).max(500),
});
