import { describe, expect, it } from "vitest";
import { signRequest } from "@academy/shared/service-auth";
import { createApp } from "../src/app.js";
import { backoffSeconds, drainOutbox, processBatch, type OutboxRepo, type OutboxRow } from "../src/outbox.js";
import { PermanentError, render } from "../src/templates.js";

const secret = "k".repeat(48);

function memRepo(rows: OutboxRow[] = []) {
  const keys = new Set<string>();
  const log: string[] = [];
  const repo: OutboxRepo = {
    enqueue: async (r) => (keys.has(r.idempotencyKey) ? false : (keys.add(r.idempotencyKey), true)),
    claim: async () => rows.splice(0),
    markSent: async (id) => void log.push(`sent:${id}`),
    markFailed: async (id, _e, dead) => void log.push(`${dead ? "dead" : "retry"}:${id}`),
  };
  return { repo, log };
}

const post = (app: ReturnType<typeof createApp>, body: unknown, sign = true) => {
  const raw = JSON.stringify(body);
  return app.request("/v1/send", {
    method: "POST",
    body: raw,
    headers: sign ? { "x-academy-signature": signRequest(secret, "POST", "/v1/send", raw) } : {},
  });
};

describe("POST /v1/send", () => {
  const valid = { idempotencyKey: "order-123-email", channel: "email", to: "a@b.in", template: "welcome", data: {} };
  it("rejects unsigned and wrongly signed requests", async () => {
    const app = createApp({ repo: memRepo().repo, hmacSecret: secret, ready: async () => true });
    expect((await post(app, valid, false)).status).toBe(401);
    const res = await app.request("/v1/send", { method: "POST", body: JSON.stringify(valid), headers: { "x-academy-signature": signRequest("z".repeat(48), "POST", "/v1/send", JSON.stringify(valid)) } });
    expect(res.status).toBe(401);
  });
  it("validates body with Zod", async () => {
    const app = createApp({ repo: memRepo().repo, hmacSecret: secret, ready: async () => true });
    expect((await post(app, { ...valid, template: "rm -rf" })).status).toBe(422);
  });
  it("is idempotent", async () => {
    const app = createApp({ repo: memRepo().repo, hmacSecret: secret, ready: async () => true });
    expect((await post(app, valid)).status).toBe(202);
    const again = await post(app, valid);
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ accepted: true, duplicate: true });
  });
});

describe("POST /v1/drain (WORKER_MODE=request)", () => {
  it("is not served unless request mode wires a drain", async () => {
    const app = createApp({ repo: memRepo().repo, hmacSecret: secret, ready: async () => true });
    expect((await app.request("/v1/drain", { method: "POST" })).status).toBe(404);
  });
  it("drains and reports counts", async () => {
    const app = createApp({
      repo: memRepo().repo, hmacSecret: secret, ready: async () => true,
      drain: async () => ({ sent: 2, failed: 1, batches: 2 }),
    });
    const res = await app.request("/v1/drain", { method: "POST" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, sent: 2, failed: 1, batches: 2 });
  });
  it("skips a second drain while one is running", async () => {
    let release!: () => void;
    const app = createApp({
      repo: memRepo().repo, hmacSecret: secret, ready: async () => true,
      drain: () => new Promise((r) => { release = () => r({ sent: 0, failed: 0, batches: 1 }); }),
    });
    const first = app.request("/v1/drain", { method: "POST" });
    await new Promise((r) => setTimeout(r, 0));
    const second = await app.request("/v1/drain", { method: "POST" });
    expect(second.status).toBe(202);
    release();
    expect((await first).status).toBe(200);
  });
});

describe("worker", () => {
  const row = (id: number, over: Partial<OutboxRow> = {}): OutboxRow => ({
    id, idempotency_key: `k${id}xxxxxx`, channel: "email", recipient: "a@b.in", template: "welcome", payload: {}, attempts: 1, ...over,
  });
  const ok = { send: async () => ({ id: "p1" }) };
  it("sends, retries transient errors, dead-letters permanent ones and exhausted retries", async () => {
    const { repo, log } = memRepo([row(1), row(2, { template: "nope" }), row(3, { channel: "whatsapp" }), row(4, { channel: "whatsapp", attempts: 8 })]);
    const flaky = { send: async () => { throw new Error("503"); } };
    const r = await processBatch(repo, { email: ok, whatsapp: flaky }, { batch: 10, maxAttempts: 8, siteUrl: "https://x.in" });
    expect(r).toEqual({ sent: 1, failed: 3 });
    expect(log).toEqual(["sent:1", "dead:2", "retry:3", "dead:4"]);
  });
  it("drain mode sends everything due, then stops", async () => {
    const queue = [row(11), row(12), row(13)];
    const sentIds: number[] = [];
    const repo: OutboxRepo = {
      enqueue: async () => true,
      claim: async (n) => queue.splice(0, n),
      markSent: async (id) => void sentIds.push(Number(id)),
      markFailed: async () => undefined,
    };
    const r = await drainOutbox(repo, { email: ok, whatsapp: ok }, { batch: 2, maxAttempts: 8, siteUrl: "https://x.in", maxBatches: 50 });
    expect(r).toEqual({ sent: 3, failed: 0, batches: 3, expired: 0 });
    expect(sentIds).toEqual([11, 12, 13]);
  });
  it("drain mode stops at maxBatches", async () => {
    const repo: OutboxRepo = {
      enqueue: async () => true,
      claim: async () => [row(21)],
      markSent: async () => undefined,
      markFailed: async () => undefined,
    };
    const r = await drainOutbox(repo, { email: ok, whatsapp: ok }, { batch: 1, maxAttempts: 8, siteUrl: "https://x.in", maxBatches: 4 });
    expect(r).toEqual({ sent: 4, failed: 0, batches: 4, expired: 0 });
  });
  it("backoff grows and caps", () => {
    expect(backoffSeconds(1, () => 1)).toBe(10);
    expect(backoffSeconds(20, () => 1)).toBe(3600);
  });
  it("escapes HTML in templates", () => {
    expect(render("welcome", { fullName: "<script>x" }, "https://x.in").html).not.toContain("<script>");
    expect(render("brand_review_ready", { count: 2 }, "https://x.in").subject).toBe("2 posts ready for your review");
    expect(render("brand_review_ready", { count: "<b>" }, "https://x.in").html).not.toContain("<b>");
    expect(render("video_review_ready", { count: 1 }, "https://x.in").subject).toBe("1 video ready for your review");
    expect(render("video_review_ready", { count: 3 }, "https://x.in").text).toContain("https://x.in/admin/content/videos");
    const digest = render("ops_daily_digest", {
      items: [{ kind: "approve", label: "Posts to approve", count: 2 }, { kind: "problem", label: "<script>x</script>", count: 1 }, { label: "zero", count: 0 }],
      stopped: ["Publisher"],
    }, "https://x.in");
    expect(digest.subject).toBe("3 things wait for you today");
    expect(digest.text).toContain("- Posts to approve: 2");
    expect(digest.text).not.toContain("zero");
    expect(digest.text).toContain("Stopped after failing: Publisher");
    expect(digest.html).not.toContain("<script>");
    expect(digest.html).toContain("https://x.in/admin/inbox");
    expect(render("ops_daily_digest", { items: [] }, "https://x.in").subject).toBe("Nothing waits for you today");
    expect(render("ops_daily_digest", { items: "bad" }, "https://x.in").subject).toBe("Nothing waits for you today");
    expect(() => render("unknown", {}, "")).toThrow(PermanentError);
  });

  it("renders the help desk email without the answer itself", () => {
    const r = render("help_answered", { fullName: "Asha Rao", subject: "Video <b>won't</b> play" }, "https://x.in");
    expect(r.text).toContain("Hi Asha,");
    expect(r.text).toContain("https://x.in/dashboard/help");
    expect(r.html).not.toContain("<b>");
  });

  it("renders an answer to an outside email: links only to our own site, replies go to support", () => {
    const body = "Hi Meera,\n\nPrices: https://x.in/courses/ml. Not this: https://evil.in/a\n<script>";
    const r = render("mail_answer", { subject: "Course fee?\r\nBcc: a@b.in", body }, "https://x.in");
    expect(r.subject).toBe("Re: Course fee? Bcc: a@b.in");
    expect(r.headers).toEqual({ "Reply-To": "support@shipaiacademy.com" });
    expect(r.html).toContain('<a href="https://x.in/courses/ml">https://x.in/courses/ml</a>.');
    expect(r.html).not.toContain('href="https://evil.in');
    expect(r.html).not.toContain("<script>");
    expect(render("mail_answer", { subject: "RE: fee", body }, "https://x.in").subject).toBe("RE: fee");
    expect(() => render("mail_answer", { subject: "x", body: " " }, "https://x.in")).toThrow(PermanentError);
  });

  it("renders the holding reply email as 'looking into it', not 'answered' (B28)", () => {
    const r = render("help_holding", { fullName: "Asha Rao", subject: "Refund <b>please</b>" }, "https://x.in");
    expect(r.subject).toBe("We're looking into your help request");
    expect(r.text).toContain("https://x.in/dashboard/help");
    expect(r.text).not.toContain("answered");
    expect(r.html).not.toContain("<b>");
  });

  it("renders the learning team emails with safe links", () => {
    const answered = render("tutor_answered", { fullName: "Asha Rao", courseTitle: "RAG <b>basics</b>", courseSlug: "rag-basics", lessonSlug: "chunking" }, "https://x.in");
    expect(answered.text).toContain("Hi Asha,");
    expect(answered.text).toContain("https://x.in/learn/rag-basics/chunking");
    expect(answered.html).not.toContain("<b>");
    expect(render("tutor_answered", { courseSlug: "javascript:alert(1)" }, "https://x.in").text).toContain("https://x.in/dashboard");
    const inactive = render("learner_inactive", { courseTitle: "RAG basics", courseSlug: "rag-basics" }, "https://x.in");
    expect(inactive.subject).toBe("Pick up RAG basics where you left off");
    expect(inactive.text).toContain("https://x.in/learn/rag-basics\n");
    expect(render("certificate_congrats", { courseTitle: "RAG basics", code: "AIA-ABCD-EFGH-JKLM" }, "https://x.in").text)
      .toContain("https://x.in/certificates/AIA-ABCD-EFGH-JKLM");
    expect(render("certificate_congrats", { code: "../../evil" }, "https://x.in").text).toContain("https://x.in/dashboard/certificates");
  });

  it("renders live class reminders with the course link and no join link", () => {
    const day = render("live_session_reminder", {
      fullName: "Asha Rao", courseTitle: "RAG basics", courseSlug: "rag-basics", sessionTitle: "Office <b>hour</b>",
      startsAtLabel: "Fri 26 Dec, 7:00 PM IST", soon: false,
    }, "https://x.in");
    expect(day.subject).toBe("Live class on Fri 26 Dec, 7:00 PM IST: Office <b>hour</b>");
    expect(day.text).toContain("Hi Asha,");
    expect(day.text).toContain("https://x.in/dashboard/courses/rag-basics\n");
    expect(day.html).not.toContain("<b>hour");
    const soon = render("live_session_reminder", { sessionTitle: "Office hour", courseSlug: "javascript:alert(1)", soon: true }, "https://x.in");
    expect(soon.subject).toBe("Starting soon: Office hour");
    expect(soon.text).toContain("about an hour");
    expect(soon.text).toContain("https://x.in/dashboard\n");
  });

  it("renders the first-week email in the approved words, with a way out", () => {
    const token = "a1".repeat(32);
    const data = { fullName: "Asha Rao", subject: "Start RAG\nbasics", body: "Open the <b>first</b> lesson.\n\nThen the next.", courseSlug: "rag-basics", unsubscribeToken: token };
    const r = render("first_week", data, "https://x.in");
    expect(r.subject).toBe("Start RAG basics");
    expect(r.text).toContain("Hi Asha,\n\nOpen the <b>first</b> lesson.\n\nThen the next.\n\nOpen the course: https://x.in/learn/rag-basics\n");
    expect(r.html).not.toContain("<b>");
    expect(r.text).toContain(`https://x.in/email/reminders?token=${token}`);
    expect(r.headers).toEqual({
      "List-Unsubscribe": `<https://x.in/api/email/unsubscribe?token=${token}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    });
    // Never without a way to unsubscribe.
    expect(() => render("first_week", { ...data, unsubscribeToken: undefined }, "https://x.in")).toThrow(PermanentError);
  });

  it("renders a course suggestion in the approved words, with the public course link and a way out", () => {
    const token = "c3".repeat(32);
    const data = { fullName: "Meera Nair", subject: "Next: Shipping RAG", body: "Have a look at <i>Shipping RAG</i>.\n\nNo rush.", courseSlug: "shipping-rag-to-production", unsubscribeToken: token };
    const r = render("course_suggestion", data, "https://x.in");
    expect(r.subject).toBe("Next: Shipping RAG");
    expect(r.text).toContain("Hi Meera,\n\nHave a look at <i>Shipping RAG</i>.\n\nNo rush.\n\nSee the course: https://x.in/courses/shipping-rag-to-production?utm_source=email&utm_medium=email&utm_campaign=course-suggestion\n");
    expect(r.html).not.toContain("<i>");
    expect(r.text).toContain("you asked for course suggestions");
    expect(r.text).toContain(`https://x.in/email/reminders?token=${token}`);
    expect(r.headers?.["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    // Never without a way to stop, and never to a link that isn't a course.
    expect(() => render("course_suggestion", { ...data, unsubscribeToken: undefined }, "https://x.in")).toThrow(PermanentError);
    expect(() => render("course_suggestion", { ...data, courseSlug: "../admin" }, "https://x.in")).toThrow(PermanentError);
  });

  it("puts the unsubscribe link on every reminder, and ignores a bad token", () => {
    const token = "0f".repeat(32);
    for (const t of ["learner_inactive", "live_session_reminder"]) {
      const r = render(t, { courseSlug: "rag-basics", unsubscribeToken: token }, "https://x.in");
      expect(r.text).toContain(`/email/reminders?token=${token}`);
      expect(r.headers?.["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
      const bad = render(t, { courseSlug: "rag-basics", unsubscribeToken: "x\r\nBcc: a@b.in" }, "https://x.in");
      expect(bad.headers).toBeUndefined();
      expect(bad.text).not.toContain("Bcc");
    }
  });

  it("renders the learner support emails with safe links", () => {
    const answered = render("discussion_answered", { fullName: "Asha Rao", title: "Chunking <b>tables</b>", courseSlug: "rag-basics", threadId: "a0000000-0000-4000-8000-000000000001" }, "https://x.in");
    expect(answered.text).toContain("Hi Asha,");
    expect(answered.text).toContain("https://x.in/dashboard/courses/rag-basics/discussion/a0000000-0000-4000-8000-000000000001");
    expect(answered.html).not.toContain("<b>");
    expect(answered.text).toContain("The instructor answered");
    // An answer from the tutor never passes for the instructor's.
    const ada = render("discussion_answered", { title: "Chunking", courseSlug: "rag-basics", threadId: "a0000000-0000-4000-8000-000000000001", by: "tutor" }, "https://x.in");
    expect(ada.text).toContain("Ada, the academy's AI tutor, answered");
    expect(ada.text).not.toContain("The instructor answered");
    expect(ada.html).toContain("it goes back to your instructor");
    expect(render("discussion_answered", { courseSlug: "javascript:alert(1)", threadId: "x" }, "https://x.in").text).toContain("https://x.in/dashboard\n");
    const booked = render("session_request_updated", { status: "scheduled", kind: "mock_interview", scheduledAt: "2026-12-30T13:30:00Z" }, "https://x.in");
    expect(booked.subject).toBe("Your mock interview is booked");
    expect(booked.text).toContain("30 Dec 2026");
    expect(booked.text).toContain("https://x.in/dashboard/sessions");
    expect(render("session_request_updated", { status: "declined", kind: "bogus" }, "https://x.in").subject).toBe("About your 1:1 session request");
  });
});
