import { describe, expect, it } from "vitest";
import { checkReelCaption, composeReelCaption, formatDuration, SAFE_AREA, slideSvg, VIDEO } from "../src/video.js";

const brand = { academyName: "AI Academy", color: "#4F46E5", footer: "academy.example.in" };

describe("slides", () => {
  it("draws every card at 1080x1920 with escaped text", () => {
    for (const s of [
      { kind: "title", label: "AI news", headline: "Open <model> & friends top a test" },
      { kind: "point", index: 2, total: 3, text: "It runs on a single graphics card, which keeps costs low" },
      { kind: "end", line: "Open model tops a test", cta: "Learn this at AI Academy. Link in bio." },
    ] as const) {
      const svg = slideSvg(s, brand);
      expect(svg).toContain(`width="${VIDEO.width}" height="${VIDEO.height}"`);
      expect(svg).not.toMatch(/<model>/);
    }
    expect(slideSvg({ kind: "title", label: "AI news", headline: "A & B" }, brand)).toContain("A &amp; B");
  });

  it("keeps text inside the safe area", () => {
    const svg = slideSvg({ kind: "point", index: 1, total: 3, text: "word ".repeat(60) }, brand);
    const ys = [...svg.matchAll(/<text x="(\d+)" y="(\d+)"/g)].map((m) => [Number(m[1]), Number(m[2])] as const);
    for (const [x, y] of ys) {
      expect(x).toBeGreaterThanOrEqual(SAFE_AREA.left);
      expect(y).toBeGreaterThanOrEqual(SAFE_AREA.top);
      expect(y).toBeLessThan(1240);
    }
  });

  it("falls back to the default colour for a bad one", () => {
    expect(slideSvg({ kind: "end", line: "x", cta: "y" }, { ...brand, color: "red" })).toContain("#4F46E5");
  });
});

describe("Reel captions", () => {
  it("adds sources, the call to action, the AI voice note and hashtags, and drops links", () => {
    const c = composeReelCaption({
      body: "A free model topped a coding test. Read more at https://example.com/x",
      outlets: ["Hugging Face", "Hugging Face", "manual", "OpenAI News"],
      cta: "Learn this at AI Academy. Link in bio.",
      hashtags: ["#AI", "LearnAI", "bad tag"],
    });
    expect(c).toBe(
      "A free model topped a coding test. Read more at\n\nSources: Hugging Face, OpenAI News\n\nLearn this at AI Academy. Link in bio.\n\nVoice: AI-generated.\n\n#AI #LearnAI",
    );
  });

  it("checks limits and banned words", () => {
    expect(checkReelCaption("A fine caption about AI.", ["AI"])).toEqual([]);
    expect(checkReelCaption("x".repeat(2300), []).map((p) => p.message)).toContain("Caption is over 2200 characters");
    expect(checkReelCaption("Get a GUARANTEED JOB now", [], ["guaranteed job"]).map((p) => p.message)).toEqual(["Uses words the brand avoids: guaranteed job"]);
    expect(checkReelCaption("short", []).length).toBe(1);
  });

  it("formats durations", () => {
    expect(formatDuration(41.5)).toBe("0:42");
    expect(formatDuration(null)).toBe("");
  });
});
