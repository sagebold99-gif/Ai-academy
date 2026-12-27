import { afterEach, describe, expect, it } from "vitest";
import { retryAfterSeconds, tryAgainIn } from "@/lib/limit-text";
import { tutorHourLimit } from "@/lib/ada/limits";

describe("limit messages", () => {
  it("counts the seconds left in a fixed window", () => {
    const start = Date.UTC(2026, 11, 27, 10, 0, 0);
    expect(retryAfterSeconds(3600, start + 1000)).toBe(3599);
    expect(retryAfterSeconds(60, start + 59_500)).toBe(1);
  });

  it("says how long to wait in plain words", () => {
    expect(tryAgainIn(30)).toBe("Please wait a minute and try again.");
    expect(tryAgainIn(12 * 60)).toBe("Please try again in about 12 minutes.");
    expect(tryAgainIn(5 * 3600)).toBe("Please try again in about 5 hours.");
  });
});

describe("tutor hourly limit", () => {
  const saved = process.env.LIMIT_TUTOR_PER_HOUR;
  afterEach(() => { process.env.LIMIT_TUTOR_PER_HOUR = saved; });

  it("defaults to 30 an hour and can be changed from the environment", () => {
    delete process.env.LIMIT_TUTOR_PER_HOUR;
    expect(tutorHourLimit()).toEqual({ bucket: "tutor.hour", max: 30, windowSeconds: 3600 });
    process.env.LIMIT_TUTOR_PER_HOUR = "50";
    expect(tutorHourLimit().max).toBe(50);
    process.env.LIMIT_TUTOR_PER_HOUR = "lots";
    expect(tutorHourLimit().max).toBe(30);
  });
});
