import { describe, expect, it } from "vitest";
import { aboutTheirRecords, aboutTheSite, lessonPath } from "@/lib/ada/lesson";

describe("which page is a lesson", () => {
  it("only /learn/<course>/<lesson>", () => {
    expect(lessonPath("/learn/computer-vision/the-map-of-vision-tasks")).toEqual({ course: "computer-vision", lesson: "the-map-of-vision-tasks" });
    for (const p of [null, "/learn/computer-vision", "/learn/a/b/c", "/learn/A/b", "/dashboard/orders", "/learn/a/b?x=1"]) expect(lessonPath(p)).toBeNull();
  });
});

describe("a message on a lesson page", () => {
  it("is about the lesson even when it says error, bug or human", () => {
    for (const m of ["What is the error rate here?", "How does human pose detection work?", "I don't understand this lesson", "Why does the model not work on blurry photos?"]) {
      expect(aboutTheSite(m), m).toBe(false);
    }
  });
  it("is about the site for money, access and things that don't load", () => {
    for (const m of ["I want a refund", "I paid but it is locked", "The video won't play", "The quiz does not submit", "Can I talk to a person?"]) {
      expect(aboutTheSite(m), m).toBe(true);
    }
  });
  it("looks up their records only when they ask about them", () => {
    expect(aboutTheirRecords("How do I get my certificate?")).toBe(true);
    expect(aboutTheirRecords("Explain this lesson with an example")).toBe(false);
  });
});
