import { describe, expect, it } from "vitest";
import { change, clickRate, parseSearchNumbers, positionText, rowLabel, rowsOf, weekLabel } from "@/lib/search-numbers";

// Admin > Search numbers (migration 20270106180000, docs/search-numbers.md).
const answer = {
  state: { last_run_at: "2026-12-31T03:12:00Z", last_ok_at: "2026-12-31T03:12:00Z", last_error: null },
  weeks: [
    { week_start: "2026-12-21", clicks: 2, impressions: 3, position: 16.33 },
    { week_start: "2026-12-14", clicks: 0, impressions: 0, position: null },
  ],
  latest: "2026-12-21",
  rows: [
    { kind: "query", key: "llm engineering course", clicks: 0, impressions: 1, position: 47 },
    { kind: "query", key: "ship ai academy", clicks: 2, impressions: 2, position: 1 },
    { kind: "page", key: "https://shipaiacademy.com/courses/intro-to-llm-engineering", clicks: 0, impressions: 1, position: 47 },
    { kind: "country", key: "gbr", clicks: 0, impressions: 1, position: 47 },
    { kind: "device", key: "DESKTOP", clicks: 2, impressions: 3, position: 16.3 },
  ],
};

describe("search numbers", () => {
  it("reads the database's answer and refuses anything else", () => {
    const n = parseSearchNumbers(answer);
    expect(n?.weeks).toHaveLength(2);
    expect(n?.weeks[1]?.position).toBeNull();
    expect(parseSearchNumbers(null)).toBeNull();
    expect(parseSearchNumbers({ ...answer, weeks: [{ week_start: "last week", clicks: 1, impressions: 1, position: 1 }] })).toBeNull();
    expect(parseSearchNumbers({ ...answer, rows: [{ kind: "hour", key: "12", clicks: 1, impressions: 1, position: 1 }] })).toBeNull();
    // A database that has never run the read gives no state row.
    expect(parseSearchNumbers({ state: null, weeks: [], latest: null, rows: [] })?.state.last_run_at).toBeNull();
  });

  it("orders a kind's rows by clicks, then by how often they were shown", () => {
    const n = parseSearchNumbers(answer)!;
    expect(rowsOf(n, "query").map((r) => r.key)).toEqual(["ship ai academy", "llm engineering course"]);
    expect(rowsOf(n, "query", 1)).toHaveLength(1);
    expect(rowsOf(n, "device")).toHaveLength(1);
  });

  it("shows rates, positions and changes in plain figures", () => {
    expect(clickRate(2, 3)).toBe("66.7%");
    expect(clickRate(0, 0)).toBe("–");
    expect(positionText(16.33)).toBe("16.3");
    expect(positionText(null)).toBe("–");
    expect(change(5, 2)).toBe("+3");
    expect(change(2, 5)).toBe("-3");
    expect(change(2, 2)).toBeNull();
    expect(change(2, undefined)).toBeNull();
  });

  it("names a week by its Monday and Sunday", () => {
    expect(weekLabel("2026-12-21")).toBe("21 Dec to 27 Dec 2026");
    expect(weekLabel("2026-12-28")).toBe("28 Dec to 3 Jan 2027");
    expect(weekLabel("nonsense")).toBe("nonsense");
  });

  it("labels pages by their path, countries by name and devices in plain words", () => {
    expect(rowLabel("page", "https://shipaiacademy.com/courses/intro-to-llm-engineering")).toBe("/courses/intro-to-llm-engineering");
    expect(rowLabel("page", "https://shipaiacademy.com/")).toBe("/");
    expect(rowLabel("page", "not a link")).toBe("not a link");
    expect(rowLabel("country", "ind")).toBe("India");
    expect(rowLabel("country", "zzz")).toBe("ZZZ");
    expect(rowLabel("device", "MOBILE")).toBe("Phone");
    expect(rowLabel("query", "rag course")).toBe("rag course");
  });
});
