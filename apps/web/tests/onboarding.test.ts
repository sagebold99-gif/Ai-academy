import { afterEach, describe, expect, it } from "vitest";
import { TRACK_EVENT, trackEvent } from "@/lib/analytics";
import { TOUR_STEPS, tourKey } from "@/lib/onboarding";

describe("onboarding tour", () => {
  it("has three steps: the course, Ada and progress", () => {
    expect(TOUR_STEPS.map((s) => s.target)).toEqual(["course", "ada", "progress"]);
    for (const s of TOUR_STEPS) expect(s.body).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u); // plain copy, no emoji
  });
  it("remembers per person", () => {
    expect(tourKey("u1")).not.toBe(tourKey("u2"));
  });
});

describe("trackEvent", () => {
  afterEach(() => { delete (globalThis as { window?: unknown }).window; });

  it("does nothing on the server", () => {
    expect(() => trackEvent("tour_started")).not.toThrow();
  });
  it("only fires a browser event, with the name and the given properties", () => {
    const target = new EventTarget();
    (globalThis as { window?: unknown }).window = target;
    const got: unknown[] = [];
    target.addEventListener(TRACK_EVENT, (e) => got.push((e as CustomEvent).detail));
    trackEvent("tour_skipped", { at_step: 2 });
    expect(got).toEqual([{ name: "tour_skipped", props: { at_step: 2 } }]);
  });
});
