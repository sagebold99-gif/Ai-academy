import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Markdown } from "@/components/markdown";
import { evaluate, formatCalc, parseBlock, runCalc, type CalcBlock } from "@/lib/lms/blocks";

vi.mock("next/navigation", () => ({ usePathname: () => "/learn/c/l" }));

const SCENARIO = `title: A demo on Thursday
Meera asks for a **demo**.
? What do you say?
- [best] Offer a walkthrough of real cases
  > She sees progress.
  > You keep the scope open.
- [poor] Promise it
  > You own a date you can't meet.`;
const CALC = `title: Cost of delay
input: late | Late shipments a day | 0 | 500 | 10 | 100
input: fine | Fine for each | 0 | 2000 | 50 | 500
output: day = late * fine | Per day | inr
output: month = day * 26 | Per month | inr`;

describe("lesson blocks", () => {
  it("parses a scenario with multi-line feedback", () => {
    const b = parseBlock("scenario", SCENARIO);
    expect(b).toMatchObject({ question: "What do you say?", body: "Meera asks for a **demo**.",
      options: [{ rating: "best", feedback: "She sees progress.\nYou keep the scope open." }, { rating: "poor" }] });
  });
  it("rejects blocks that would mislead a learner", () => {
    expect(parseBlock("scenario", SCENARIO.replace("[best]", "[ok]"))).toBeNull();
    expect(parseBlock("scenario", SCENARIO.replace("  > You own a date you can't meet.", ""))).toBeNull();
    expect(parseBlock("scenario", "no title here")).toBeNull();
    expect(parseBlock("practice", "title: x\nprompt only")).toBeNull();
    expect(parseBlock("calc", CALC.replace("day * 26", "dya * 26"))).toBeNull();
    expect(parseBlock("calc", CALC.replace("| 100", "| 900"))).toBeNull();
  });
  it("runs calculators in order", () => {
    const b = parseBlock("calc", CALC) as CalcBlock;
    expect(runCalc(b, { late: 10, fine: 100 })).toEqual([1000, 26000]);
  });
  it("evaluates arithmetic only", () => {
    const s = new Map([["a", 10]]);
    expect(evaluate("2 + 3 * (a - 4) / 2", s)).toBe(11);
    expect(evaluate("-a + max(1, 2, ceil(2.1))", s)).toBe(-7);
    for (const bad of ["a +", "alert(1)", "constructor", "a b", "a.b", "toString(1)", ""]) expect(() => evaluate(bad, s)).toThrow();
  });
  it("formats Indian rupees and hides impossible results", () => {
    expect(formatCalc(1234567, "inr")).toBe("₹12,34,567");
    expect(formatCalc(1 / 0, "inr")).toBe("–");
  });
});

const [sceneTitle, ...sceneRest] = SCENARIO.split("\n");
const SCENE = [sceneTitle, "src: /scenes/saying-no.mp4", "ask: 24.9", "reply: 26.54", ...sceneRest].join("\n");
describe("scene blocks", () => {
  it("reads the video, its two times and the choices", () => {
    expect(parseBlock("scene", SCENE)).toMatchObject({ kind: "scene", src: "/scenes/saying-no.mp4", ask: 24.9, reply: 26.54, body: "Meera asks for a **demo**." });
  });
  it("refuses other sites, other folders and times that don't work", () => {
    for (const [a, b] of [["/scenes/saying-no.mp4", "https://evil.example/x.mp4"], ["/scenes/saying-no.mp4", "/scenes/../x.mp4"], ["ask: 24.9", "ask: 0"], ["ask: 24.9", "ask: 30"], ["reply: 26.54", "reply: soon"], ["src: /scenes/saying-no.mp4\n", ""]]) {
      expect(parseBlock("scene", SCENE.replace(a, b))).toBeNull();
    }
  });
});

const VIDEOQUIZ = `title: Picking a first metric
src: https://videos.shipaiacademy.com/sample/metric.mp4
poster: https://videos.shipaiacademy.com/sample/metric.jpg
at: 12.5
? Which number do you track first?
- [best] Orders that arrive late
  > The team already argues about it.
- [poor] Model accuracy
  > Nobody outside the team feels it.
at: 40
? Who hears the result first?
- [ok] The whole company
  > Too early to be loud.
- [best] The sponsor
  > They asked the question.`;
describe("videoquiz blocks", () => {
  it("reads the video, the poster and each cue", () => {
    expect(parseBlock("videoquiz", VIDEOQUIZ)).toMatchObject({
      kind: "videoquiz", src: "https://videos.shipaiacademy.com/sample/metric.mp4", poster: "https://videos.shipaiacademy.com/sample/metric.jpg",
      cues: [{ at: 12.5, question: "Which number do you track first?", options: [{ rating: "best", feedback: "The team already argues about it." }, { rating: "poor" }] },
        { at: 40, question: "Who hears the result first?" }],
    });
  });
  it("treats the poster as optional", () => {
    const b = parseBlock("videoquiz", VIDEOQUIZ.replace(/^poster: .*\n/m, ""));
    expect(b).toMatchObject({ kind: "videoquiz", poster: null });
  });
  it("refuses other hosts and plain http", () => {
    for (const [a, b] of [
      ["https://videos.shipaiacademy.com/sample/metric.mp4", "https://evil.example/metric.mp4"],
      ["https://videos.shipaiacademy.com/sample/metric.mp4", "http://videos.shipaiacademy.com/sample/metric.mp4"],
      ["https://videos.shipaiacademy.com/sample/metric.mp4", "https://videos.shipaiacademy.com@evil.example/metric.mp4"],
      ["https://videos.shipaiacademy.com/sample/metric.mp4", "/scenes/metric.mp4"],
      ["https://videos.shipaiacademy.com/sample/metric.jpg", "https://evil.example/metric.jpg"],
      ["src: https://videos.shipaiacademy.com/sample/metric.mp4\n", ""],
    ]) expect(parseBlock("videoquiz", VIDEOQUIZ.replace(a, b))).toBeNull();
  });
  it("refuses times that don't rise and cues without a [best]", () => {
    expect(parseBlock("videoquiz", VIDEOQUIZ.replace("at: 40", "at: 10"))).toBeNull();
    expect(parseBlock("videoquiz", VIDEOQUIZ.replace("at: 40", "at: 12.5"))).toBeNull();
    expect(parseBlock("videoquiz", VIDEOQUIZ.replace("at: 12.5", "at: 0"))).toBeNull();
    expect(parseBlock("videoquiz", VIDEOQUIZ.replace("at: 40", "at: soon"))).toBeNull();
    expect(parseBlock("videoquiz", VIDEOQUIZ.replace("- [best] The sponsor", "- [ok] The sponsor"))).toBeNull();
    expect(parseBlock("videoquiz", VIDEOQUIZ.replace("  > They asked the question.", ""))).toBeNull();
    expect(parseBlock("videoquiz", VIDEOQUIZ.split("\nat: 12.5")[0])).toBeNull();
  });
});

describe("markdown rendering", () => {
  const html = (md: string) => renderToStaticMarkup(createElement(Markdown, null, md));
  it("renders blocks as controls and hides the feedback until a choice", () => {
    const out = html("Before\n\n```scenario\n" + SCENARIO + "\n```\n\nAfter");
    expect(out).toContain("Your call");
    expect(out).toContain("<strong>demo</strong>");
    expect(out).not.toContain("She sees progress");
  });
  it("renders a scene without giving away the replies", () => {
    const out = html("```scene\n" + SCENE + "\n```");
    expect(out).toContain('poster="/scenes/saying-no.jpg"');
    expect(out).toContain("Read the transcript");
    expect(out).not.toContain("Offer a walkthrough");
  });
  it("renders a video quiz with its questions listed but no answers", () => {
    const out = html("```videoquiz\n" + VIDEOQUIZ + "\n```");
    expect(out).toContain('src="https://videos.shipaiacademy.com/sample/metric.mp4"');
    expect(out).toContain('poster="https://videos.shipaiacademy.com/sample/metric.jpg"');
    expect(out).toContain("2 questions in this video");
    expect(out).toContain("Who hears the result first?");
    expect(out).not.toContain("Orders that arrive late");
    expect(out).not.toContain("They asked the question");
  });
  it("shows a broken block as text and leaves ordinary code alone", () => {
    expect(html("```scenario\nbroken\n```")).toContain("broken");
    expect(html("```python\nx = 1\n```")).toMatch(/<pre[^]*hljs/);
  });
});
