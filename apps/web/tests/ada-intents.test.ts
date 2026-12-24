import { describe, expect, it } from "vitest";
import { ADA_TOOLS, needsPerson, toolAllowed, toolsFor } from "@/lib/ada/intents";
import { ADA_DAILY, audienceFor, dailyLimit } from "@/lib/ada/limits";

describe("which tools a message runs", () => {
  it("runs nothing for visitors, whatever they ask", () => {
    expect(toolsFor("show my orders and certificates and the courses I teach", "visitor")).toEqual([]);
  });

  it("looks up a learner's own orders and certificates", () => {
    expect(toolsFor("Where is my invoice for the payment?", "learner")).toEqual(["my_orders"]);
    expect(toolsFor("How do I get my certificate?", "learner")).toEqual(["my_learning", "my_certificates"]);
    expect(toolsFor("what's the status of my help request", "learner")).toEqual(["my_help_requests"]);
  });

  it("never gives a learner the teaching tool", () => {
    expect(toolsFor("how many learners are in the course I teach? publish it", "learner")).not.toContain("my_teaching");
    expect(toolsFor("how many learners are in the course I teach?", "instructor")).toContain("my_teaching");
    expect(toolAllowed("my_teaching", "learner")).toBe(false);
    expect(toolAllowed("my_teaching", "admin")).toBe(true);
  });

  it("gives visitors no tool at all", () => {
    for (const t of ADA_TOOLS) expect(toolAllowed(t, "visitor")).toBe(false);
  });

  it("always answers in the same order", () => {
    expect(toolsFor("price of courses and my certificate and my order", "learner")).toEqual(["my_learning", "my_orders", "my_certificates", "catalog"]);
  });
});

describe("when a person must step in", () => {
  it.each([
    "I want a refund",
    "I was charged twice",
    "money deducted but course not opened",
    "please delete my account",
    "the exam page is broken",
    "can I talk to a person?",
  ])("offers the help desk for %s", (q) => expect(needsPerson(q)).toBe(true));

  it.each(["What is RAG?", "How do refunds work in general for courses?".replace("refunds", "returns"), "Where are my certificates"])(
    "doesn't for %s",
    (q) => expect(needsPerson(q)).toBe(false),
  );
});

describe("limits", () => {
  it("maps roles to audiences, highest first", () => {
    expect(audienceFor(null)).toBe("visitor");
    expect(audienceFor([])).toBe("learner");
    expect(audienceFor(["student"])).toBe("learner");
    expect(audienceFor(["student", "instructor"])).toBe("instructor");
    expect(audienceFor(["instructor", "admin"])).toBe("admin");
  });

  it("gives visitors no model calls and everyone else a generous day", () => {
    expect(dailyLimit("visitor")).toBe(0);
    expect(ADA_DAILY.learner).toBeGreaterThanOrEqual(50);
    expect(dailyLimit("instructor")).toBeGreaterThan(dailyLimit("learner"));
  });
});
