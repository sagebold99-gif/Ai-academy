import { describe, expect, it } from "vitest";
import type { LlmOptions } from "../src/llm.js";
import { dispatchHandler } from "../src/agents/dispatcher.js";
import { ownerBrief, supportReplyInput } from "../src/agents/contracts.js";
import type { ClaimedTask, HandlerResult, TaskContext, TaskRepo } from "../src/agents/runtime.js";
import type { OpsRepo } from "../src/ops.js";
import { runHelpDesk } from "../src/learner-work.js";
import { codeLabel, luhn, redact, riskFlags, safetyHandler, stricter } from "../src/agents/platform/trust-safety.js";
import { reliabilityFindings, reliabilityHandler } from "../src/agents/platform/reliability.js";
import { checkPolicyPages, complianceFindings, complianceHandler, POLICY_PAGES } from "../src/agents/platform/compliance.js";
import { financeHandler, gstCsv, GST_HEADER, istDate } from "../src/agents/platform/finance-clerk.js";
import { fitLines, rupees, sectionsFor } from "../src/agents/platform/report.js";
import { platformAgents } from "../src/agents/platform/index.js";
import { complianceInput, financeInput, reliabilityInput, type ComplianceInput, type FinanceInput, type ReliabilityInput } from "../src/agents/platform/contracts.js";
import { AGENT_JOBS } from "@academy/shared/agents";

const TICKET = {
  ticket_id: "11111111-1111-4111-8111-111111111111",
  user_id: "22222222-2222-4222-8222-222222222222",
  subject: "Payment went through twice",
  body: "Hi, I'm Asha. I paid for the RAG course twice with my card 4111 1111 1111 1111.",
  category: "billing" as const,
  urgent: false,
};
const EMPTY: TaskContext = { chain: [], memory: [], on: [] };
const task = (type: string, input: Record<string, unknown>, attempts = 1): ClaimedTask => ({ id: 7, type, input, attempts, parent_id: 6, root_id: 1 });

type Req = { url: string; body: Record<string, unknown> };
/** A private-route model endpoint that answers with the given replies in order and records each request. */
function hub(...replies: unknown[]): LlmOptions & { requests: Req[] } {
  const requests: Req[] = [];
  let i = 0;
  const fetchImpl = (async (url: string, init: { body: string }) => {
    requests.push({ url, body: JSON.parse(init.body) });
    const r = replies[Math.min(i++, replies.length - 1)];
    return new Response(JSON.stringify({ model: "groq/gpt-oss-120b", choices: [{ message: { content: typeof r === "string" ? r : JSON.stringify(r) } }] }), { status: 200 });
  }) as unknown as typeof fetch;
  return {
    baseUrl: "https://api.cloudflare.com/client/v4/accounts/acc/ai/v1", model: "hub-private", apiKey: "cf-token", timeoutMs: 1000,
    gateway: "llm-hub-private", privateGateway: "llm-hub-private", fetchImpl, requests,
  };
}
const userText = (r: Req) => (r.body.messages as { content: string }[])[1]!.content;

function expectReportInput(input: Record<string, unknown>) {
  expect(ownerBrief.safeParse(input.owner_brief).success).toBe(true);
  const sections = input.sections as { label: string; text: string }[];
  expect(sections.length).toBeGreaterThan(0);
  expect(sections.length).toBeLessThanOrEqual(8);
  for (const s of sections) expect(s.text.length).toBeLessThanOrEqual(3000);
  if (input.to !== undefined) expect(String(input.to)).not.toMatch(/@/);
  expect(JSON.stringify(input).length).toBeLessThan(32_000);
}

// ---------------------------------------------------------------------------
// Trust and safety
// ---------------------------------------------------------------------------

describe("Dispatcher hands to Trust and safety while it is on", () => {
  it("goes to safety.screen when trust-safety is on, to the Help desk otherwise", async () => {
    const on = await dispatchHandler(null)(task("intake.help", TICKET), { ...EMPTY, on: ["dispatcher", "trust-safety"] });
    expect(on.handoffs).toEqual([{ type: "safety.screen", input: { ...TICKET, category: "billing", urgent: false } }]);
    const off = await dispatchHandler(null)(task("intake.help", TICKET), { ...EMPTY, on: ["dispatcher"] });
    expect(off.handoffs![0]!.type).toBe("support.reply");
    const unknown = await dispatchHandler(null)(task("intake.help", TICKET), { chain: [], memory: [] });
    expect(unknown.handoffs![0]!.type).toBe("support.reply");
  });
});

describe("Trust and safety rules", () => {
  it("checks card numbers with Luhn", () => {
    expect(luhn("4111111111111111")).toBe(true);
    expect(luhn("4111111111111112")).toBe(false);
  });

  it("hides personal data and says what it found", () => {
    const r = redact("Card 4111-1111-1111-1111, Aadhaar 2345 6789 0123, PAN ABCDE1234F, call +91 98765 43210 or 9876543210, mail asha.k@example.in, my OTP is 482913 and password: hunter2");
    expect(r.text).toBe("Card [card number], Aadhaar [ID number], PAN [PAN], call [phone] or [phone], mail [email], my OTP is [hidden] and password: [hidden]");
    expect(new Set(r.found)).toEqual(new Set(["card", "id_number", "pan", "phone", "email", "secret"]));
  });

  it("leaves ordinary numbers and a card number that fails Luhn alone", () => {
    const r = redact("Order 1234 on lesson 3, invoice INV/2026-27/000012, number 4111 1111 1111 1112.");
    expect(r.text).toContain("4111 1111 1111 1112");
    expect(r.text).toContain("INV/2026-27/000012");
    expect(r.found).toEqual([]);
  });

  it("flags a password mention without hiding the next word", () => {
    const r = redact("I forgot my password and can't sign in");
    expect(r.text).toBe("I forgot my password and can't sign in");
    expect(r.found).toEqual(["secret"]);
    expect(redact("My password is not accepted, the OTP was wrong").text).toBe("My password is not accepted, the OTP was wrong");
  });

  it("flags spam, abuse and self-harm", () => {
    expect(riskFlags("see http://a.x http://b.x http://c.x")).toContain("links");
    expect(riskFlags("Cheap crypto at http://a.x")).toContain("spam_words");
    expect(riskFlags("Can I pay with an education loan?")).toEqual([]);
    expect(riskFlags("you idiots, f*** this")).toEqual([]);
    expect(riskFlags("This is fucking broken, you bastards")).toContain("abuse");
    expect(riskFlags("I want to die, nothing works")).toContain("self_harm");
    expect(codeLabel(["links", "abuse"])).toBe("abuse");
    expect(codeLabel(["self_harm", "abuse"])).toBe("self_harm");
    expect(stricter("spam", "ok")).toBe("spam");
    expect(stricter("ok", "abuse")).toBe("abuse");
  });
});

describe("Trust and safety handler", () => {
  it("passes a clean ticket to the Help desk with personal data hidden, and only hidden text reaches the model", async () => {
    const llm = hub({ label: "ok" });
    const r = await safetyHandler(llm)(task("safety.screen", TICKET), EMPTY);
    expect(r.handoffs).toHaveLength(1);
    const h = r.handoffs![0]!;
    expect(h.type).toBe("support.reply");
    expect(h.input.body).toBe("Hi, I'm Asha. I paid for the RAG course twice with my card [card number].");
    expect(h.input.safety_flags).toEqual(["card"]);
    expect(supportReplyInput.safeParse(h.input).success).toBe(true);
    expect(llm.requests).toHaveLength(1);
    expect(userText(llm.requests[0]!)).not.toMatch(/4111/);
    expect(llm.requests[0]!.body.temperature).toBe(0);
    expect(r.output).toMatchObject({ label: "ok", held: false, redacted: true, _meta: { prompt: "safety-screen@2", route: "hub-private", model: "groq/gpt-oss-120b" } });
  });

  it("holds spam the rules found even when the model says ok", async () => {
    const llm = hub({ label: "ok" });
    const r = await safetyHandler(llm)(task("safety.screen", { ...TICKET, subject: "Great offer", body: "Crypto loans here http://a.x http://b.x http://c.x" }), EMPTY);
    const h = r.handoffs![0]!;
    expect(h.type).toBe("safety.hold");
    expect(r.output).toMatchObject({ label: "spam", code_label: "spam", model_label: "ok", held: true });
    expect(h.input).toMatchObject({ ticket_id: TICKET.ticket_id, safety_label: "spam", to: "The person who asked for help" });
    expect((h.input.owner_brief as { risk: string }).risk).toBe("medium");
    expectReportInput(h.input);
    // Send back keeps what the Help desk needs (the owner's decide drops owner_brief, reply and findings).
    expect(supportReplyInput.safeParse({ ...h.input, owner_note: "Reply kindly", round: 1 }).success).toBe(true);
  });

  it("follows the model when it is stricter", async () => {
    const r = await safetyHandler(hub({ label: "abuse" }))(task("safety.screen", { ...TICKET, body: "You people are all thieves and I will find where you live." }), EMPTY);
    expect(r.output).toMatchObject({ label: "abuse", code_label: "ok", model_label: "abuse" });
    expect((r.handoffs![0]!.input.owner_brief as { risk: string }).risk).toBe("high");
  });

  it("holds self-harm at once, high risk, without asking the model", async () => {
    const llm = hub({ label: "ok" });
    const r = await safetyHandler(llm)(task("safety.screen", { ...TICKET, category: "other", body: "I failed the exam again and I want to end my life." }), EMPTY);
    expect(llm.requests).toHaveLength(0);
    const h = r.handoffs![0]!;
    expect(h.type).toBe("safety.hold");
    expect(h.input.owner_brief).toMatchObject({ risk: "high" });
    expect((h.input.owner_brief as { summary: string }).summary).toMatch(/Tele-MANAS/);
    expect(r.output._meta).toMatchObject({ model: null, route: null });
    expectReportInput(h.input);
  });

  it("says in a section when it hid personal data", async () => {
    const r = await safetyHandler(hub({ label: "other_risk" }))(task("safety.screen", { ...TICKET, body: "Here is my friend's PAN ABCDE1234F, please change her account." }), EMPTY);
    const sections = r.handoffs![0]!.input.sections as { label: string; text: string }[];
    expect(sections.map((s) => s.label)).toContain("Personal details hidden");
    expect(JSON.stringify(r.handoffs![0]!.input)).not.toMatch(/ABCDE1234F/);
  });

  it("retries a model answer outside the label list once, then fails the task", async () => {
    const r = await safetyHandler(hub({ label: "fine" }, { label: "ok" }))(task("safety.screen", { ...TICKET, body: "Where is lesson 4 of the course?" }), EMPTY);
    expect(r.output.label).toBe("ok");
    await expect(safetyHandler(hub({ label: "fine" }))(task("safety.screen", { ...TICKET, body: "Where is lesson 4 of the course?" }), EMPTY)).rejects.toThrow(/failed checks twice/);
  });

  it("refuses a malformed ticket", async () => {
    await expect(safetyHandler(hub({ label: "ok" }))(task("safety.screen", { ...TICKET, ticket_id: "x" }), EMPTY)).rejects.toThrow();
  });
});

describe("The help desk runs Trust and safety between the Dispatcher and the Help desk", () => {
  function repos() {
    const claimed: string[] = [];
    const tasks: TaskRepo = {
      available: async () => true,
      claim: async (agent) => { claimed.push(agent); return []; },
      context: async () => EMPTY,
      finish: async (_t: number, _r: HandlerResult) => [],
      fail: async () => null,
      pending: async () => ({}),
      audit: async () => 0,
    };
    const ops: OpsRepo = {
      available: async () => true, start: async () => 1, finish: async () => {}, sendDigest: async () => 0, planWeek: async () => 0,
    };
    return { tasks, ops, claimed };
  }

  it("with the private route", async () => {
    const { tasks, ops, claimed } = repos();
    await runHelpDesk({ tasks, ops, llm: hub(), siteHost: null, limit: 2, log: () => {} });
    expect(claimed).toEqual(["dispatcher", "trust-safety", "support-desk", "quality-gate"]);
  });

  /** Hands each agent its queued tasks and lets the hand-offs of a finished task join the queues, as the database does. */
  function desk(first: { type: string; input: Record<string, unknown> }) {
    const r = repos();
    const agentOf: Record<string, string> = { "support.reply": "support-desk", "support.answer": "support-desk", "quality.check": "quality-gate" };
    const queue = [{ id: 1, attempts: 1, parent_id: null, root_id: 1, ...first }];
    const finished: string[] = [];
    r.tasks.claim = async (agent, limit) => {
      r.claimed.push(agent);
      return queue.filter((t) => agentOf[t.type] === agent).slice(0, limit).map((t) => queue.splice(queue.indexOf(t), 1)[0]!);
    };
    r.tasks.finish = async (id, res) => {
      finished.push(r.claimed.at(-1)!);
      return (res.handoffs ?? []).map((h) => queue.push({ id: id + 1, attempts: 1, parent_id: id as never, root_id: 1, type: h.type, input: h.input }));
    };
    return { ...r, queue, finished };
  }

  it("a draft the Quality gate sends back is redone and checked again in the same run", async () => {
    const d = desk({ type: "support.reply", input: { ...TICKET, category: "course", urgent: false } });
    const reply = { reply: "Hi there, open the lesson from your dashboard.", used_notes: [], confident: false };
    const rules = (pass: boolean) => ({ rules: ["answers", "tone", "promises", "facts"].map((id) => ({ id, pass, note: "x" })) });
    await runHelpDesk({ tasks: d.tasks, ops: d.ops, llm: hub(reply, rules(false), reply, rules(true)), siteHost: null, limit: 2, log: () => {} });
    expect(d.finished).toEqual(["support-desk", "quality-gate", "support-desk", "quality-gate"]);
    expect(d.queue.map((t) => t.type)).toEqual(["support.send"]);
  });

  it("and it stops handing over when the run's time is up", async () => {
    const d = desk({ type: "support.reply", input: { ...TICKET, category: "course", urgent: false } });
    const reply = { reply: "Hi there, open the lesson from your dashboard.", used_notes: [], confident: false };
    const fail = { rules: ["answers", "tone", "promises", "facts"].map((id) => ({ id, pass: false, note: "x" })) };
    await runHelpDesk({ tasks: d.tasks, ops: d.ops, llm: hub(reply, fail), siteHost: null, limit: 2, log: () => {}, keepGoing: () => d.finished.length < 2 });
    expect(d.queue.map((t) => t.type)).toEqual(["support.reply"]);
  });

  it("without it, its tasks wait", async () => {
    const { tasks, ops, claimed } = repos();
    const logs: string[] = [];
    await runHelpDesk({ tasks, ops, llm: { ...hub(), privateGateway: undefined, gateway: "llm-hub", model: "hub-json" }, siteHost: null, limit: 2, log: (m) => logs.push(m) });
    expect(claimed).toEqual(["dispatcher", "quality-gate"]);
    expect(logs.some((m) => m.startsWith("safety-screen:") && m.includes("wait"))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------

describe("Report helpers", () => {
  it("fits lines into a section and counts the rest", () => {
    const text = fitLines(Array.from({ length: 500 }, (_, i) => `line ${i} ${"x".repeat(20)}`));
    expect(text.length).toBeLessThanOrEqual(3000);
    expect(text).toMatch(/\(\d+ more not shown\)$/);
  });

  it("keeps at most 8 sections", () => {
    const findings = Array.from({ length: 12 }, (_, i) => ({ severity: "low" as const, area: `Area ${i}`, text: `t${i}` }));
    const s = sectionsFor(findings);
    expect(s).toHaveLength(8);
    expect(s[7]!.label).toBe("Other");
  });

  it("writes rupees for CSV", () => {
    expect(rupees(118000)).toBe("1180.00");
    expect(rupees(5)).toBe("0.05");
    expect(rupees(-1050)).toBe("-10.50");
  });
});

// ---------------------------------------------------------------------------
// Ops and reliability
// ---------------------------------------------------------------------------

const RELIABLE: ReliabilityInput = {
  week: "2026-W52",
  health: [{ key: "email", label: "Emails go out within 30 minutes", ok: true, detail: null }],
  agents: [], clock_jobs: [], scanners: [], dead_emails: [], failed_tasks: [],
  beats: [
    { key: "clock", present: true, ok: true, age_minutes: 2, ok_age_minutes: 2 },
    { key: "backup", present: true, ok: true, age_minutes: 600, ok_age_minutes: 600 },
    { key: "restore", present: true, ok: true, age_minutes: 14400, ok_age_minutes: 14400 },
    { key: "route:hub-private", present: true, ok: true, age_minutes: 60, ok_age_minutes: 60 },
  ],
  tokens: [],
};

describe("Ops and reliability", () => {
  it("finishes quietly when all is well", async () => {
    const r = await reliabilityHandler()(task("reliability.check", RELIABLE), EMPTY);
    expect(r.handoffs ?? []).toEqual([]);
    expect(r.output).toMatchObject({ fine: true, findings: 0 });
  });

  it("turns facts into findings by fixed rules and reports them", async () => {
    const facts: ReliabilityInput = {
      ...RELIABLE,
      health: [
        { key: "email", label: "Emails go out within 30 minutes", ok: false, detail: "3 waiting" },
        { key: "backup", label: "A backup was saved in the last day", ok: false, detail: "no backup yet" },
      ],
      agents: [{ key: "scout", name: "Scout", stopped: true, failures: 3, last_error: "HTTP 500" }],
      clock_jobs: [{ key: "news", last_error: "GitHub answered 401" }],
      scanners: [{ key: "finance-daily", agent: "finance-clerk", last_error: "42P01: missing" }],
      dead_emails: [{ template: "invoice", n: 2 }],
      failed_tasks: [{ type: "support.reply", n: 6 }, { type: "intake.help", n: 1 }],
      beats: [
        { key: "clock", present: true, ok: true, age_minutes: 90, ok_age_minutes: 90 },
        { key: "backup", present: false, ok: null, age_minutes: null, ok_age_minutes: null },
        { key: "restore", present: false, ok: null, age_minutes: null, ok_age_minutes: null },
        { key: "route:hub-private", present: true, ok: false, age_minutes: 5, ok_age_minutes: 900 },
      ],
      tokens: [
        { kind: "channel", name: "linkedin", expires: "2026-12-26", days_left: 2 },
        { kind: "memory", name: "token.github", expires: "2027-01-05", days_left: 12 },
      ],
    };
    const findings = reliabilityFindings(reliabilityInput.parse(facts));
    expect(findings.filter((f) => f.severity === "high").map((f) => f.text)).toEqual([
      "The clock last ticked 2 hour(s) ago.",
      "No backup has ever been saved.",
      "Scout stopped after failing: HTTP 500",
      "The linkedin sign-in ends on 2026-12-26 (2 day(s) left).",
    ]);
    // The backup health check is covered by the beat; email is not.
    expect(findings.filter((f) => f.area === "Health checks").map((f) => f.text)).toEqual(["Emails go out within 30 minutes: failing (3 waiting)."]);
    expect(findings.find((f) => f.text.startsWith("6 support.reply"))!.severity).toBe("medium");
    expect(findings.find((f) => f.text.startsWith("1 intake.help"))!.severity).toBe("low");
    const r = await reliabilityHandler()(task("reliability.check", facts), EMPTY);
    expect(r.handoffs).toHaveLength(1);
    expect(r.handoffs![0]!.type).toBe("owner.report");
    expect(r.handoffs![0]!.input.owner_brief).toMatchObject({ risk: "high" });
    expectReportInput(r.handoffs![0]!.input);
    // Same input, same report.
    expect(await reliabilityHandler()(task("reliability.check", facts), EMPTY)).toEqual(r);
  });
});

// ---------------------------------------------------------------------------
// Compliance officer
// ---------------------------------------------------------------------------

const COMPLIANT: ComplianceInput = {
  week: "2026-W52",
  billing: { seller_name: "Boldsage Learning", gstin_set: true, gstin_format_ok: true, gstin_matches_state: true, state_code: "24", address_set: true, sac_code: "999293", gst_rate: 18 },
  invoice_errors: [], numbering: [{ series: "INV/2026-27", kind: "invoice", issued: 3, highest: 3, counter: 3, missing: [], repeated: 0 }],
  paid_without_invoice: 0, refunded_without_credit_note: 0, marketing_emails_30d: 0,
};

function site(status: Record<string, number | "down">): typeof fetch & { urls: string[] } {
  const urls: string[] = [];
  const f = (async (url: string) => {
    urls.push(url);
    const s = status[new URL(url).pathname] ?? 200;
    if (s === "down") throw new Error("ECONNRESET");
    return new Response("<html></html>", { status: s });
  }) as unknown as typeof fetch & { urls: string[] };
  f.urls = urls;
  return f;
}

describe("Compliance officer", () => {
  it("finishes quietly when everything is in order", async () => {
    const fetchImpl = site({});
    const r = await complianceHandler({ siteUrl: "https://academy.example", fetchImpl })(task("compliance.check", COMPLIANT), EMPTY);
    expect(r.handoffs ?? []).toEqual([]);
    expect(r.output).toMatchObject({ fine: true, pages_ok: POLICY_PAGES.length, could_not_check: [] });
    expect(fetchImpl.urls).toEqual(POLICY_PAGES.map((p) => `https://academy.example${p.path}`));
  });

  it("reports billing gaps, GST maths, numbering, consent and missing pages", async () => {
    const facts: ComplianceInput = {
      ...COMPLIANT,
      billing: { ...COMPLIANT.billing, gstin_set: false, gstin_format_ok: false, gstin_matches_state: false, address_set: false },
      invoice_errors: [{
        number: "INV/2026-27/000003", kind: "invoice", taxable_paise: 100000, gst_rate: 18, cgst_paise: 8000, sgst_paise: 9000,
        igst_paise: 0, total_paise: 118000, intra_state: false, problems: ["tax", "cgst_sgst_out_of_state", "total"],
      }],
      numbering: [{ series: "INV/2026-27", kind: "invoice", issued: 2, highest: 3, counter: 3, missing: [2], repeated: 0 }],
      paid_without_invoice: 1, marketing_emails_30d: 4,
    };
    const r = await complianceHandler({ siteUrl: "https://academy.example", fetchImpl: site({ "/terms": 404, "/privacy": "down", "/refunds": 503 }) })(
      task("compliance.check", complianceInput.parse(facts)), EMPTY);
    const report = r.handoffs![0]!;
    expect(report.type).toBe("owner.report");
    expectReportInput(report.input);
    const text = JSON.stringify(report.input.sections);
    expect(text).toContain("No seller GSTIN");
    expect(text).toContain("INV/2026-27/000003: the tax is not the GST rate");
    expect(text).toContain("₹170.00 where 18% is ₹180.00");
    expect(text).toContain("numbers missing in the series (2)");
    expect(text).toContain("1 paid order(s) have no invoice");
    expect(text).toContain("4 reminder email(s)");
    expect(text).toContain("Terms of use (/terms) is not on the site");
    // A page it could not reach is noted, never reported missing.
    expect(text).not.toContain("Privacy policy (/privacy) is not on the site");
    const could = (report.input.sections as { label: string; text: string }[]).find((s) => s.label === "Could not check")!;
    expect(could.text).toContain("/privacy): the site did not answer");
    expect(could.text).toContain("/refunds): the site answered HTTP 503");
    expect(r.output).toMatchObject({ fine: false, could_not_check: ["/privacy", "/refunds"] });
  });

  it("without the site's address, the pages are only noted", async () => {
    const pages = await checkPolicyPages(null, site({}));
    expect(pages.every((p) => p.state === "unknown")).toBe(true);
    expect(complianceFindings(COMPLIANT, pages)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Sales and finance clerk
// ---------------------------------------------------------------------------

const QUIET: FinanceInput = {
  ist_date: "2026-12-24", first_of_month: false,
  paid_without_invoice: [], stuck_orders: [], payment_events: [], manual_orders: [],
  gst_export: [{ period: "2026-12 to date", kind: "invoice", buyer_state: "24", count: 1, taxable_paise: 100000, cgst_paise: 9000, sgst_paise: 9000, igst_paise: 0, total_paise: 118000 }],
  payouts: [], min_payout_paise: 50000,
};

describe("Sales and finance clerk", () => {
  it("stays quiet on an ordinary day with nothing to look at", async () => {
    const r = await financeHandler()(task("finance.check", QUIET), EMPTY);
    expect(r.handoffs ?? []).toEqual([]);
    expect(r.output).toMatchObject({ fine: true, findings: 0 });
  });

  it("reports the export on the first IST day of the month", async () => {
    const r = await financeHandler()(task("finance.check", { ...QUIET, ist_date: "2027-01-01", first_of_month: true }), EMPTY);
    const report = r.handoffs![0]!;
    expect(report.input.owner_brief).toMatchObject({ risk: "low" });
    const csv = (report.input.sections as { label: string; text: string }[]).find((s) => s.label.startsWith("GST export"))!;
    expect(csv.text).toBe(`${GST_HEADER}\n2026-12 to date,invoice,24,1,1000.00,90.00,90.00,0.00,1180.00`);
  });

  it("suggests matches and a payout batch, and never says money was received", async () => {
    const facts: FinanceInput = {
      ...QUIET,
      paid_without_invoice: [{ order: "AB12CD34", course: "RAG", total_paise: 118000, paid_at: "2026-12-23T05:00:00+00:00" }],
      stuck_orders: [{ order: "EF56GH78", provider: "cashfree", total_paise: 118000, expired_at: "2026-12-23T19:00:00+00:00" }],
      payment_events: [{ id: 9, provider: "cashfree", type: "PAYMENT_SUCCESS", order: "EF56GH78", received_at: "2026-12-23T19:00:00+00:00", error: "signature mismatch" }],
      manual_orders: [
        { order: "AA000001", course: "RAG", total_paise: 177000000, created_at: "2026-12-23T20:00:00+00:00", same_amount: 2 },
        { order: "AA000002", course: "RAG", total_paise: 177000000, created_at: "2026-12-24T03:00:00+00:00", same_amount: 2 },
      ],
      payouts: [
        { affiliate_id: "33333333-3333-4333-8333-333333333333", payout_status: "approved", payout_paise: 60000, requested_at: "2026-12-20T00:00:00+00:00", available_paise: 0 },
        { affiliate_id: "44444444-4444-4444-8444-444444444444", payout_status: null, payout_paise: null, requested_at: null, available_paise: 20000 },
      ],
    };
    const r = await financeHandler()(task("finance.check", financeInput.parse(facts)), EMPTY);
    const report = r.handoffs![0]!;
    expectReportInput(report.input);
    expect(report.input.owner_brief).toMatchObject({ risk: "high" });
    const sections = report.input.sections as { label: string; text: string }[];
    const labels = sections.map((s) => s.label);
    expect(labels).toEqual(expect.arrayContaining(["Payments to match", "Payout batch (by affiliate)"]));
    expect(labels.some((l) => l.startsWith("GST export"))).toBe(true);
    const matches = sections.find((s) => s.label === "Payments to match")!.text;
    expect(matches).toContain("AA000001: ₹17,70,000.00, RAG, placed 2026-12-24 (2 open orders have this amount: match by order number only)");
    const batch = sections.find((s) => s.label === "Payout batch (by affiliate)")!.text;
    expect(batch).toContain("33333333-3333-4333-8333-333333333333: pay ₹600.00");
    expect(batch).toContain("₹200.00 available, not asked for yet (below the ₹500.00 minimum)");
    expect(batch).not.toMatch(/@/);
    const all = JSON.stringify(report.input).toLowerCase();
    expect(all).not.toMatch(/marked (as )?(paid|received)/);
  });

  it("writes IST dates and quotes CSV cells", () => {
    expect(istDate("2026-12-23T20:00:00+00:00")).toBe("2026-12-24");
    expect(gstCsv({ ...QUIET, gst_export: [{ ...QUIET.gst_export[0]!, buyer_state: "a,b" }] })).toContain('"a,b"');
  });
});

describe("The group", () => {
  it("lists its agents in hand-off order with their fixed job names, and none waits", () => {
    expect(platformAgents.map((a) => [a.agent, a.job])).toEqual([
      ["reliability", "reliability-check"], ["compliance", "compliance-check"], ["finance-clerk", "finance-check"],
    ]);
    for (const a of platformAgents) {
      expect(AGENT_JOBS[a.job as keyof typeof AGENT_JOBS]?.agent).toBe(a.agent);
      const h = a.make({ llm: null, siteUrl: null, images: null, youtube: null, instagram: null, fetchImpl: fetch, now: () => new Date(), log: () => {} });
      expect(typeof h).toBe("function");
    }
    expect(AGENT_JOBS["safety-screen"].agent).toBe("trust-safety");
  });
});
