import { describe, expect, it } from "vitest";
import { HELP_ARTICLES } from "@/lib/ada/knowledge";
import { searchHelp, tokens, visibleTo } from "@/lib/ada/search";

describe("Ada's help articles", () => {
  it("have unique ids and only same-site links", () => {
    const ids = HELP_ARTICLES.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const a of HELP_ARTICLES) {
      expect(a.href).toMatch(/^\/[a-z0-9/-]*$/);
      expect(a.body.length).toBeLessThan(1200);
    }
  });

  it("never mention secrets or internal-only setup", () => {
    const all = HELP_ARTICLES.map((a) => a.body).join(" ").toLowerCase();
    for (const word of ["secret", "api key", "token", "supabase", "vercel", "github", "hubk_"]) expect(all).not.toContain(word);
  });
});

describe("searchHelp", () => {
  it("finds the refund policy for refund questions", () => {
    expect(searchHelp("How do I get my money back?", "learner")[0]?.id).toBe("refunds");
    expect(searchHelp("refund", "visitor")[0]?.id).toBe("refunds");
  });

  it("finds payment problems", () => {
    expect(searchHelp("I paid but the course is not showing, money debited", "learner").map((a) => a.id)).toContain("payment-problem");
  });

  it("returns nothing for an empty or stop-word-only query", () => {
    expect(searchHelp("", "learner")).toEqual([]);
    expect(searchHelp("hi ada, can you", "learner")).toEqual([]);
  });

  it("keeps instructor and admin articles from learners and visitors", () => {
    for (const q of ["publish my course", "course builder lessons", "admin approvals inbox"]) {
      for (const a of searchHelp(q, "visitor", 10)) expect(a.audience).toBe("all");
      for (const a of searchHelp(q, "learner", 10)) expect(["all", "learner"]).toContain(a.audience);
    }
    expect(searchHelp("publish my course", "instructor").map((a) => a.id)).toContain("publish");
  });

  it("decides visibility by audience", () => {
    expect(visibleTo("visitor", { audience: "learner" })).toBe(false);
    expect(visibleTo("learner", { audience: "instructor" })).toBe(false);
    expect(visibleTo("instructor", { audience: "learner" })).toBe(true);
    expect(visibleTo("instructor", { audience: "admin" })).toBe(false);
    expect(visibleTo("admin", { audience: "admin" })).toBe(true);
  });

  it("tokenizes plainly", () => {
    expect(tokens("Certificates, refunds & the GST!")).toEqual(["certificate", "refund", "gst"]);
  });
});
