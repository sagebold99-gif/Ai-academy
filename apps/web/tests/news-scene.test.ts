import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { NEWS_SCENES, scenesFor, withScenes } from "@/lib/news-scene";
import { newsTopic } from "@/lib/news-topic";

const dir = path.resolve(__dirname, "../public/news-covers");
const story = (headline: string, summary = "") => ({ headline, summary, topic: newsTopic(headline, summary) });
const best = (headline: string, summary = "") => scenesFor(story(headline, summary))[0];

describe("news pictures", () => {
  it("has one file for each picture, and no spare file", () => {
    expect(readdirSync(dir).sort()).toEqual(Object.keys(NEWS_SCENES).map((s) => `${s}.svg`).sort());
  });

  it("keeps each file small, self-contained and described with the same words", () => {
    for (const [scene, words] of Object.entries(NEWS_SCENES)) {
      const svg = readFileSync(path.join(dir, `${scene}.svg`), "utf8");
      expect(svg.length).toBeLessThan(12_000);
      expect(svg).not.toMatch(/<script|<image|<foreignObject|href=|url\(/i);
      expect(svg).toContain(`<title>${words}</title>`);
    }
  });
});

describe("scenesFor", () => {
  it("shows what the headline is about", () => {
    expect(best("Frontier AI arrives in laptop-sized open models approximately 11 months later")).toBe("laptop");
    expect(best("Abandonment of safe medical advice by LLMs under patient resistance")).toBe("medical");
    expect(best("How Google builds a data center supply chain AI platform with ADK and MCP")).toBe("data-center");
    expect(best("Firecracker vs. GVisor for AI Agent Sandboxes")).toBe("sandbox");
    expect(best("Animating worlds")).toBe("animation");
  });

  it("shows the stop sign only when the story is about something no longer allowed", () => {
    expect(best("Did OpenAI just ban Codex from composing music through code?")).toBe("music-stop");
    expect(best("A new model composes music for films")).toBe("music");
  });

  it("falls back to the write-up, without its closing line for learners, and then to the topic", () => {
    expect(best("A Sonnet for Another Machine", "It is studying how multiple AI agents work together and what that means for alignment. For AI learners, music tools matter.")).toBe("agents");
    expect(best("Hello world")).toBe("news");
  });
});

describe("withScenes", () => {
  const rows = [
    story("OpenAI Codex now refuses to compose original music via MIDI, notation, and code"),
    story("Jensen Huang says Nvidia will now be a frontier AI model company"),
    story("Did OpenAI just ban Codex from composing music through code?"),
    story("Codex can no longer be used for composing music, users say; a ban on music"),
  ];

  it("doesn't repeat a picture within the three cards in view when another one fits", () => {
    const s = withScenes(rows).map((x) => x.scene);
    for (let i = 0; i + 2 < s.length; i++) expect(new Set(s.slice(i, i + 3)).size).toBe(3);
  });

  it("keeps the order, and a card keeps its picture when a newer story arrives", () => {
    const before = withScenes(rows.slice(1));
    const after = withScenes(rows);
    expect(after.map((x) => x.headline)).toEqual(rows.map((x) => x.headline));
    expect(after.slice(1).map((x) => x.scene)).toEqual(before.map((x) => x.scene));
  });
});
