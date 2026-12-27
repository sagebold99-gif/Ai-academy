import { describe, expect, it } from "vitest";
import { courseEmailsSchema, courseSlug, hideSuggestionSchema } from "@/lib/validation/suggestions";
import { saveSuggestCardSchema, saveSuggestEmailSchema } from "@/lib/validation/ops";

// Course suggestions for warm learners (migration 20270105000000, docs/automation/warm-learners.md).
describe("course suggestion forms", () => {
  it("reads the learner's tick as on or off, never anything else", () => {
    expect(courseEmailsSchema.parse({ on: "on" })).toEqual({ on: true });
    expect(courseEmailsSchema.parse({})).toEqual({ on: false });
    expect(courseEmailsSchema.parse({ on: "yes please" })).toEqual({ on: false });
  });

  it("accepts only a course slug for Not now and for noting a visit", () => {
    expect(hideSuggestionSchema.safeParse({ slug: "shipping-rag-to-production" }).success).toBe(true);
    for (const bad of ["", "../admin", "Shipping RAG", "a--b", "x".repeat(121), "rag?x=1"]) {
      expect(hideSuggestionSchema.safeParse({ slug: bad }).success).toBe(false);
      expect(courseSlug.safeParse(bad).success).toBe(false);
    }
  });

  it("keeps the admin switches off unless ticked", () => {
    expect(saveSuggestCardSchema.parse({})).toEqual({ inApp: false });
    expect(saveSuggestCardSchema.parse({ inApp: "on" })).toEqual({ inApp: true });
  });

  it("checks the email's subject and text, and stores line breaks as typed", () => {
    const ok = saveSuggestEmailSchema.parse({ subject: "  Next: {course} ", body: "Have a look at {course}.\r\n\r\nNo rush.", enabled: "on" });
    expect(ok).toEqual({ subject: "Next: {course}", body: "Have a look at {course}.\n\nNo rush.", enabled: true });
    expect(saveSuggestEmailSchema.safeParse({ subject: "Hi", body: "Have a look at the course page." }).success).toBe(false);
    expect(saveSuggestEmailSchema.safeParse({ subject: "A next step", body: "short" }).success).toBe(false);
    expect(saveSuggestEmailSchema.parse({ subject: "A next step", body: "Have a look at the course page." }).enabled).toBe(false);
  });
});
