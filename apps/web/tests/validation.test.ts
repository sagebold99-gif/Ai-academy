import { describe, expect, it } from "vitest";
import { normalisePhone, profileUpdateSchema } from "@/lib/validation/profile";
import { otpVerifySchema } from "@/lib/validation/auth";
import { setRoleSchema, userSearchSchema } from "@/lib/validation/admin";
import { formatINR } from "@/lib/utils";
import {
  agentRouteSchema, askTutorSchema, decideDraftSchema, decideTaskSchema, helpTicketSchema, istMondays, llmBudgetSchema, makePlanSchema, requestDraftSchema,
  saveLearnSettingsSchema, saveMemorySchema, updatePlanItemSchema,
} from "@/lib/validation/ops";

const base = { full_name: "Asha Rao", headline: "", bio: "", avatar_url: "", phone_e164: "", state_code: "", gstin: "" };

describe("profileUpdateSchema", () => {
  it("turns blanks into nulls", () => {
    const r = profileUpdateSchema.parse(base);
    expect(r).toMatchObject({ full_name: "Asha Rao", headline: null, phone_e164: null, gstin: null });
  });
  it("normalises Indian mobiles to E.164", () => {
    expect(normalisePhone("98765 43210")).toBe("+919876543210");
    expect(normalisePhone("09876543210")).toBe("+919876543210");
    expect(normalisePhone("+14155550100")).toBe("+14155550100");
    expect(normalisePhone("12345")).toBeNull();
    expect(profileUpdateSchema.safeParse({ ...base, phone_e164: "12345" }).success).toBe(false);
  });
  it("requires https avatars", () => {
    expect(profileUpdateSchema.safeParse({ ...base, avatar_url: "http://x.com/a.png" }).success).toBe(false);
    expect(profileUpdateSchema.safeParse({ ...base, avatar_url: "javascript:alert(1)" }).success).toBe(false);
    expect(profileUpdateSchema.safeParse({ ...base, avatar_url: "https://x.com/a.png" }).success).toBe(true);
  });
  it("validates GSTIN and its state prefix", () => {
    expect(profileUpdateSchema.parse({ ...base, gstin: "27abcde1234f1z5", state_code: "27" }).gstin).toBe("27ABCDE1234F1Z5");
    expect(profileUpdateSchema.safeParse({ ...base, gstin: "27ABCDE1234F1Z5", state_code: "29" }).success).toBe(false);
    expect(profileUpdateSchema.safeParse({ ...base, gstin: "NOTAGSTIN" }).success).toBe(false);
  });
  it("strips unknown keys (no mass assignment of is_suspended/email)", () => {
    const r = profileUpdateSchema.parse({ ...base, is_suspended: false, email: "x@y.z", id: "abc" });
    expect(Object.keys(r)).not.toContain("is_suspended");
    expect(Object.keys(r)).not.toContain("email");
    expect(Object.keys(r)).not.toContain("id");
  });
});

describe("auth + admin schemas", () => {
  it("otp", () => {
    expect(otpVerifySchema.safeParse({ email: " A@B.IN ", token: "123456" }).data?.email).toBe("a@b.in");
    expect(otpVerifySchema.safeParse({ email: "a@b.in", token: "12ab56" }).success).toBe(false);
  });
  it("setRole rejects unknown roles and non-uuid targets", () => {
    expect(setRoleSchema.safeParse({ userId: "00000000-0000-4000-8000-000000000000", role: "superadmin", grant: "true" }).success).toBe(false);
    expect(setRoleSchema.safeParse({ userId: "1 or 1=1", role: "admin", grant: "true" }).success).toBe(false);
    expect(setRoleSchema.parse({ userId: "00000000-0000-4000-8000-000000000000", role: "admin", grant: "false" }).grant).toBe(false);
  });
  it("search params degrade safely", () => {
    expect(userSearchSchema.parse({ page: "-4", role: "root" })).toEqual({ q: "", page: 1, role: undefined });
  });
});

describe("en-IN currency", () => {
  it("formats paise as INR with lakh grouping", () => {
    expect(formatINR(12345678900)).toBe("₹12,34,56,789.00");
  });
});

describe("weekly plan validation", () => {
  it("finds this and next Monday in IST", () => {
    // Sunday 20 Dec 2026, 22:00 IST
    expect(istMondays(new Date("2026-12-20T16:30:00Z"))).toEqual({ thisMonday: "2026-12-14", nextMonday: "2026-12-21" });
    // Monday 21 Dec 2026, 00:30 IST (still Sunday in UTC)
    expect(istMondays(new Date("2026-12-20T19:00:00Z"))).toEqual({ thisMonday: "2026-12-21", nextMonday: "2026-12-28" });
  });
  it("accepts only Mondays and short briefs", () => {
    expect(makePlanSchema.safeParse({ weekStart: "2026-12-21" }).success).toBe(true);
    expect(makePlanSchema.safeParse({ weekStart: "2026-12-22" }).success).toBe(false);
    expect(updatePlanItemSchema.safeParse({ itemId: "3", dropped: "on", brief: "x".repeat(301) }).success).toBe(false);
    expect(updatePlanItemSchema.parse({ itemId: "3", brief: "  Mention the cohort " })).toEqual({ itemId: 3, dropped: false, brief: "Mention the cohort" });
  });
});

describe("learning team forms", () => {
  const id = "a4200000-0000-4000-8000-000000000001";
  it("reads settings checkboxes", () => {
    expect(saveLearnSettingsSchema.parse({ tutorEnabled: "on" })).toEqual({
      tutorEnabled: true, tutorAutoAnswer: false, nudgeInactive: false, nudgeCertificate: false,
    });
  });
  it("checks draft requests and decisions", () => {
    expect(requestDraftSchema.parse({ lessonId: id, kind: "quiz", brief: "  " })).toEqual({ lessonId: id, kind: "quiz", brief: "" });
    expect(requestDraftSchema.safeParse({ lessonId: id, kind: "video" }).success).toBe(false);
    expect(decideDraftSchema.safeParse({ draftId: id, action: "redo", note: " " }).success).toBe(false);
    expect(decideDraftSchema.safeParse({ draftId: id, action: "redo", note: "Shorter please" }).success).toBe(true);
    expect(decideDraftSchema.safeParse({ draftId: id, action: "accept" }).success).toBe(true);
  });
  it("checks a learner's question", () => {
    expect(askTutorSchema.safeParse({ lessonId: id, question: "Hi" }).success).toBe(false);
    expect(askTutorSchema.parse({ lessonId: id, question: "  How big is a chunk?  " }).question).toBe("How big is a chunk?");
    expect(askTutorSchema.safeParse({ lessonId: id, question: "x".repeat(1001) }).success).toBe(false);
  });
});

describe("agent team v2 forms", () => {
  it("checks help tickets", () => {
    expect(helpTicketSchema.safeParse({ subject: "Video", body: "The lesson video does not load." }).success).toBe(true);
    expect(helpTicketSchema.safeParse({ subject: "Hi", body: "short" }).success).toBe(false);
  });
  it("needs a note to send work back, and a valid name to save a help note", () => {
    expect(decideTaskSchema.safeParse({ taskId: "4", decision: "approve", reply: "Hi there" }).success).toBe(true);
    expect(decideTaskSchema.safeParse({ taskId: "4", decision: "send_back", note: "" }).success).toBe(false);
    expect(decideTaskSchema.safeParse({ taskId: "4", decision: "send_back", note: "Shorter please" }).success).toBe(true);
    expect(decideTaskSchema.safeParse({ taskId: "4", decision: "approve", saveNote: "on", noteKey: "Bad Name" }).success).toBe(false);
    expect(decideTaskSchema.safeParse({ taskId: "4", decision: "approve", saveNote: "on", noteKey: "help.video" }).success).toBe(true);
    expect(decideTaskSchema.safeParse({ taskId: "4", decision: "delete" }).success).toBe(false);
  });
  it("keeps memory to the team, departments and agents", () => {
    expect(saveMemorySchema.safeParse({ scope: "dept:student-success", key: "help.refunds", text: "Refunds are decided by Rishi." }).success).toBe(true);
    expect(saveMemorySchema.safeParse({ scope: "learner:00000000-0000-0000-0000-000000000000", key: "x", text: "nope" }).success).toBe(false);
  });
});

describe("agent route form", () => {
  it("takes a known agent shape and only route names the worker knows", () => {
    expect(agentRouteSchema.parse({ agent: "curriculum-reviewer", route: "hub-json" })).toEqual({ agent: "curriculum-reviewer", route: "hub-json" });
    expect(agentRouteSchema.safeParse({ agent: "tutor", route: "slm-qwen-2b" }).success).toBe(true);
    expect(agentRouteSchema.safeParse({ agent: "tutor", route: "hub-private-small" }).success).toBe(true);
    expect(agentRouteSchema.safeParse({ agent: "tutor", route: "gpt-4" }).success).toBe(false);
    expect(agentRouteSchema.safeParse({ agent: "tutor", route: "hub-vision" }).success).toBe(false);
    expect(agentRouteSchema.safeParse({ agent: "tutor", route: "" }).success).toBe(false);
    expect(agentRouteSchema.safeParse({ agent: "Tutor; drop", route: "hub-fast" }).success).toBe(false);
  });
});

describe("model budget form", () => {
  it("takes a known team shape and 0 to 5000 whole calls", () => {
    expect(llmBudgetSchema.parse({ team: "marketing", calls: "180" })).toEqual({ team: "marketing", calls: 180 });
    expect(llmBudgetSchema.safeParse({ team: "learning", calls: "0" }).success).toBe(true);
    expect(llmBudgetSchema.safeParse({ team: "learning", calls: "5001" }).success).toBe(false);
    expect(llmBudgetSchema.safeParse({ team: "learning", calls: "-1" }).success).toBe(false);
    expect(llmBudgetSchema.safeParse({ team: "learning", calls: "2.5" }).success).toBe(false);
    expect(llmBudgetSchema.safeParse({ team: "Learning; drop", calls: "10" }).success).toBe(false);
  });
});
