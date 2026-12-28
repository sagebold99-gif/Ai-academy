import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { COURSE_ART, courseArt } from "@/lib/lms/course-art";

const dir = path.resolve(__dirname, "../public/covers");

describe("course cover pictures", () => {
  it("has one file for each listed course, and no file that no course uses", () => {
    expect(readdirSync(dir).sort()).toEqual(Object.keys(COURSE_ART).map((slug) => `${slug}.svg`).sort());
  });

  it("keeps each file small, self-contained and described", () => {
    for (const [slug, alt] of Object.entries(COURSE_ART)) {
      const svg = readFileSync(path.join(dir, `${slug}.svg`), "utf8");
      expect(svg.length).toBeLessThan(20_000);
      expect(svg).not.toMatch(/<script|<image|<foreignObject|href=|url\(/i);
      expect(alt.length).toBeGreaterThan(20);
    }
  });

  it("gives nothing for a course without a picture", () => {
    expect(courseArt("intro-to-llm-engineering")).toBeNull();
    expect(courseArt("constructor")).toBeNull();
    expect(courseArt(undefined)).toBeNull();
    expect(courseArt("data-science")?.src).toBe("/covers/data-science.svg");
  });
});
