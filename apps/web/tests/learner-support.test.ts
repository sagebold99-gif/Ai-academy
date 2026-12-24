import { describe, expect, it } from "vitest";
import { askQuestionSchema, moderateSchema, replySchema, sessionRequestSchema, sessionStatusQuerySchema, sessionUpdateSchema } from "@/lib/validation/support";

const U = "a0000000-0000-4000-8000-000000000001";

describe("course discussion input", () => {
  it("needs a real title and some detail", () => {
    expect(askQuestionSchema.safeParse({ courseId: U, courseSlug: "rag-basics", title: "Chunking PDF tables?", body: "Tables break when split." }).success).toBe(true);
    expect(askQuestionSchema.safeParse({ courseId: U, courseSlug: "rag-basics", title: "Hi", body: "Tables break when split." }).success).toBe(false);
    expect(askQuestionSchema.safeParse({ courseId: U, courseSlug: "../evil", title: "Chunking PDF tables?", body: "Tables break when split." }).success).toBe(false);
    expect(replySchema.safeParse({ threadId: U, body: " " }).success).toBe(false);
  });
  it("moderates a question or a reply, nothing else", () => {
    expect(moderateSchema.safeParse({ threadId: U, replyId: "", action: "pin" }).success).toBe(true);
    expect(moderateSchema.safeParse({ threadId: "", replyId: U, action: "hide" }).success).toBe(true);
    expect(moderateSchema.safeParse({ threadId: "", replyId: "", action: "hide" }).success).toBe(false);
    expect(moderateSchema.safeParse({ threadId: U, replyId: "", action: "delete" }).success).toBe(false);
  });
});

describe("1:1 sessions input", () => {
  it("takes a known kind and an optional course", () => {
    const r = sessionRequestSchema.parse({ kind: "mock_interview", courseId: "", note: "Practice for an ML role", preferred_times: "" });
    expect(r.courseId).toBeNull();
    expect(r.preferred_times).toBeNull();
    expect(sessionRequestSchema.safeParse({ kind: "massage", courseId: "", note: "Practice for an ML role", preferred_times: "" }).success).toBe(false);
  });
  it("booking needs a time and an https link", () => {
    const base = { requestId: U, tz: "-330", meeting_url: "", staff_note: "" };
    expect(sessionUpdateSchema.safeParse({ ...base, status: "scheduled", scheduled_local: "" }).success).toBe(false);
    expect(sessionUpdateSchema.safeParse({ ...base, status: "scheduled", scheduled_local: "2026-12-30T19:00" }).success).toBe(true);
    expect(sessionUpdateSchema.safeParse({ ...base, status: "declined", scheduled_local: "" }).success).toBe(true);
    expect(sessionUpdateSchema.safeParse({ ...base, status: "scheduled", scheduled_local: "2026-12-30T19:00", meeting_url: "http://x" }).success).toBe(false);
    expect(sessionStatusQuerySchema.parse({ status: "nope" }).status).toBe("requested");
  });
});
