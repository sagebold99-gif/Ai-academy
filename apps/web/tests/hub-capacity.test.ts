import { describe, expect, it } from "vitest";
import { freshCapacity, providersNear } from "@/lib/ops/hub-capacity";

describe("hub capacity on Admin > Agent team", () => {
  const row = (fetchedAt: string) => ({ day: "2026-12-24", fetched_at: fetchedAt, snapshot: {} });

  it("shows a check from the last 24 hours, nothing older", () => {
    const now = new Date("2026-12-24T12:00:00Z");
    expect(freshCapacity([row("2026-12-24T11:00:00Z")], now)?.day).toBe("2026-12-24");
    expect(freshCapacity([row("2026-12-23T11:00:00Z")], now)).toBeNull();
    expect(freshCapacity([], now)).toBeNull();
    expect(freshCapacity(null, now)).toBeNull();
    expect(freshCapacity([row("not a date")], now)).toBeNull();
  });

  it("lists providers near their free limit, marking credit ones", () => {
    const near = providersNear({
      providers: [
        { provider: "groq", model: "openai/gpt-oss-20b", routes: ["hub-fast"], paid_from: "free tier", requests_left: 8, tokens_left: 1000, used_share: 0.92 },
        { provider: "google", model: "gemini", routes: ["hub-json"], paid_from: "free tier", requests_left: 900, tokens_left: null, used_share: 0.1 },
        { provider: "cerebras", model: "llama", routes: ["hub-long"], paid_from: "credit", requests_left: 0, tokens_left: null, used_share: null },
      ],
    });
    expect(near).toEqual([
      { name: "groq openai/gpt-oss-20b", used: "92% used", credit: false },
      { name: "cerebras llama", used: "no requests left", credit: true },
    ]);
    expect(providersNear({})).toEqual([]);
  });
});
