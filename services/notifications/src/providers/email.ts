import nodemailer from "nodemailer";
import { Resend } from "resend";
import { PermanentError, type Rendered } from "../templates.js";
import type { Provider } from "./types.js";

export class ResendEmail implements Provider {
  private client: Resend;
  constructor(apiKey: string, private from: string) {
    this.client = new Resend(apiKey);
  }
  async send(to: string, msg: Rendered, idempotencyKey?: string) {
    const { data, error } = await this.client.emails.send(
      { from: this.from, to, subject: msg.subject, text: msg.text, html: msg.html, ...(msg.headers ? { headers: msg.headers } : {}) },
      idempotencyKey ? { idempotencyKey } : undefined,
    );
    if (error) {
      // 4xx validation errors are permanent; rate limits / 5xx are retried.
      if (error.name === "validation_error" || error.name === "invalid_from_address") throw new PermanentError(error.message);
      throw new Error(`${error.name}: ${error.message}`);
    }
    return { id: data!.id };
  }
}

/** Dev/free-tier fallback when RESEND_API_KEY is unset: logs instead of sending. */
export class ConsoleEmail implements Provider {
  async send(to: string, msg: Rendered) {
    console.log(JSON.stringify({ level: "info", msg: "email (console provider)", to, subject: msg.subject }));
    return { id: `console-${Date.now()}` };
  }
}

/**
 * Any SMTP server: Gmail (smtp.gmail.com, an app password, about 500 emails a day, no domain needed), Brevo, or
 * Resend's SMTP once a domain is verified. Port 465 uses TLS from the start; 587 upgrades with STARTTLS.
 */
export class SmtpEmail implements Provider {
  private transport: ReturnType<typeof nodemailer.createTransport>;
  constructor(opts: { host: string; port: number; user: string; pass: string }, private from: string) {
    this.transport = nodemailer.createTransport({
      host: opts.host,
      port: opts.port,
      secure: opts.port === 465,
      requireTLS: opts.port !== 465,
      auth: { user: opts.user, pass: opts.pass },
    });
  }
  async send(to: string, msg: Rendered, idempotencyKey?: string) {
    try {
      const info = await this.transport.sendMail({
        from: this.from, to, subject: msg.subject, text: msg.text, html: msg.html,
        // Extra headers a template sets (the newsletter's List-Unsubscribe).
        ...(msg.headers ? { headers: msg.headers } : {}),
        // Lets the receiving server drop a repeat of the same message after a crash between send and markSent.
        messageId: idempotencyKey ? `<${idempotencyKey.replace(/[^A-Za-z0-9._-]/g, "-")}@ai-academy.outbox>` : undefined,
      });
      return { id: String(info.messageId ?? "smtp") };
    } catch (err) {
      const e = err as { code?: string; responseCode?: number; message?: string };
      // A bad address or a refused recipient won't get better on retry; sign-in, rate limits and network errors might.
      if (e.code === "EENVELOPE" || (e.responseCode !== undefined && e.responseCode >= 550 && e.responseCode <= 553)) {
        throw new PermanentError(`smtp ${e.responseCode ?? e.code}: recipient refused`);
      }
      throw new Error(`smtp ${e.responseCode ?? e.code ?? "error"}`);
    }
  }
  close() {
    this.transport.close();
  }
}
