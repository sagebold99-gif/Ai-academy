import { describe, expect, it } from "vitest";
import { TUTOR_PERSONA, thinkingLine } from "@/lib/tutor-persona";

describe("tutor persona", () => {
  it("always presents the tutor as an AI", () => {
    expect(TUTOR_PERSONA.role).toMatch(/\bAI\b/);
    expect(TUTOR_PERSONA.greeting).toMatch(/\bAI tutor\b/);
    expect(TUTOR_PERSONA.greeting).toContain(TUTOR_PERSONA.name);
    expect(TUTOR_PERSONA.smallPrint).toMatch(/is an AI/);
    expect(`${TUTOR_PERSONA.greeting} ${TUTOR_PERSONA.tagline}`).not.toMatch(/\b(I am|I'm) (a )?(human|person|real teacher)\b/i);
  });

  it("starters are short enough for one tap and long enough to pass the 5-character minimum", () => {
    for (const s of TUTOR_PERSONA.starters) {
      expect(s.length).toBeGreaterThanOrEqual(5);
      expect(s.length).toBeLessThanOrEqual(60);
    }
  });

  it("steps through the thinking lines, then stays on the last", () => {
    const p = { thinking: ["a", "b", "c"] as const };
    expect(thinkingLine(p, 0)).toBe("a");
    expect(thinkingLine(p, 2600)).toBe("b");
    expect(thinkingLine(p, 5100)).toBe("c");
    expect(thinkingLine(p, 60_000)).toBe("c");
    expect(thinkingLine({ thinking: [] }, 5000)).toBe("Thinking…");
  });
});
