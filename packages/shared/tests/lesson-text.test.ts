import { describe, expect, it } from "vitest";
import { cleanLessonText, fitLessonText } from "../src/lesson-text.js";

const LESSON = [
  "Opening words.", "", "```practice", "title: Sort it", "---", "The hidden answer", "```", "", "### Detection", "A box for each object.",
  "", "```python", "print('kept')", "```", "", "### Tracking", "The same crate across video frames.",
].join("\n");

describe("lesson text for the agents", () => {
  it("drops interactive blocks and their answers, keeps prose and code", () => {
    const t = cleanLessonText(LESSON);
    expect(t).not.toContain("hidden answer");
    expect(t).toContain("print('kept')");
    expect(t).toContain("A box for each object.");
  });

  it("keeps a short lesson whole", () => {
    expect(fitLessonText(LESSON, "anything")).toBe(cleanLessonText(LESSON));
  });

  it("keeps the opening and the section the question is about when it must cut", () => {
    const long = `Opening.\n\n### Detection\n${"box ".repeat(400)}\n\n### Tracking\nCrates across video frames.`;
    const t = fitLessonText(long, "how does tracking work across frames?", 400);
    expect(t.length).toBeLessThanOrEqual(402);
    expect(t.startsWith("Opening.")).toBe(true);
    expect(t).toContain("Crates across video frames.");
  });

  it("starts from the top when the question names nothing", () => {
    const long = `Opening.\n\n### One\n${"first ".repeat(100)}\n\n### Two\n${"second ".repeat(100)}`;
    expect(fitLessonText(long, "explain this simply", 500)).toContain("first");
  });
});
