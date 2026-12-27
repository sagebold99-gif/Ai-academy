import { z } from "zod";
import { safeRunError } from "@academy/shared/agents";
import { withPersona } from "@academy/shared/personas";
import type { LlmOptions } from "../../llm.js";
import { askModel, DATA_RULE } from "../model.js";
import { memoryNotes, type Handler, type HandlerResult, type TaskContext } from "../runtime.js";
import {
  campaignPlanInput, campaignReviewInput,
  type BrandFields, type CampaignFacts, type CampaignPast, type CampaignPlanInput, type CampaignReviewInput, type CampaignStats,
} from "./contracts.js";

/**
 * Campaign manager (marketing, docs/automation/campaigns.md): owns each occasion campaign from the proposal to the
 * report. The scanner (ops.scan_campaigns) proposes the next occasion on the calendar and closes a campaign after its
 * last day; this agent does the words and the reading of the numbers.
 *
 * campaign.plan    The banner line and the offer email for a proposed campaign. Terms, dates and prices are written
 *                  by code from the campaign's facts; the hub-json model only writes the email's two opening
 *                  paragraphs, and code checks them (the right discount and code, no rupee amounts, no promises, no
 *                  outside links). Without a model, or when its answer fails twice, a plain template is used, so a
 *                  campaign never waits on a model. Hands off campaign.launch and, when someone asked for offer
 *                  emails, campaign.announce (both outward: only the superadmin's approval starts a discount or
 *                  sends an email).
 * campaign.review  After the last day: views, checkouts, sales and revenue, set against the same number of days
 *                  before and against earlier campaigns, with what to try next. All of it by code, so the numbers
 *                  are exactly the database's. Hands off owner.report and writes one note to the marketing memory
 *                  that the next plan reads.
 */

export const CAMPAIGN_PROMPT = "campaign-plan@1";
export const MAX_INTRO_WORDS = 120;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2027-01-26" as "26 Jan". */
export function dayLabel(iso: string): string {
  const [, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[(m ?? 1) - 1] ?? ""}`.trim();
}
/** Days from the first to the last day, both counted. */
export function daysBetween(startsOn: string, endsOn: string): number {
  return Math.round((Date.parse(`${endsOn}T00:00:00Z`) - Date.parse(`${startsOn}T00:00:00Z`)) / 86_400_000) + 1;
}
/** Whole rupees with Indian grouping, from paise. */
export const inr = (paise: number) => `₹${Math.round(paise / 100).toLocaleString("en-IN")}`;
/** The fee after the discount, in paise, as the checkout works a percent coupon out (the discount is rounded down to the paisa). */
export const discounted = (paise: number, percent: number) => paise - Math.floor((paise * percent) / 100);
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const DEFAULT_BRAND: BrandFields = { academy_name: "Ship AI Academy", voice: null, website_url: null, banned_words: [] };

/** The line the site shows. Always from the campaign's own terms. */
export function bannerLine(c: CampaignFacts): string {
  return `${c.name}: ${c.percent}% off every course until ${dayLabel(c.ends_on)}. Use code ${c.code} at checkout.`.slice(0, 160);
}

export function emailSubject(c: CampaignFacts): string {
  return `${c.name}: ${c.percent}% off every course until ${dayLabel(c.ends_on)}`.slice(0, 150);
}

/** Fees with the offer, one course a line, cheapest way in first. Before GST, as the course pages show them. */
export function priceLines(c: CampaignFacts, max = 12): string[] {
  const lines = c.courses.slice(0, max).map((k) => {
    const self = `${k.title}: ${inr(discounted(k.price_paise, c.percent))} + GST instead of ${inr(k.price_paise)} + GST`;
    return k.cohort_price_paise
      ? `${self} (live cohort ${inr(discounted(k.cohort_price_paise, c.percent))} + GST instead of ${inr(k.cohort_price_paise)} + GST)`
      : self;
  });
  if (c.courses.length > max) lines.push(`and ${c.courses.length - max} more`);
  return lines;
}

const PROMISE = /\b(guarantee[sd]?|100%|placement|get (a|the) job|double your|risk[- ]free|last chance|hurry|only \d+ (seats|spots) left)\b/i;
const MONEY = /(₹|\brs\.?\s?\d|\binr\b|\$\s?\d|\busd\b)/i;

/** Code checks on the model's opening paragraphs. Empty = fine. */
export function introChecks(intro: string, c: CampaignFacts, brand: BrandFields): string[] {
  const findings: string[] = [];
  if (words(intro) > MAX_INTRO_WORDS) findings.push(`It is ${words(intro)} words; keep it to ${MAX_INTRO_WORDS}.`);
  for (const m of intro.matchAll(/(\d+(?:\.\d+)?)\s*(?:%|percent)/gi)) {
    if (Number(m[1]) !== c.percent) findings.push(`It names ${m[1]}%, but the offer is ${c.percent}%.`);
  }
  if (MONEY.test(intro)) findings.push("It names an amount of money; the email lists the prices itself.");
  if (PROMISE.test(intro)) findings.push("It makes a promise or invents urgency (results, jobs, placements, seats left).");
  if (/https?:\/\/|www\./i.test(intro)) findings.push("It has a link; the email adds the site's address itself.");
  if (/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(intro)) findings.push("It contains an email address.");
  if (/\bunsubscribe\b/i.test(intro)) findings.push("It writes its own unsubscribe line; the email adds that itself.");
  if (/[<>]/.test(intro)) findings.push("It has < or >.");
  const low = intro.toLowerCase();
  const banned = brand.banned_words.map((w) => w.trim()).filter((w) => w && low.includes(w.toLowerCase()));
  if (banned.length) findings.push(`It uses words the brand avoids: ${banned.join(", ")}.`);
  return findings;
}

export function introAnswer(c: CampaignFacts, brand: BrandFields) {
  return z.object({ intro: z.string().trim().min(60).max(900) }).superRefine((a, ctx) => {
    for (const f of introChecks(a.intro, c, brand)) ctx.addIssue({ code: "custom", path: ["intro"], message: f });
  });
}

export function introSystem(brand: BrandFields): string {
  return withPersona("campaign-manager", [
    `You write the opening of an offer email for ${brand.academy_name}, an online academy that teaches practical AI to`,
    "working professionals and students in India. The readers asked to hear about course offers.",
    DATA_RULE,
    `Voice: ${brand.voice || "Friendly, clear and practical. No hype. Explain any jargon."}`,
    "Write two short paragraphs: first the occasion and the offer in one or two plain sentences, then why this is a",
    "sensible moment to start learning. Use only the facts you are given. If you name the discount, name it exactly as",
    "given. Do not name any amount of money, any link or any email address: the email adds the prices, the code and",
    "the site's address after your text. Never promise results, jobs or placements, and never invent urgency.",
    `Plain text only: no markdown, no emojis, no greeting and no sign-off (the email adds both). ${MAX_INTRO_WORDS - 20} words at most.`,
    "If an owner_note is given, follow every point of it.",
    'Reply with one JSON object and nothing else: {"intro": "the two paragraphs"}.',
  ].join("\n"));
}

/** The plain opening used without a model, or when its answer fails the checks twice. */
export function templateIntro(c: CampaignFacts): string {
  const days = daysBetween(c.starts_on, c.ends_on);
  return [
    `For ${c.name.replace(/\s+offer$/i, "")}, every course at the academy is ${c.percent}% off from ${dayLabel(c.starts_on)} to ${dayLabel(c.ends_on)} (${plural(days, "day")}).`,
    "If you have been meaning to start, this is a good week for it: the lessons, labs, exam and certificate are the same, and you learn at your own pace.",
  ].join("\n\n");
}

/** The whole email text: greeting, the opening, then terms, prices and sign-off written by code. */
export function emailBody(c: CampaignFacts, brand: BrandFields, intro: string): string {
  const prices = priceLines(c, 8);
  return [
    "Hi there,",
    intro.trim(),
    `Use code ${c.code} at checkout for ${c.percent}% off any course, self-paced or live cohort. It works from ${dayLabel(c.starts_on)} to ${dayLabel(c.ends_on)} (India time), once per person.`,
    ...(prices.length ? [`What it comes to:\n${prices.map((l) => `- ${l}`).join("\n")}`] : []),
    ...(brand.website_url ? [`Have a look: ${brand.website_url}`] : []),
    `The ${brand.academy_name} team`,
  ].join("\n\n").slice(0, 4000);
}

/** A caption the superadmin can post by hand. Nothing posts it. */
export function socialCaption(c: CampaignFacts, brand: BrandFields): string {
  return [
    `${c.name}: ${c.percent}% off every course at ${brand.academy_name}, ${dayLabel(c.starts_on)} to ${dayLabel(c.ends_on)}.`,
    `Use code ${c.code} at checkout.${brand.website_url ? ` ${brand.website_url}` : ""}`,
  ].join("\n");
}

const pastLine = (p: CampaignPast) =>
  `- ${p.name} (${p.percent}%, ${plural(p.days, "day")}, ended ${p.ended_on}): ${plural(p.views, "view")}, ${plural(p.checkouts, "checkout view")}, ${plural(p.paid, "sale")}, ${inr(p.revenue_paise)}; the same number of days before it had ${plural(p.before_paid, "sale")}.`;

/** A caution from earlier campaigns, or null. */
export function planCaution(c: CampaignFacts, past: CampaignPast[]): string | null {
  const [last, prev] = past;
  if (last && prev && last.paid <= last.before_paid && prev.paid <= prev.before_paid) {
    return "The last two campaigns sold no more than the days before them. Consider rejecting this one, or changing its discount or dates on Admin > Campaigns.";
  }
  if (last && last.views > 0 && last.checkouts === 0) {
    return `In the last campaign ${plural(last.views, "visitor")} saw the offer and nobody opened checkout with it.`;
  }
  return null;
}

async function plan(t: CampaignPlanInput, ctx: TaskContext, llm: LlmOptions | null, log: (m: string) => void): Promise<HandlerResult> {
  const c = t.campaign;
  const brand = c.brand ?? DEFAULT_BRAND;
  const days = daysBetween(c.starts_on, c.ends_on);
  const banner = bannerLine(c);
  const subject = emailSubject(c);

  let intro = templateIntro(c);
  let model: string | null = null;
  let wrote: "model" | "template" = "template";
  if (llm) {
    try {
      const a = await askModel({
        llm,
        system: introSystem(brand),
        user: JSON.stringify({
          occasion: c.name, discount_percent: c.percent, first_day: dayLabel(c.starts_on), last_day: dayLabel(c.ends_on), days,
          note: c.note ?? null, courses: c.courses.slice(0, 8).map((k) => k.title),
          ...(t.owner_note ? { owner_note: t.owner_note } : {}),
        }),
        schema: introAnswer(c, brand),
      });
      intro = a.value.intro;
      model = a.model;
      wrote = "model";
    } catch (e) {
      log(`campaign-plan: the model's opening was not usable (${safeRunError(e)}); using the plain one`);
    }
  }
  const body = emailBody(c, brand, intro);
  const lessons = memoryNotes(ctx.memory, "dept:marketing").filter((n) => n.key.startsWith("campaign.")).slice(-3);
  const caution = planCaution(c, t.past);
  const span = `${dayLabel(c.starts_on)} to ${dayLabel(c.ends_on)}`;
  const subs = c.subscribers;

  const sections = [
    { label: "Offer", text: `${c.percent}% off every paid course, self-paced and live cohort, with code ${c.code}.\n${span}, ${plural(days, "day")}, India time. Once per person, and not on top of another coupon.` },
    { label: "Fees with the offer (before GST)", text: priceLines(c).map((l) => `- ${l}`).join("\n") || "No paid course is published yet." },
    { label: "What approving does", text: `Creates the coupon ${c.code} with these dates. The banner line and the code show on the site only inside the dates, and the code stops working by itself after ${dayLabel(c.ends_on)}. To change the discount (5 to 10%) or the dates, do it on Admin > Campaigns before approving: these drafts are then written again. To end it early, press Stop there.` },
    { label: "Announcement", text: subs > 0 ? `An email draft for the ${plural(subs, "subscriber")} who asked for offers waits as its own item. It can only be approved after this one.` : "Nobody has asked for offer emails yet, so there is no email draft: the offer shows on the site only." },
    { label: "Caption you can post yourself", text: socialCaption(c, brand) },
    { label: "Earlier campaigns", text: [...t.past.map(pastLine), ...lessons.map((n) => `- Note: ${n.text.slice(0, 400)}`), ...(caution ? [caution] : [])].join("\n").slice(0, 3000) || "This is the first campaign, so there is nothing to compare with yet." },
    ...(t.owner_note ? [{ label: "Your note", text: t.owner_note.slice(0, 3000) }] : []),
  ];

  const handoffs: NonNullable<HandlerResult["handoffs"]> = [{
    type: "campaign.launch",
    key: "launch",
    input: {
      campaign_id: t.campaign_id, campaign: c, past: t.past,
      draft: banner, draft_label: "Banner line on the site", to: "Everyone who visits the site while the offer is on",
      sections,
      owner_brief: {
        title: `${c.name}: ${c.percent}% off, ${span}`.slice(0, 120),
        summary: `A ${c.percent}% discount on every paid course for ${plural(days, "day")}, with code ${c.code}. Approving creates the coupon; nothing shows before ${dayLabel(c.starts_on)} or after ${dayLabel(c.ends_on)}.${caution ? " Earlier campaigns give a reason to think twice: see below." : ""}`.slice(0, 600),
        risk: "medium",
      },
    },
  }];
  if (subs > 0) {
    handoffs.push({
      type: "campaign.announce",
      key: "announce",
      input: {
        campaign_id: t.campaign_id, subject, draft: body, draft_label: "Email text",
        to: `${plural(subs, "subscriber")} who asked for offer emails`,
        sections: [
          { label: "Subject", text: subject },
          { label: "Sending", text: `One email to each of the ${plural(subs, "subscriber")} who ticked offer emails and confirmed their address, at most 90 a day, none in the campaign's last 12 hours. Each has an unsubscribe link. It can go only after the campaign itself is approved, and a person never gets it twice.` },
        ],
        owner_brief: {
          title: `Offer email: ${c.name}`.slice(0, 120),
          summary: `The announcement of the ${c.percent}% offer (code ${c.code}, ${span}) for ${plural(subs, "subscriber")} who asked for offers. ${wrote === "model" ? "The opening was written by the model and passed the checks" : "Written from the plain template"}; the terms and prices come from the campaign.`.slice(0, 600),
          risk: "medium",
        },
      },
    });
  }
  return {
    output: { banner, subject, announce: subs > 0, wrote, words: words(body), _meta: { prompt: CAMPAIGN_PROMPT, route: llm?.model ?? null, model } },
    handoffs,
  };
}

const pct = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : "n/a");

/** What the numbers say and what to try next, most important first. Rules only, so it reads the same every time. */
export function reviewLessons(c: CampaignFacts, s: CampaignStats, status: "ended" | "stopped"): string[] {
  const out: string[] = [];
  if (status === "stopped") out.push("You stopped this campaign before its last day, so its numbers cover a shorter window than planned.");
  if (s.views === 0) {
    out.push("No views were counted. Either nobody visited while it ran, or the site's counting was off (it needs SUPABASE_SECRET_KEY on the web app).");
  }
  if (s.paid === 0) {
    out.push(`No sale used the code. ${s.checkouts > 0 ? `${plural(s.checkouts, "visitor")} opened checkout with it and left` : "Nobody opened checkout with it"}.`);
  } else if (s.all_paid > s.before_paid) {
    out.push(`Sales rose: ${s.all_paid} in the window against ${s.before_paid} in the same number of days before. ${s.paid} of them used the code, giving up ${inr(s.discount_paise)} in discounts for ${inr(s.revenue_paise)} in fees.`);
  } else {
    out.push(`Sales did not rise: ${s.all_paid} in the window against ${s.before_paid} in the same number of days before. The ${plural(s.paid, "sale")} with the code would likely have happened anyway, at a cost of ${inr(s.discount_paise)} in discounts.`);
  }
  if (s.checkouts >= 5 && s.paid * 5 < s.checkouts) {
    out.push(`Most people who opened checkout with the code did not pay (${s.paid} of ${s.checkouts}). The price after the discount, or the payment step, is where they stop.`);
  }
  if (s.views >= 20 && s.checkouts * 50 < s.views) {
    out.push(`Few of the people who saw the offer opened checkout (${s.checkouts} of ${s.views}). The banner line or the size of the discount did not move them.`);
  }
  if (s.refunded > 0) out.push(`${plural(s.refunded, "order")} with the code ${s.refunded === 1 ? "was" : "were"} refunded.`);
  // Next time.
  if (s.paid > 0 && s.all_paid > s.before_paid) {
    out.push(`Next time: keep ${c.percent}% for this occasion.`);
  } else if (c.percent < 10) {
    out.push("Next time: try this occasion once at 10%, or with a different banner line, before dropping it.");
  } else {
    out.push("Next time: 10% did not lift sales here, so consider dropping this occasion from the calendar.");
  }
  return out;
}

function review(t: CampaignReviewInput): HandlerResult {
  const { campaign: c, stats: s } = t;
  const days = daysBetween(c.starts_on, c.ends_on);
  const lessons = reviewLessons(c, s, t.status);
  const numbers = [
    `Saw the offer: ${plural(s.views, "visitor")} (counted once a day each)`,
    `Opened checkout with the code: ${s.checkouts} (${pct(s.checkouts, s.views)} of those who saw it)`,
    `Orders placed with the code: ${s.orders}`,
    `Paid: ${s.paid} (${pct(s.paid, s.checkouts)} of checkout views)${s.refunded ? `, refunded later: ${s.refunded}` : ""}`,
    `Fees from those sales, before GST: ${inr(s.revenue_paise)}`,
    `Discount given: ${inr(s.discount_paise)}`,
  ];
  const compare = [
    `All sales in the window, with or without the code: ${s.all_paid}, ${inr(s.all_revenue_paise)}`,
    `The same number of days before it: ${s.before_paid}, ${inr(s.before_revenue_paise)}`,
  ];
  const note = `${c.name}, ${c.percent}% for ${plural(days, "day")} (${c.starts_on} to ${c.ends_on}${t.status === "stopped" ? ", stopped early" : ""}): ${plural(s.views, "view")}, ${plural(s.checkouts, "checkout view")}, ${plural(s.paid, "sale")} with the code, ${inr(s.revenue_paise)}; all sales ${s.all_paid} against ${s.before_paid} before. ${lessons[lessons.length - 1] ?? ""}`.slice(0, 900);
  const sections = [
    { label: "Numbers", text: numbers.map((l) => `- ${l}`).join("\n") },
    { label: "Against normal days", text: compare.map((l) => `- ${l}`).join("\n") },
    ...(s.by_course.length ? [{ label: "By course", text: s.by_course.map((k) => `- ${k.title}: ${plural(k.paid, "sale")}, ${inr(k.revenue_paise)}`).join("\n").slice(0, 3000) }] : []),
    ...(s.by_day.length ? [{ label: "By day", text: s.by_day.map((d) => `- ${dayLabel(d.day)}: ${plural(d.views, "view")}, ${plural(d.checkouts, "checkout view")}, ${plural(d.paid, "sale")}`).join("\n").slice(0, 3000) }] : []),
    { label: "What it says, and what to try next", text: lessons.map((l) => `- ${l}`).join("\n").slice(0, 3000) },
    ...(t.past.length ? [{ label: "Earlier campaigns", text: t.past.map(pastLine).join("\n").slice(0, 3000) }] : []),
  ];
  return {
    output: { views: s.views, checkouts: s.checkouts, paid: s.paid, revenue_paise: s.revenue_paise, lifted: s.all_paid > s.before_paid },
    handoffs: [{
      type: "owner.report",
      key: "report",
      input: {
        to: "The superadmin",
        sections,
        owner_brief: {
          title: `${c.name}: ${plural(s.paid, "sale")}, ${inr(s.revenue_paise)}`.slice(0, 120),
          summary: `${c.percent}% for ${plural(days, "day")}${t.status === "stopped" ? ", stopped early" : ""}. ${plural(s.views, "visitor")} saw it, ${s.checkouts} opened checkout with the code and ${s.paid} paid. Sales in the window: ${s.all_paid}, against ${s.before_paid} in the days before. Approving marks the report read; nothing leaves the academy.`.slice(0, 600),
          risk: "low",
        },
      },
    }],
    memory: [{ scope: "dept:marketing", key: `campaign.${c.code.toLowerCase()}`, value: { text: note } }],
  };
}

/** The Campaign manager's handler. `llm` is optional: without it the offer email uses the plain opening. */
export function campaignManagerHandler(llm: LlmOptions | null, log: (m: string) => void = () => {}): Handler {
  return async (task, ctx) => {
    if (task.type === "campaign.plan") return plan(campaignPlanInput.parse(task.input), ctx, llm, log);
    if (task.type === "campaign.review") return review(campaignReviewInput.parse(task.input));
    throw new Error(`the Campaign manager does not handle ${task.type}`);
  };
}
