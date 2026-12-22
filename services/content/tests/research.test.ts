import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { numbersIn, planProblems, researchPlanSchema, unsupportedNumbers, type ResearchPlan } from "../src/research/plan.js";
import { researchEncodeArgs } from "../src/research/render.js";
import { frameSvg, sceneBounds } from "../src/research/scenes.js";
import { arxivId, arxivQueryUrl, parseArxiv, parseHfDaily, rankPapers } from "../src/research/sources.js";
import { parseTopics, topicById } from "../src/research/topics.js";

const SAMPLES = join(__dirname, "..", "research-samples");
const samples = readdirSync(SAMPLES).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(join(SAMPLES, f), "utf8")));

const plan: ResearchPlan = researchPlanSchema.parse(samples[0].plan);

describe("research plan checks", () => {
  it("every saved sample passes the schema and the fact check against its paper", () => {
    expect(samples.length).toBeGreaterThanOrEqual(3);
    for (const s of samples) {
      const p = researchPlanSchema.parse(s.plan);
      expect(planProblems(p, `${s.paper.title}\n${s.paper.abstract}\n${s.source ?? ""}`)).toEqual([]);
    }
  });

  it("catches a number the paper doesn't contain", () => {
    const bad = structuredClone(plan);
    const chart = bad.scenes.find((s) => s.kind === "chart");
    if (chart?.kind !== "chart") throw new Error("sample needs a chart");
    chart.bars[0]!.value = 77.7;
    expect(unsupportedNumbers(bad, "the paper says 93% and 73%")).toContain("77.7");
  });

  it("accepts small counts written as words", () => {
    const p = structuredClone(plan);
    p.headline = "3 ideas";
    expect(unsupportedNumbers(p, "three ideas").includes("3")).toBe(false);
    expect(numbersIn(p)).toContain("3");
  });

  it("does not match a number inside a longer one", () => {
    const p = structuredClone(plan);
    p.headline = "8 tips";
    expect(unsupportedNumbers(p, "2026-18 and 98.8")).toContain("8");
  });
});

describe("paper sources", () => {
  const xml = `<feed><entry><id>http://arxiv.org/abs/2612.02851v1</id><published>2026-12-01T10:00:00Z</published>
    <title>LLM-Compiled Wiki vs. Vector RAG &amp; more</title><summary>We compare retrieval-augmented generation with a wiki.</summary>
    <author><name>Brian Wright</name></author></entry>
    <entry><id>http://arxiv.org/abs/2601.00001v2</id><published>2026-01-02T00:00:00Z</published><title>Old</title><summary>RAG</summary></entry></feed>`;

  it("parses arXiv's Atom answer", () => {
    const ps = parseArxiv(xml, "rag");
    expect(ps).toHaveLength(2);
    expect(ps[0]).toMatchObject({ id: "2612.02851", title: "LLM-Compiled Wiki vs. Vector RAG & more", published: "2026-12-01", authors: ["Brian Wright"], url: "https://arxiv.org/abs/2612.02851" });
    expect(arxivId("https://arxiv.org/pdf/2609.27287v3")).toBe("2609.27287");
  });

  it("ranks fresh, on-topic, upvoted papers first and drops old ones", () => {
    const t = topicById("rag")!;
    const ps = parseArxiv(xml, "rag");
    const votes = parseHfDaily([{ paper: { id: "2612.02851", upvotes: 12 } }, { paper: { id: "bad", upvotes: 1 } }]);
    expect(votes.get("2612.02851")).toBe(12);
    const ranked = rankPapers(ps, t, votes, new Date("2026-12-05T00:00:00Z"));
    expect(ranked.map((p) => p.id)).toEqual(["2612.02851"]);
    expect(ranked[0]!.upvotes).toBe(12);
  });

  it("builds an arXiv query from the topic's categories and keywords", () => {
    const u = new URL(arxivQueryUrl(topicById("fraud")!, 10));
    expect(u.host).toBe("export.arxiv.org");
    expect(u.searchParams.get("search_query")).toContain("cat:cs.LG");
    expect(u.searchParams.get("search_query")).toContain('abs:"anomaly detection"');
    expect(u.searchParams.get("sortBy")).toBe("submittedDate");
  });

  it("reads topic settings", () => {
    expect(parseTopics("fraud, nope ,agents").map((t) => t.id)).toEqual(["fraud", "agents"]);
    expect(parseTopics("")).toHaveLength(3);
  });
});

describe("animated scenes", () => {
  const v = { paper: samples[0].paper, plan };

  it("splits the timeline between scenes in the pauses", () => {
    expect(sceneBounds([{ start: 0, end: 4 }, { start: 4.4, end: 9 }], 10)).toEqual([0, 4.2, 10]);
  });

  it("draws every scene as SVG with escaped text", () => {
    const bounds = plan.scenes.map((_, i) => i * 5).concat(plan.scenes.length * 5);
    for (let i = 0; i < plan.scenes.length; i++) {
      const svg = frameSvg({ ...v, paper: { ...v.paper, org: "A & B <lab>" } }, bounds, i * 5 + 2.5, "RAG & retrieval");
      expect(svg.startsWith("<svg")).toBe(true);
      expect(svg).not.toMatch(/&(?!amp;|lt;|gt;|quot;)/);
    }
  });

  it("encodes raw frames from stdin with the voice and captions inside the Reels spec", () => {
    const a = researchEncodeArgs({ audio: "v.wav", ass: "c.ass", out: "o.mp4", duration: 60, barColor: "#22D3EE" });
    expect(a.slice(a.indexOf("-f"), a.indexOf("-f") + 2)).toEqual(["-f", "rawvideo"]);
    expect(a).toContain("pipe:0");
    expect(a).toContain("+faststart");
    expect(a.join(" ")).toContain("0x22D3EE");
  });
});
