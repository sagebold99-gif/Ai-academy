import { describe, expect, it } from "vitest";
import { composeTicket } from "@academy/shared/ticket";
import { supportOpenInput, type Category } from "../src/agents/contracts.js";
import { ruleCategory } from "../src/agents/dispatcher.js";
import type { Desk } from "../src/agents/desk.js";
import { nextStep } from "../src/agents/handover.js";
import { redact } from "../src/agents/platform/trust-safety.js";
import type { TaskContext } from "../src/agents/runtime.js";
import { supportHandler } from "../src/agents/support.js";
import type { LlmOptions } from "../src/llm.js";

// A ticket raised after Ada tried goes to a person with what was looked up, and no agent answers it again.
const ids = { ticket_id: "11111111-1111-4111-8111-111111111111", user_id: "22222222-2222-4222-8222-222222222222" };
const ticket = (tried: boolean) => composeTicket({
  kind: "payment", subject: "RAG Systems not open after payment", summary: "I paid for RAG Systems and it is still not open.",
  details: { course: "RAG Systems", paid_on: "14 Dec", reference: "412345678901" }, checked: ["orders"], tried, page: "/dashboard/orders",
});
const DESK: Desk = {
  critical: "Money: a payment, refund, invoice or discount.", auto: true, style: null, lesson: null, learning: [], certificates: [], catalogue: [], site: [],
  orders: [{ course: "RAG Systems", total_rupees: 5898.82, status: "pending", placed_on: "14 Dec 2026" }],
};
const ctx: TaskContext = { chain: [], memory: [], desk: DESK };
const office = { office: true, on: ["finance-clerk", "learner-success"] } as unknown as TaskContext;
let calls = 0;
const llm = {
  baseUrl: "https://hub.test/v1", model: "hub-private", apiKey: "k", timeoutMs: 1000,
  fetchImpl: (async () => {
    calls++;
    return Response.json({ model: "m", choices: [{ message: { content: JSON.stringify({ reply: "Hi there, your order is still waiting for the bank.", used_notes: ["orders", "owner_note"], confident: true }) } }] });
  }) as unknown as typeof fetch,
} as LlmOptions;
const run = (extra: Record<string, unknown> = {}) => {
  const input = { ...ids, subject: ticket(true).subject, body: ticket(true).body, category: "billing" as Category, urgent: false, ...extra };
  return supportHandler(llm)({ id: 9, type: "support.reply", input, attempts: 1, parent_id: 8, root_id: 1 }, ctx);
};

describe("a ticket handed over by Ada", () => {
  it("skips the agents who would answer it, and only then", () => {
    expect(nextStep({ ...ticket(true), category: "billing" }, office)).toBe("support.reply");
    expect(nextStep({ ...ticket(false), category: "billing" }, office)).toBe("payment.answer");
  });
  it("reaches the superadmin with the summary, the details and the orders, without a model call", async () => {
    calls = 0;
    const r = await run();
    expect(calls).toBe(0);
    expect(r.handoffs?.map((h) => h.type)).toEqual(["support.open"]);
    const card = supportOpenInput.parse(r.handoffs![0]!.input);
    expect(card.owner_brief.summary).toContain("they raised a ticket for a person");
    expect(card.sections[0]!.text).toContain("- Payment reference: 412345678901");
    expect(card.sections.map((s) => s.text).join("\n")).toContain("status: pending");
  });
  it("is written by Sam once the superadmin sends it back with a note", async () => {
    calls = 0;
    const r = await run({ owner_note: "The bank confirmed it today; the course opens tonight." });
    expect(calls).toBe(1);
    expect(r.handoffs?.[0]?.type).toBe("quality.check");
  });
  it("keeps the UPI reference through Trust and safety, and still hides an Aadhaar number", () => {
    const s = redact(ticket(true).body).text;
    expect(s).toContain("412345678901");
    expect(redact("My UTR no. is 4123 4567 8901").text).toContain("4123 4567 8901");
    expect(redact("My Aadhaar is 4123 4567 8901").text).toContain("[ID number]");
  });
  it("is sorted by what it is about", () => {
    const of = (t: Parameters<typeof composeTicket>[0]) => { const c = composeTicket(t); return ruleCategory(`${c.subject}\n${c.body}`); };
    expect(of({ kind: "payment", subject: "Not open", summary: "It has not opened since yesterday.", details: { reference: "412345678901" }, tried: true })).toBe("billing");
    expect(of({ kind: "site", subject: "Video is blank", summary: "The video shows nothing at all.", details: { page: "Lesson 4", seen: "a blank box", device: "Android, Chrome" }, tried: true })).toBe("technical");
  });
});
