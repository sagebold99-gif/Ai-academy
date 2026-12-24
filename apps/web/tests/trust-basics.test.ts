import { describe, expect, it } from "vitest";
import { isTestCourse } from "@/lib/lms/format";
import { instructorProfileSchema, reviewSubmitSchema } from "@/lib/validation/builder";
import { reviewDecideSchema, reviewStatusQuerySchema } from "@/lib/validation/ops";

const C = "a0000000-0000-4000-8000-000000000001";

describe("test courses stay out of the catalog", () => {
  it("spots [TEST] titles and test- slugs", () => {
    expect(isTestCourse({ title: "[TEST] Functional test course", slug: "test-functional-course" })).toBe(true);
    expect(isTestCourse({ title: "  [test] lower case", slug: "x" })).toBe(true);
    expect(isTestCourse({ title: "Draft", slug: "test-only" })).toBe(true);
  });
  it("leaves real courses alone", () => {
    expect(isTestCourse({ title: "Shipping RAG to Production", slug: "shipping-rag-to-production" })).toBe(false);
    expect(isTestCourse({ title: "Testing LLM apps", slug: "testing-llm-apps" })).toBe(false);
  });
});

describe("instructor profile", () => {
  it("turns empty fields into null so the section can be cleared", () => {
    const r = instructorProfileSchema.parse({ courseId: C, headline: " ", bio: "", link_url: "" });
    expect(r).toEqual({ courseId: C, headline: null, bio: null, link_url: null });
  });
  it("needs https links and a real bio", () => {
    expect(instructorProfileSchema.safeParse({ courseId: C, headline: "", bio: "", link_url: "http://x.in" }).success).toBe(false);
    expect(instructorProfileSchema.safeParse({ courseId: C, headline: "", bio: "too short", link_url: "" }).success).toBe(false);
    expect(instructorProfileSchema.safeParse({ courseId: C, headline: "AI engineer", bio: "Builds LLM systems in production.", link_url: "https://example.org" }).success).toBe(true);
  });
});

describe("reviews", () => {
  it("takes 1 to 5 stars and at least 20 characters", () => {
    expect(reviewSubmitSchema.safeParse({ courseId: C, rating: "5", body: "Clear labs and useful evals module." }).success).toBe(true);
    expect(reviewSubmitSchema.safeParse({ courseId: C, rating: "0", body: "Clear labs and useful evals module." }).success).toBe(false);
    expect(reviewSubmitSchema.safeParse({ courseId: C, rating: "6", body: "Clear labs and useful evals module." }).success).toBe(false);
    expect(reviewSubmitSchema.safeParse({ courseId: C, rating: "4", body: "short" }).success).toBe(false);
  });
  it("admin tab and decision", () => {
    expect(reviewStatusQuerySchema.parse({}).status).toBe("pending");
    expect(reviewStatusQuerySchema.parse({ status: "bogus" }).status).toBe("pending");
    expect(reviewDecideSchema.safeParse({ reviewId: C, decision: "delete" }).success).toBe(false);
  });
});
