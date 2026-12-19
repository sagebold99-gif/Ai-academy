import { describe, expect, it } from "vitest";
import {
  examAnswerSchema,
  examCreateSchema,
  examSaveSchema,
  examStatusSchema,
  examSubmitSchema,
  examUpdateSchema,
} from "@/lib/validation/builder";

const uuid = "11111111-1111-4111-8111-111111111111";
const base = {
  courseId: uuid,
  title: "Module 1 test",
  instructions_md: "",
  duration_minutes: "30",
  pass_pct: "60",
  max_attempts: "2",
  questions_per_attempt: "",
  shuffle_questions: "true",
  shuffle_options: "false",
  show_answers: "after_submit",
  opens_at: "",
  closes_at: "",
  tz: "-330",
};
const q = (over: Record<string, unknown> = {}) => ({
  prompt: "What does temperature control?",
  multi: false,
  points: 2,
  options: [{ id: "a", text: "Randomness" }, { id: "b", text: "Context length" }],
  correct_option_ids: ["a"],
  explanation: "",
  ...over,
});

describe("examCreateSchema", () => {
  it("parses form values", () => {
    const r = examCreateSchema.parse(base);
    expect(r).toMatchObject({ duration_minutes: 30, pass_pct: 60, max_attempts: 2, questions_per_attempt: null, shuffle_questions: true, shuffle_options: false, instructions_md: null });
  });
  it("checks limits and the time window", () => {
    expect(examCreateSchema.safeParse({ ...base, duration_minutes: "0" }).success).toBe(false);
    expect(examCreateSchema.safeParse({ ...base, duration_minutes: "601" }).success).toBe(false);
    expect(examCreateSchema.safeParse({ ...base, pass_pct: "101" }).success).toBe(false);
    expect(examCreateSchema.safeParse({ ...base, max_attempts: "21" }).success).toBe(false);
    expect(examCreateSchema.safeParse({ ...base, show_answers: "always" }).success).toBe(false);
    expect(examCreateSchema.safeParse({ ...base, opens_at: "2027-01-05T10:00", closes_at: "2027-01-05T09:00" }).success).toBe(false);
    expect(examCreateSchema.safeParse({ ...base, opens_at: "2027-01-05T10:00", closes_at: "2027-01-05T11:00" }).success).toBe(true);
    expect(examCreateSchema.parse({ ...base, questions_per_attempt: "10" }).questions_per_attempt).toBe(10);
  });
  it("update needs an exam id", () => {
    expect(examUpdateSchema.safeParse({ ...base, examId: uuid }).success).toBe(true);
    expect(examUpdateSchema.safeParse({ ...base, examId: "nope" }).success).toBe(false);
  });
  it("status is draft, published or archived", () => {
    expect(examStatusSchema.safeParse({ examId: uuid, status: "published" }).success).toBe(true);
    expect(examStatusSchema.safeParse({ examId: uuid, status: "deleted" }).success).toBe(false);
  });
});

describe("examSaveSchema", () => {
  const save = (qs: unknown) => examSaveSchema.safeParse({ examId: uuid, questions: JSON.stringify(qs) });
  it("accepts questions with points", () => {
    const r = examSaveSchema.parse({ examId: uuid, questions: JSON.stringify([q(), q({ multi: true, correct_option_ids: ["a", "b"] })]) });
    expect(r.questions[0]!.points).toBe(2);
  });
  it("defaults points to 1", () => {
    const noPoints = JSON.stringify([q({ points: undefined })]); // stringify drops the key
    expect(examSaveSchema.parse({ examId: uuid, questions: noPoints }).questions[0]!.points).toBe(1);
  });
  it("rejects bad questions", () => {
    expect(save([q({ points: 0 })]).success).toBe(false);
    expect(save([q({ points: 101 })]).success).toBe(false);
    expect(save([q({ correct_option_ids: ["a", "b"] })]).success).toBe(false); // single answer, two marked
    expect(save([q({ correct_option_ids: ["z"] })]).success).toBe(false);
    expect(save(Array.from({ length: 201 }, () => q())).success).toBe(false);
    expect(examSaveSchema.safeParse({ examId: uuid, questions: "{not json" }).success).toBe(false);
  });
});

describe("learner exam input", () => {
  it("answers are option id lists", () => {
    expect(examAnswerSchema.safeParse({ attemptId: uuid, questionId: uuid, optionIds: ["a", "b"] }).success).toBe(true);
    expect(examAnswerSchema.safeParse({ attemptId: uuid, questionId: uuid, optionIds: [] }).success).toBe(true);
    expect(examAnswerSchema.safeParse({ attemptId: uuid, questionId: uuid, optionIds: ["<script>"] }).success).toBe(false);
    expect(examAnswerSchema.safeParse({ attemptId: "x", questionId: uuid, optionIds: [] }).success).toBe(false);
  });
  it("hand-in maps question ids to option lists", () => {
    expect(examSubmitSchema.safeParse({ attemptId: uuid, answers: { [uuid]: ["a"] } }).success).toBe(true);
    expect(examSubmitSchema.safeParse({ attemptId: uuid }).success).toBe(true);
    expect(examSubmitSchema.safeParse({ attemptId: uuid, answers: { "not-a-uuid": ["a"] } }).success).toBe(false);
  });
});
