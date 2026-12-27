import { describe, expect, it } from "vitest";
import { PermanentError, render } from "../src/templates.js";

const SITE = "https://ai-academy-prod.vercel.app";
const TOKEN = "a".repeat(64);

describe("newsletter templates (agent team R4)", () => {
  it("asks to confirm with the site's link and says what happens if it wasn't them", () => {
    const m = render("newsletter_confirm", { token: TOKEN }, SITE);
    expect(m.subject).toMatch(/Confirm/);
    expect(m.text).toContain(`${SITE}/newsletter/confirm?token=${TOKEN}`);
    expect(m.text).toMatch(/ignore this email/);
    expect(m.html).toContain(`href="${SITE}/newsletter/confirm?token=${TOKEN}"`);
  });

  it("refuses a confirmation without a valid token", () => {
    expect(() => render("newsletter_confirm", { token: "x" }, SITE)).toThrow(PermanentError);
  });

  it("sends the approved text with why they get it, the unsubscribe link and a List-Unsubscribe header", () => {
    const m = render("newsletter", { subject: "This week in AI", body: "Hi there,\n\nA <model> got faster.\nMore soon.", unsubscribeToken: TOKEN }, SITE);
    const link = `${SITE}/newsletter/unsubscribe?token=${TOKEN}`;
    expect(m.subject).toBe("This week in AI");
    expect(m.text.startsWith("Hi there,\n\nA <model> got faster.")).toBe(true);
    expect(m.text).toMatch(/because you signed up for the AI Academy newsletter/);
    expect(m.text).toContain(`Unsubscribe: ${link}`);
    expect(m.html).toContain("<p>A &lt;model&gt; got faster.<br>More soon.</p>");
    expect(m.html).toContain(`href="${link}"`);
    expect(m.headers).toEqual({ "List-Unsubscribe": `<${link}>` });
  });

  it("tells an offer email's reader that they asked for offers, with the same unsubscribe link", () => {
    const m = render("newsletter", { kind: "offer", subject: "Republic Day offer: 5% off", body: "Hi there,\n\nUse code REPUBLICDAY27.", unsubscribeToken: TOKEN }, SITE);
    const link = `${SITE}/newsletter/unsubscribe?token=${TOKEN}`;
    expect(m.text).toMatch(/because you asked to hear about course offers when you signed up/);
    expect(m.html).toMatch(/asked to hear about course offers/);
    expect(m.text).toContain(`Unsubscribe: ${link}`);
    expect(m.headers).toEqual({ "List-Unsubscribe": `<${link}>` });
  });

  it("never sends a newsletter that can't be unsubscribed from", () => {
    expect(() => render("newsletter", { subject: "s", body: "text" }, SITE)).toThrow(PermanentError);
    expect(() => render("newsletter", { subject: "s", body: "", unsubscribeToken: TOKEN }, SITE)).toThrow(PermanentError);
  });

  it("keeps the subject on one line", () => {
    expect(render("newsletter", { subject: "a\r\nBcc: x", body: "text", unsubscribeToken: TOKEN }, SITE).subject).toBe("a Bcc: x");
  });
});
