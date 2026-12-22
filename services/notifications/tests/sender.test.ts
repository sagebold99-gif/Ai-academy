import { describe, expect, it } from "vitest";
import { emailSender, loadConfig } from "../src/config.js";
import { drainOutbox, type OutboxRepo } from "../src/outbox.js";
import { SmtpEmail } from "../src/providers/email.js";
import { PermanentError } from "../src/templates.js";

const db = { DATABASE_URL: "postgres://u:p@h:5432/d" };

describe("config", () => {
  it("drain mode needs no HMAC secret; the server modes do", () => {
    expect(loadConfig({ ...db, WORKER_MODE: "drain" }).WORKER_MODE).toBe("drain");
    expect(() => loadConfig({ ...db, WORKER_MODE: "loop" })).toThrow(/INTERNAL_HMAC_SECRET/);
  });
  it("treats empty variables as unset (GitHub passes unset secrets as empty strings)", () => {
    const cfg = loadConfig({ ...db, WORKER_MODE: "drain", RESEND_API_KEY: "", SMTP_HOST: "", EMAIL_FROM: "" });
    expect(emailSender(cfg)).toBe("console");
    expect(cfg.EMAIL_FROM).toContain("AI Academy");
  });
  it("picks Resend, then SMTP, then the console", () => {
    const smtp = { SMTP_HOST: "smtp.gmail.com", SMTP_USER: "a@gmail.com", SMTP_PASS: "app-password" };
    expect(emailSender(loadConfig({ ...db, WORKER_MODE: "drain", ...smtp }))).toBe("smtp");
    expect(emailSender(loadConfig({ ...db, WORKER_MODE: "drain", ...smtp, RESEND_API_KEY: "re_x" }))).toBe("resend");
    expect(loadConfig({ ...db, WORKER_MODE: "drain", ...smtp }).SMTP_PORT).toBe(465);
  });
  it("refuses an SMTP host without its sign-in", () => {
    expect(() => loadConfig({ ...db, WORKER_MODE: "drain", SMTP_HOST: "smtp.gmail.com" })).toThrow(/SMTP_USER/);
    // With Resend set, the default SMTP host is ignored.
    expect(emailSender(loadConfig({ ...db, WORKER_MODE: "drain", SMTP_HOST: "smtp.gmail.com", RESEND_API_KEY: "re_x" }))).toBe("resend");
  });
});

describe("drainOutbox", () => {
  it("expires stale emails before sending", async () => {
    const calls: string[] = [];
    const repo: OutboxRepo = {
      enqueue: async () => true,
      claim: async () => [],
      markSent: async () => undefined,
      markFailed: async () => undefined,
      expireOld: async (h) => (calls.push(`expire:${h}`), 3),
    };
    const send = async () => ({ id: "x" });
    const r = await drainOutbox(repo, { email: { send }, whatsapp: { send } }, {
      batch: 5, maxAttempts: 3, siteUrl: "https://x.in", maxBatches: 2, maxAgeHours: 72,
    });
    expect(calls).toEqual(["expire:72"]);
    expect(r).toEqual({ sent: 0, failed: 0, batches: 1, expired: 3 });
  });
});

describe("SmtpEmail", () => {
  const msg = { subject: "s", text: "t", html: "<p>t</p>" };
  const withTransport = (sendMail: () => Promise<unknown>) => {
    const p = new SmtpEmail({ host: "smtp.example.com", port: 465, user: "u", pass: "p" }, "AI Academy <a@example.com>");
    (p as unknown as { transport: { sendMail: typeof sendMail; close: () => void } }).transport = { sendMail, close: () => undefined };
    return p;
  };
  it("returns the message id", async () => {
    const p = withTransport(async () => ({ messageId: "<m1@x>" }));
    expect(await p.send("b@example.com", msg, "welcome:1")).toEqual({ id: "<m1@x>" });
  });
  it("a refused recipient is permanent", async () => {
    const p = withTransport(async () => Promise.reject(Object.assign(new Error("no"), { responseCode: 550 })));
    await expect(p.send("b@example.com", msg)).rejects.toBeInstanceOf(PermanentError);
  });
  it("a rate limit or sign-in error is retried, and the error names no address", async () => {
    const p = withTransport(async () => Promise.reject(Object.assign(new Error("b@example.com limit"), { responseCode: 421 })));
    const err = await p.send("b@example.com", msg).catch((e: Error) => e);
    expect(err).not.toBeInstanceOf(PermanentError);
    expect(String((err as Error).message)).not.toContain("@");
  });
});
