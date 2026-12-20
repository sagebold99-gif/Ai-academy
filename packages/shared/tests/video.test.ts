import { describe, expect, it } from "vitest";
import {
  checkReelCaption,
  checkYoutubeText,
  composeReelCaption,
  composeYoutubeDescription,
  formatDuration,
  SAFE_AREA,
  slideSvg,
  VIDEO,
  withUtm,
  youtubeTags,
  youtubeTitle,
} from "../src/video.js";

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

describe("YouTube text", () => {
  it("makes a one-line title under 100 characters without < or >", () => {
    expect(youtubeTitle("  Open <model>   tops a test ")).toBe("Open model tops a test");
    const long = youtubeTitle(`A headline ${"that keeps going ".repeat(10)}`);
    expect(long.length).toBeLessThanOrEqual(100);
    expect(long.endsWith("…")).toBe(true);
  });

  it("adds tracking tags to https links only", () => {
    expect(withUtm("https://academy.example/learn?x=1")).toBe(
      "https://academy.example/learn?x=1&utm_source=youtube&utm_medium=shorts&utm_campaign=ai-news");
    expect(withUtm("http://academy.example")).toBeNull();
    expect(withUtm("javascript:alert(1)")).toBeNull();
    expect(withUtm(null)).toBeNull();
  });

  it("writes a description with clickable sources, the academy link and the AI voice note", () => {
    const d = composeYoutubeDescription({
      body: "Open model tops a test. More at https://x.example/z",
      outlets: ["The Verge", "manual"],
      sourceUrls: ["https://verge.example/a", "http://plain.example/b", "https://bad.example/<x>"],
      cta: "Learn this at AI Academy. Link in bio.",
      link: "https://academy.example/?utm_source=youtube",
      hashtags: ["AI", "AINews", "LearnAI", "AIIndia"],
    });
    expect(d).toContain("Sources: The Verge\nhttps://verge.example/a");
    expect(d).not.toContain("plain.example");
    expect(d).not.toContain("x.example");
    expect(d).toContain("Learn this at AI Academy: https://academy.example/?utm_source=youtube");
    expect(d).not.toMatch(/link in bio/i);
    expect(d).toContain("Voice: AI-generated.");
    expect(d.trim().endsWith("#AI #AINews #LearnAI")).toBe(true);
    expect(d).not.toMatch(/[<>]/);
  });

  it("keeps tags unique and short", () => {
    expect(youtubeTags(["AI", "ai", "A", "#LearnAI"])).toEqual(["AI", "LearnAI"]);
  });

  it("checks title, description and banned words", () => {
    expect(checkYoutubeText("Fine title", "Fine description.")).toEqual([]);
    expect(checkYoutubeText("", "x").map((p) => p.message)).toContain("The YouTube title is empty");
    expect(checkYoutubeText("A <b>", "").length).toBe(1);
    expect(checkYoutubeText("Title", "A guaranteed job awaits", ["guaranteed job"])[0].message).toMatch(/guaranteed job/);
  });
});
