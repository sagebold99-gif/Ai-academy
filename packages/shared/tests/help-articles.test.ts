import { describe, expect, it } from "vitest";
import { HELP_ARTICLES } from "../src/help-articles";
import { canAccess } from "../src/rbac";

// Ada links every answer to the article's page, so a page the reader can't open is a dead end (3-day test, Dec 27:
// she sent every learner to /affiliate, which only affiliates can open).
describe("help article links", () => {
  it("open for everyone the article is written for", () => {
    for (const a of HELP_ARTICLES) {
      const reader = a.audience === "all" || a.audience === "learner" ? ["student" as const] : [a.audience];
      expect(canAccess(a.href, reader), `${a.id} -> ${a.href}`).toBe(true);
    }
  });
  it("never send learners to the affiliate page", () => {
    expect(HELP_ARTICLES.find((a) => a.id === "affiliate")?.href).not.toBe("/affiliate");
  });
});
