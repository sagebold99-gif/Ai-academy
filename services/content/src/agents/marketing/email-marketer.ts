import { z } from "zod";
import type { LlmOptions } from "../../llm.js";
import { askModel, DATA_RULE } from "../model.js";
import type { Handler } from "../runtime.js";
import { emailDraftInput, type BrandFields, type EmailDraftInput } from "./contracts.js";
import { withPersona } from "@academy/shared/personas";

/**
 * Email marketer (marketing): the weekly newsletter. The Friday scanner (ops.scan_newsletter) brings the week's picked
 * stories, the approved posts and the number of confirmed subscribers; the hub-json model writes a subject and a
 * plain-text body from those facts only. Code checks run on the answer (length, prices and offers, promises, links
 * outside the academy, banned words); a failing answer gets one correction round, then the task tries again. The
 * draft goes to the superadmin as email.campaign (outward): only the approval sends it, at most 90 emails a day.
 * The email adds the unsubscribe line and why the person gets it (services/notifications template "newsletter").
 */

export const EMAIL_PROMPT = "email-draft@2";
export const MAX_WORDS = 400;
export const PER_DAY = 90;

const hostOf = (u: string | null | undefined) => {
  try {
    return u ? new URL(u).host : null;
  } catch {
    return null;
  }
};

const PRICE = /(₹|\brs\.?\s?\d|\binr\b|\$\s?\d|\busd\b|\bprices?\b|\bfees?\b|\bdiscounts?\b|\d+\s?% off|\bcoupons?\b|\bpromo\b|\boffer ends\b|\blimited time\b|\bfree trial\b)/i;
const PROMISE = /\b(guarantee[sd]?|100%|placement|get (a|the) job|double your|risk[- ]free)\b/i;

export const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

/** The newsletter's code checks. Empty = fine. */
export function newsletterChecks(subject: string, body: string, brand: BrandFields): string[] {
  const findings: string[] = [];
  const text = `${subject}\n${body}`;
  if (words(body) > MAX_WORDS) findings.push(`The text is ${words(body)} words; keep it to ${MAX_WORDS}.`);
  if (PRICE.test(text)) findings.push("It mentions prices, fees, discounts or offers; the newsletter never does.");
  if (PROMISE.test(text)) findings.push("It makes a promise or guarantee (results, jobs, placements).");
  const site = hostOf(brand.website_url);
  const links = text.match(/https?:\/\/[^\s)>\]]+/gi) ?? [];
  if (links.some((l) => hostOf(l) !== site)) findings.push("It links outside the academy's own site.");
  if (/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(text)) findings.push("It contains an email address.");
  if (/\bunsubscribe\b/i.test(body)) findings.push("It writes its own unsubscribe line; the email adds that itself.");
  const low = text.toLowerCase();
  const banned = brand.banned_words.map((w) => w.trim()).filter((w) => w && low.includes(w.toLowerCase()));
  if (banned.length) findings.push(`It uses words the brand avoids: ${banned.join(", ")}.`);
  return findings;
}

/** The model's answer, with the code checks inside the schema so a failing answer gets one correction round. */
export function newsletterAnswer(brand: BrandFields) {
  return z
    .object({
      subject: z.string().trim().min(3).max(90),
      body: z.string().trim().min(200).max(4000),
    })
    .superRefine((a, ctx) => {
      for (const f of newsletterChecks(a.subject, a.body, brand)) ctx.addIssue({ code: "custom", path: ["body"], message: f });
    });
}

export function emailSystem(brand: BrandFields): string {
  return withPersona("email-marketer", [
    `You write the weekly email newsletter of ${brand.academy_name}, an online academy that teaches practical AI to`,
    "working professionals and students in India.",
    DATA_RULE,
    `Voice: ${brand.voice || "Friendly, clear and practical. No hype. Explain any jargon."}`,
    "Use only the stories and posts you are given. For each story you include, say in one or two sentences what",
    "happened and why it matters to someone learning AI. Never mention prices, fees, discounts, offers, deadlines or",
    "future dates, and never promise results, jobs or placements.",
    `No links${brand.website_url ? ` except the academy's site, ${brand.website_url}` : ""}. No email addresses.`,
    "Plain text only: no markdown, no headings with #, no emojis. Start with \"Hi there,\" and end with",
    `"The ${brand.academy_name} team". Do not add an unsubscribe line: the email adds it. ${MAX_WORDS - 50} words at most.`,
    "If an owner_note is given, rewrite the previous draft so it meets every point of the note.",
    'Reply with one JSON object and nothing else: {"subject": "under 80 characters", "body": "the email text"}.',
  ].join("\n"));
}

export function emailUserMessage(t: EmailDraftInput): string {
  return JSON.stringify({
    week: t.week,
    stories: t.stories.map((s) => ({ title: s.title.slice(0, 300), summary: s.summary.slice(0, 800) })),
    posts: t.posts.map((p) => ({ headline: p.headline ?? null, text: p.text.slice(0, 500) })),
    ...(t.owner_note ? { owner_note: t.owner_note, previous_subject: t.subject ?? null, previous_draft: t.draft ?? null } : {}),
  });
}

/** How many days the campaign takes at PER_DAY a day (today counts as the first). */
export const daysFor = (n: number) => Math.max(1, Math.ceil(n / PER_DAY));

export function emailMarketerHandler(llm: LlmOptions): Handler {
  return async (task) => {
    const t = emailDraftInput.parse(task.input);
    const a = await askModel({ llm, system: emailSystem(t.brand), user: emailUserMessage(t), schema: newsletterAnswer(t.brand) });
    const { subject, body } = a.value;
    const n = t.subscribers;
    const days = daysFor(n);
    const who = n === 1 ? "1 confirmed subscriber" : `${n} confirmed subscribers`;
    return {
      output: { subject, words: words(body), stories: t.stories.length, posts: t.posts.length, _meta: { prompt: EMAIL_PROMPT, route: llm.model, model: a.model } },
      handoffs: [{
        type: "email.campaign",
        key: t.week,
        input: {
          week: t.week, stories: t.stories, posts: t.posts, subscribers: n, brand: t.brand,
          subject, draft: body, draft_label: "Newsletter text", to: who,
          sections: [
            { label: "Subject", text: subject },
            { label: "Stories used", text: t.stories.map((s) => `- ${s.title}`).join("\n").slice(0, 3000) },
            { label: "Sending", text: `One email to each of ${who}, at most ${PER_DAY} a day, so it takes ${days === 1 ? "1 day" : `${days} days`}. Each email has an unsubscribe link and says why they get it.` },
            ...(t.owner_note ? [{ label: "Your note", text: t.owner_note.slice(0, 3000) }] : []),
          ],
          owner_brief: {
            title: `Newsletter for ${t.week}`,
            summary: `The weekly newsletter from ${t.stories.length} ${t.stories.length === 1 ? "story" : "stories"}${t.posts.length ? ` and ${t.posts.length} approved ${t.posts.length === 1 ? "post" : "posts"}` : ""}, ${words(body)} words. Approving emails ${who}; it passed the checks (no prices, offers or promises, no outside links).`,
            risk: "medium",
          },
        },
      }],
    };
  };
}
