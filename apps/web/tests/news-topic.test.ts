import { describe, expect, it } from "vitest";
import { hostOf, newsSeed, newsTopic, seededRandom, swipePositionText } from "@/lib/news-topic";

describe("newsTopic", () => {
  it("picks the topic from the headline", () => {
    expect(newsTopic("Firecracker vs. GVisor for AI Agent Sandboxes")).toBe("agents");
    expect(newsTopic("Anthropic employee confirms the model's paranoia about rules and guardrails")).toBe("safety");
    expect(newsTopic("New benchmark paper compares reasoning methods")).toBe("research");
    expect(newsTopic("Startup raises $2 billion in new funding")).toBe("business");
  });

  it("falls back to the summary when the headline says little", () => {
    expect(newsTopic("Animating worlds", "A preview of an animation suite where artists generate and edit video.")).toBe("creative");
  });

  it("weighs the headline over the summary", () => {
    expect(newsTopic("A new GPU for phones", "The model card says the model runs faster.")).toBe("hardware");
  });

  it("reads typographic hyphens like plain ones", () => {
    expect(newsTopic("Inside the build", "A new data\u2011center opens next year.")).toBe("hardware");
  });

  it("uses the general topic when nothing matches", () => {
    expect(newsTopic("Hello world")).toBe("general");
    expect(newsTopic("")).toBe("general");
  });

  it("gives the same answer every time, also when called twice in a row", () => {
    const a = newsTopic("Agents and agentic tools", "agents agents");
    expect(newsTopic("Agents and agentic tools", "agents agents")).toBe(a);
  });
});

describe("cover seeds", () => {
  it("is stable for an id and differs between ids", () => {
    expect(newsSeed("3f1c")).toBe(newsSeed("3f1c"));
    expect(newsSeed("3f1c")).not.toBe(newsSeed("3f1d"));
  });

  it("repeats the same numbers for the same seed, all between 0 and 1", () => {
    const a = seededRandom(42);
    const b = seededRandom(42);
    const first = [a(), a(), a(), a()];
    expect([b(), b(), b(), b()]).toEqual(first);
    for (const n of first) {
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThan(1);
    }
  });
});

describe("hostOf", () => {
  it("shows the site's name without www", () => {
    expect(hostOf("https://www.example.com/a/b?c=1")).toBe("example.com");
    expect(hostOf("not a url")).toBe("not a url");
  });
});

describe("swipePositionText", () => {
  it("counts one card at a time on a phone", () => {
    expect(swipePositionText({ first: 2, shown: 1, total: 11 })).toBe("3 of 11");
  });
  it("gives a range when several cards show", () => {
    expect(swipePositionText({ first: 0, shown: 3, total: 11 })).toBe("1 to 3 of 11");
    expect(swipePositionText({ first: 9, shown: 3, total: 11 })).toBe("10 to 11 of 11");
    expect(swipePositionText({ first: 10, shown: 3, total: 11 })).toBe("11 of 11");
  });
  it("says nothing for an empty row", () => {
    expect(swipePositionText({ first: 0, shown: 1, total: 0 })).toBe("");
  });
});
