import { describe, expect, it } from "vitest";
import {
  brandCardSvg,
  cardFooter,
  checkPost,
  cleanHashtags,
  composePost,
  escapeLittleText,
  linkedinCommentary,
  parseHashtagInput,
  stripUrls,
  wrapText,
} from "../src/brand.js";

describe("hashtags", () => {
  it("strips #, drops invalid and duplicate tags, caps the count", () => {
    expect(cleanHashtags(["#AI", "ai", "Learn AI", "Up_skill", "#ML", "x-y"], 3)).toEqual(["AI", "Up_skill", "ML"]);
  });
  it("parses free text", () => {
    expect(parseHashtagInput("#AI, upskilling  #LearnAI")).toEqual(["AI", "upskilling", "LearnAI"]);
  });
});

describe("LinkedIn commentary", () => {
  it("escapes every reserved little-text character", () => {
    expect(escapeLittleText("a|b{c}d@e[f]g(h)i<j>k#l\\m*n_o~p")).toBe("a\\|b\\{c\\}d\\@e\\[f\\]g\\(h\\)i\\<j\\>k\\#l\\\\m\\*n\\_o\\~p");
  });
  it("keeps hashtags as hashtag elements after the escaped body", () => {
    expect(linkedinCommentary("New batch (Jan) starts!", ["AI", "#Upskilling"])).toBe("New batch \\(Jan\\) starts!\n\n#AI #Upskilling");
  });
  it("drops hashtag-only lines the model put in the body", () => {
    expect(linkedinCommentary("Hello world\n#AI #ML", [])).toBe("Hello world");
  });
});

describe("Instagram caption", () => {
  it("removes links and adds hashtags", () => {
    expect(composePost("instagram", "Join now at https://example.com/x today", ["AI"])).toBe("Join now at today\n\n#AI");
  });
  it("stripUrls tidies spaces", () => {
    expect(stripUrls("a https://x.y/z  b")).toBe("a b");
  });
});

describe("checkPost", () => {
  it("passes a normal post", () => {
    expect(checkPost("linkedin", { body: "A clear and useful post about AI.", hashtags: ["AI"] })).toEqual([]);
  });
  it("flags banned words, long captions and too many hashtags", () => {
    const problems = checkPost(
      "instagram",
      { body: `Guaranteed job! ${"x".repeat(2195)}`, hashtags: Array.from({ length: 11 }, (_, i) => `t${i}`) },
      ["guaranteed job"],
    );
    expect(problems.map((p) => p.field).sort()).toEqual(["body", "body", "body", "hashtags"]);
  });
});

describe("image card", () => {
  it("wraps text and adds an ellipsis when it runs out of lines", () => {
    expect(wrapText("one two three four five six", 9, 2)).toEqual(["one two", "three…"]);
    expect(wrapText("short", 20, 2)).toEqual(["short"]);
  });
  it("escapes text into a valid SVG", () => {
    const svg = brandCardSvg({ academyName: "AI <Academy>", headline: "Learn & build", label: "AI tip", color: "#123456", footer: "ai.example" });
    expect(svg).toContain("AI &lt;Academy&gt;");
    expect(svg).toContain("Learn &amp; build");
    expect(svg).not.toContain("<Academy>");
    expect(svg.startsWith("<svg")).toBe(true);
  });
  it("falls back to the default colour for anything that isn't a hex colour", () => {
    expect(brandCardSvg({ academyName: "A", headline: "B", label: "C", color: "red\" onload=\"x" })).toContain("#4F46E5");
  });
  it("footer is the host and path", () => {
    expect(cardFooter("https://www.ai-academy.in/courses/")).toBe("ai-academy.in/courses");
    expect(cardFooter(null)).toBeNull();
  });
});
