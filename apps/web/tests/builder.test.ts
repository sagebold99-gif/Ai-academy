import { describe, expect, it } from "vitest";
import {
  assignmentSchema,
  courseDetailsSchema,
  gradeSchema,
  lessonUpdateSchema,
  liveSessionSchema,
  liveSessionUpdateSchema,
  quizSaveSchema,
  submitAssignmentSchema,
  toIso,
  youtubeId,
} from "@/lib/validation/builder";

const uuid = "11111111-1111-4111-8111-111111111111";

describe("youtubeId", () => {
  it("accepts ids and common URL forms", () => {
    expect(youtubeId("dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(youtubeId("https://youtu.be/dQw4w9WgXcQ?t=3")).toBe("dQw4w9WgXcQ");
    expect(youtubeId("https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=x")).toBe("dQw4w9WgXcQ");
    expect(youtubeId("https://youtube.com/shorts/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(youtubeId("https://evil.example/watch?v=dQw4w9WgXcQ")).toBeNull();
  });
});

describe("toIso", () => {
  it("converts local wall time using the browser offset", () => {
    expect(toIso("2027-01-05T19:30", -330)).toBe("2027-01-05T14:00:00.000Z"); // IST
    expect(toIso("2027-01-05T19:30", 0)).toBe("2027-01-05T19:30:00.000Z");
  });
});

const lessonBase = {
  lessonId: uuid, title: "Intro", slug: "intro", kind: "video", duration_minutes: "10", pass_pct: "70",
  video_provider: "", video_ref: "", body_md: "", resources: "",
};

describe("lessonUpdateSchema", () => {
  it("normalises YouTube links to the id", () => {
    const r = lessonUpdateSchema.parse({ ...lessonBase, video_provider: "youtube", video_ref: "https://youtu.be/dQw4w9WgXcQ" });
    expect(r.video_ref).toBe("dQw4w9WgXcQ");
    expect(r.is_preview).toBe(false);
  });
  it("needs provider and ref together, and https for direct files", () => {
    expect(lessonUpdateSchema.safeParse({ ...lessonBase, video_ref: "abc" }).success).toBe(false);
    expect(lessonUpdateSchema.safeParse({ ...lessonBase, video_provider: "url" }).success).toBe(false);
    expect(lessonUpdateSchema.safeParse({ ...lessonBase, video_provider: "url", video_ref: "http://x.com/a.mp4" }).success).toBe(false);
    expect(lessonUpdateSchema.safeParse({ ...lessonBase, video_provider: "mux", video_ref: "x" }).success).toBe(false);
  });
  it("parses resources and rejects non-https links", () => {
    const r = lessonUpdateSchema.parse({ ...lessonBase, resources: "Slides | https://x.com/s.pdf\nhttps://y.com" });
    expect(r.resources).toEqual([{ label: "Slides", url: "https://x.com/s.pdf" }, { label: "https://y.com", url: "https://y.com" }]);
    expect(lessonUpdateSchema.safeParse({ ...lessonBase, resources: "Bad | javascript:alert(1)" }).success).toBe(false);
  });
});

describe("courseDetailsSchema", () => {
  const base = { courseId: uuid, title: "LLM apps", slug: "llm-apps", subtitle: "", description: "", level: "beginner", accent: "indigo",
    instructor_name: "", tags: "RAG, agents ,", outcomes: "Ship a RAG app\n\nEvaluate prompts", price_rupees: "1999.50" };
  it("splits tags and outcomes, keeps rupees exact", () => {
    const r = courseDetailsSchema.parse(base);
    expect(r.tags).toEqual(["rag", "agents"]);
    expect(r.outcomes).toEqual(["Ship a RAG app", "Evaluate prompts"]);
    expect(Math.round(r.price_rupees * 100)).toBe(199950);
  });
  it("rejects bad slugs and fractional paise", () => {
    expect(courseDetailsSchema.safeParse({ ...base, slug: "Bad Slug" }).success).toBe(false);
    expect(courseDetailsSchema.safeParse({ ...base, price_rupees: "1.005" }).success).toBe(false);
  });
});

describe("quizSaveSchema", () => {
  const q = { prompt: "2+2?", multi: false, options: [{ id: "a", text: "3" }, { id: "b", text: "4" }], correct_option_ids: ["b"], explanation: "" };
  it("accepts a valid quiz", () => {
    expect(quizSaveSchema.safeParse({ lessonId: uuid, questions: JSON.stringify([q]) }).success).toBe(true);
  });
  it("rejects unknown correct ids and two answers on single-choice", () => {
    expect(quizSaveSchema.safeParse({ lessonId: uuid, questions: JSON.stringify([{ ...q, correct_option_ids: ["z"] }]) }).success).toBe(false);
    expect(quizSaveSchema.safeParse({ lessonId: uuid, questions: JSON.stringify([{ ...q, correct_option_ids: ["a", "b"] }]) }).success).toBe(false);
    expect(quizSaveSchema.safeParse({ lessonId: uuid, questions: "not json" }).success).toBe(false);
  });
});

describe("live, assignments, grading", () => {
  it("requires https meeting links", () => {
    const base = { courseId: uuid, title: "Office hours", description: "", starts_at: "2027-01-05T19:30", tz: "-330", duration_minutes: "60", provider: "google_meet" };
    expect(liveSessionSchema.safeParse({ ...base, join_url: "https://meet.google.com/abc" }).success).toBe(true);
    expect(liveSessionSchema.safeParse({ ...base, join_url: "http://meet.google.com/abc" }).success).toBe(false);
  });
  it("changes a class by its own id, with the same checks, and never who can join", () => {
    const base = { sessionId: uuid, title: "Office hours", description: "", starts_at: "2027-01-05T19:30", tz: "-330", duration_minutes: "60", provider: "zoom", join_url: "https://zoom.us/j/1" };
    const r = liveSessionUpdateSchema.parse({ ...base, audience: "all", courseId: uuid });
    expect(toIso(r.starts_at, r.tz)).toBe("2027-01-05T14:00:00.000Z");
    expect(r).not.toHaveProperty("audience");
    expect(r).not.toHaveProperty("courseId");
    expect(liveSessionUpdateSchema.safeParse({ ...base, join_url: "http://zoom.us/j/1" }).success).toBe(false);
    expect(liveSessionUpdateSchema.safeParse({ ...base, sessionId: "x" }).success).toBe(false);
  });
  it("allows an empty due date", () => {
    const r = assignmentSchema.parse({ courseId: uuid, title: "Build it", instructions_md: "", lesson_id: "", due_at: "", tz: "0", max_points: "100", submission_kind: "text" });
    expect(r.lesson_id).toBeNull();
    expect(r.due_at).toBe("");
  });
  it("needs an answer or a link, and https links", () => {
    expect(submitAssignmentSchema.safeParse({ assignmentId: uuid, body_text: "", link_url: "" }).success).toBe(false);
    expect(submitAssignmentSchema.safeParse({ assignmentId: uuid, body_text: "", link_url: "http://x.com" }).success).toBe(false);
    expect(submitAssignmentSchema.safeParse({ assignmentId: uuid, body_text: "", link_url: "https://github.com/x" }).success).toBe(true);
  });
  it("reads the revision checkbox", () => {
    expect(gradeSchema.parse({ submissionId: uuid, points: "8", feedback: "", return_for_revision: "on" }).return_for_revision).toBe(true);
    expect(gradeSchema.parse({ submissionId: uuid, points: "8", feedback: "" }).return_for_revision).toBe(false);
  });
});
