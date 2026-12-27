import { describe, expect, it } from "vitest";
import { personaPrompt } from "@academy/shared/personas";
import type { LlmOptions } from "../src/llm.js";
import type { ClaimedTask, TaskContext } from "../src/agents/runtime.js";
import type { R4Deps } from "../src/agents/r4.js";
import { marketingAgents } from "../src/agents/marketing/index.js";
import {
  bannerLine, campaignManagerHandler, dayLabel, daysBetween, discounted, emailBody, inr, introChecks, introSystem, planCaution,
  priceLines, reviewLessons, templateIntro,
} from "../src/agents/marketing/campaign-manager.js";
import { campaignAnnounceInput, campaignLaunchInput, campaignPlanInput, type CampaignFacts, type CampaignStats } from "../src/agents/marketing/contracts.js";

const EMPTY: TaskContext = { chain: [], memory: [] };
const task = (type: string, input: Record<string, unknown>): ClaimedTask => ({ id: 11, type, input, attempts: 1, parent_id: null, root_id: 11 });
const BRAND = { academy_name: "Ship AI Academy", voice: "Friendly and plain.", website_url: "https://shipaiacademy.com", banned_words: ["get rich"] };
const ID = "3f0c8a52-6f1b-4c0e-9a3d-2b7e5d1c4a90";

const CAMPAIGN: CampaignFacts = {
  id: ID, name: "Republic Day offer", code: "REPUBLICDAY27", percent: 5, banner: null,
  starts_on: "2027-01-22", ends_on: "2027-01-26", note: null, subscribers: 3, brand: BRAND,
  courses: [
    { title: "Machine Learning", slug: "machine-learning", price_paise: 3499900, cohort_price_paise: null },
    { title: "Data Science", slug: "data-science", price_paise: 2499900, cohort_price_paise: 4999900 },
  ],
};
const PLAN = { campaign_id: ID, campaign: CAMPAIGN, past: [] };

/** A model endpoint that answers with the given replies in order and records each request. */
function hub(...replies: unknown[]): LlmOptions & { requests: { body: Record<string, unknown> }[] } {
  const requests: { body: Record<string, unknown> }[] = [];
  let i = 0;
  const fetchImpl = (async (_url: string, init: { body: string }) => {
    requests.push({ body: JSON.parse(init.body) });
    const r = replies[Math.min(i++, replies.length - 1)];
    return new Response(JSON.stringify({ model: "groq/llama-3.1-8b", choices: [{ message: { content: typeof r === "string" ? r : JSON.stringify(r) } }] }), { status: 200 });
  }) as unknown as typeof fetch;
  return {
    baseUrl: "https://api.cloudflare.com/client/v4/accounts/acc/ai/v1", model: "hub-json", apiKey: "cf-token", timeoutMs: 1000,
    gateway: "llm-hub", privateGateway: "llm-hub-private", fetchImpl, requests,
  };
}

const GOOD_INTRO =
  "Republic Day week is a fine time to pick up something new, and every course at the academy is 5% off for it.\n\n" +
  "If machine learning or data science has been on your list, a quiet long weekend is a good place to begin, one lesson at a time.";

describe("campaign words and sums", () => {
  it("writes dates, days and rupees plainly", () => {
    expect(dayLabel("2027-01-26")).toBe("26 Jan");
    expect(daysBetween("2027-01-22", "2027-01-26")).toBe(5);
    expect(daysBetween("2027-12-26", "2028-01-01")).toBe(7);
    expect(inr(3499900)).toBe("₹34,999");
  });

  it("works the fee out as the checkout does: the discount is rounded down", () => {
    expect(discounted(2000000, 10)).toBe(1800000);
    expect(discounted(3499900, 5)).toBe(3324905);
    expect(discounted(999, 5)).toBe(999 - 49);
  });

  it("builds the banner line and the price list from the campaign's own terms", () => {
    expect(bannerLine(CAMPAIGN)).toBe("Republic Day offer: 5% off every course until 26 Jan. Use code REPUBLICDAY27 at checkout.");
    expect(bannerLine({ ...CAMPAIGN, name: "A very long name for an occasion that somebody typed into the calendar by hand, twice over, and then some more" }).length).toBeLessThanOrEqual(160);
    const lines = priceLines(CAMPAIGN);
    expect(lines[0]).toBe("Machine Learning: ₹33,249 + GST instead of ₹34,999 + GST");
    expect(lines[1]).toMatch(/^Data Science: ₹23,749 \+ GST instead of ₹24,999 \+ GST \(live cohort ₹47,499 \+ GST instead of ₹49,999 \+ GST\)$/);
  });

  it("checks the model's opening: discount, money, promises, links, length, banned words", () => {
    expect(introChecks(GOOD_INTRO, CAMPAIGN, BRAND)).toEqual([]);
    expect(introChecks(templateIntro(CAMPAIGN), CAMPAIGN, BRAND)).toEqual([]);
    const bad = introChecks(`Get rich with 50% off! Only ₹999. We guarantee a job. See https://other.example ${"word ".repeat(130)}`, CAMPAIGN, BRAND).join(" ");
    expect(bad).toMatch(/50%, but the offer is 5%/);
    expect(bad).toMatch(/amount of money/);
    expect(bad).toMatch(/promise/);
    expect(bad).toMatch(/link/);
    expect(bad).toMatch(/keep it to 120/);
    expect(bad).toMatch(/get rich/);
  });

  it("starts the model prompt with the persona", () => {
    const system = introSystem(BRAND);
    expect(system.startsWith(personaPrompt("campaign-manager") + "\n\n")).toBe(true);
    expect(system).toContain("not a person");
    expect(system.slice(personaPrompt("campaign-manager").length)).not.toMatch(/\nYou are (the|an?) /);
  });
});

describe("Campaign manager: the plan", () => {
  it("works without a model: a template email, a launch and an announcement for the superadmin", async () => {
    const r = await campaignManagerHandler(null)(task("campaign.plan", PLAN), EMPTY);
    expect(r.output).toMatchObject({ banner: bannerLine(CAMPAIGN), announce: true, wrote: "template" });
    expect(r.handoffs!.map((h) => h.type)).toEqual(["campaign.launch", "campaign.announce"]);
    const launch = campaignLaunchInput.parse(r.handoffs![0]!.input);
    expect(launch.draft).toBe(bannerLine(CAMPAIGN));
    expect(launch.owner_brief.title).toBe("Republic Day offer: 5% off, 22 Jan to 26 Jan");
    expect(launch.sections.find((s) => s.label === "Offer")?.text).toMatch(/5 days/);
    expect(launch.sections.find((s) => s.label === "Earlier campaigns")?.text).toMatch(/first campaign/);
    // A launch sent back by the superadmin comes round as a plan again: its input must still be a valid plan.
    expect(campaignPlanInput.parse({ ...r.handoffs![0]!.input, owner_note: "Warmer, please." }).owner_note).toBe("Warmer, please.");
    const announce = campaignAnnounceInput.parse(r.handoffs![1]!.input);
    expect(announce.to).toBe("3 subscribers who asked for offer emails");
    expect(announce.draft).toContain("REPUBLICDAY27");
    expect(announce.draft).toContain("Machine Learning: ₹33,249 + GST");
    // Every percentage in the email is the campaign's own: the database refuses anything else at approval.
    for (const m of `${announce.subject} ${announce.draft}`.matchAll(/(\d+(?:\.\d+)?)\s*%/g)) expect(Number(m[1])).toBe(5);
  });

  it("uses the model's opening when it passes the checks, after one correction round", async () => {
    const llm = hub({ intro: `${GOOD_INTRO} Fees start at ₹999.` }, { intro: GOOD_INTRO });
    const r = await campaignManagerHandler(llm)(task("campaign.plan", { ...PLAN, owner_note: "Mention the long weekend." }), EMPTY);
    expect(llm.requests).toHaveLength(2);
    expect(r.output).toMatchObject({ wrote: "model", _meta: { prompt: "campaign-plan@1", route: "hub-json" } });
    const announce = campaignAnnounceInput.parse(r.handoffs![1]!.input);
    expect(announce.draft).toContain("quiet long weekend");
    expect(JSON.parse((llm.requests[0]!.body as { messages: { content: string }[] }).messages[1]!.content)).toMatchObject({
      discount_percent: 5, last_day: "26 Jan", owner_note: "Mention the long weekend.",
    });
    const launch = campaignLaunchInput.parse(r.handoffs![0]!.input);
    expect(launch.sections.find((s) => s.label === "Your note")?.text).toBe("Mention the long weekend.");
  });

  it("falls back to the template when the model fails twice, so a campaign never waits on a model", async () => {
    const llm = hub({ intro: "Hurry! 70% off, last chance." });
    const logs: string[] = [];
    const r = await campaignManagerHandler(llm, (m) => logs.push(m))(task("campaign.plan", PLAN), EMPTY);
    expect(r.output).toMatchObject({ wrote: "template" });
    expect(logs.join(" ")).toMatch(/plain one/);
    expect(campaignAnnounceInput.parse(r.handoffs![1]!.input).draft).not.toMatch(/70%|Hurry/);
  });

  it("drafts no email when nobody asked for offers, and says so", async () => {
    const r = await campaignManagerHandler(null)(task("campaign.plan", { ...PLAN, campaign: { ...CAMPAIGN, subscribers: 0 } }), EMPTY);
    expect(r.handoffs!.map((h) => h.type)).toEqual(["campaign.launch"]);
    expect(campaignLaunchInput.parse(r.handoffs![0]!.input).sections.find((s) => s.label === "Announcement")?.text).toMatch(/Nobody has asked/);
  });

  it("brings earlier campaigns, their notes and a caution into the launch", async () => {
    const past = [
      { name: "Diwali offer", percent: 10, days: 7, ended_on: "2026-11-12", views: 40, checkouts: 6, paid: 1, revenue_paise: 2249910, before_paid: 2 },
      { name: "Teachers' Day offer", percent: 5, days: 4, ended_on: "2026-09-06", views: 25, checkouts: 2, paid: 0, revenue_paise: 0, before_paid: 0 },
    ];
    expect(planCaution(CAMPAIGN, past)).toMatch(/last two campaigns/);
    expect(planCaution(CAMPAIGN, [{ ...past[0]!, paid: 4 }, past[1]!])).toBeNull();
    const ctx: TaskContext = { chain: [], memory: [
      { scope: "dept:marketing", key: "campaign.diwali26", value: { text: "Diwali offer, 10% for 7 days: 1 sale." }, version: 1 },
      { scope: "dept:marketing", key: "brand.voice", value: { text: "Not a campaign note." }, version: 1 },
    ] };
    const r = await campaignManagerHandler(null)(task("campaign.plan", { ...PLAN, past }), ctx);
    const launch = campaignLaunchInput.parse(r.handoffs![0]!.input);
    const earlier = launch.sections.find((s) => s.label === "Earlier campaigns")!.text;
    expect(earlier).toMatch(/Diwali offer \(10%, 7 days, ended 2026-11-12\): 40 views, 6 checkout views, 1 sale, ₹22,499/);
    expect(earlier).toMatch(/Note: Diwali offer, 10% for 7 days: 1 sale\./);
    expect(earlier).not.toMatch(/Not a campaign note/);
    expect(launch.owner_brief.summary).toMatch(/think twice/);
  });

  it("refuses a campaign outside 5 to 10 percent, and a task type it does not own", async () => {
    await expect(campaignManagerHandler(null)(task("campaign.plan", { ...PLAN, campaign: { ...CAMPAIGN, percent: 25 } }), EMPTY)).rejects.toThrow();
    await expect(campaignManagerHandler(null)(task("email.draft", PLAN), EMPTY)).rejects.toThrow(/does not handle/);
  });
});

describe("Campaign manager: the review", () => {
  const STATS: CampaignStats = {
    views: 120, checkouts: 14, orders: 5, paid: 3, refunded: 0, revenue_paise: 9499715, discount_paise: 499985,
    all_paid: 4, all_revenue_paise: 12999615, before_paid: 1, before_revenue_paise: 2499900,
    by_course: [{ title: "Machine Learning", paid: 2, revenue_paise: 6649810 }, { title: "Data Science", paid: 1, revenue_paise: 2849905 }],
    by_day: [{ day: "2027-01-22", views: 30, checkouts: 4, paid: 1 }, { day: "2027-01-26", views: 50, checkouts: 6, paid: 2 }],
  };
  const REVIEW = { campaign_id: ID, campaign: CAMPAIGN, status: "ended", stats: STATS, past: [] };

  it("reports the numbers as they are, compares them, and keeps a note for the next plan", async () => {
    const r = await campaignManagerHandler(null)(task("campaign.review", REVIEW), EMPTY);
    expect(r.output).toMatchObject({ views: 120, checkouts: 14, paid: 3, revenue_paise: 9499715, lifted: true });
    const h = r.handoffs![0]!;
    expect(h.type).toBe("owner.report");
    const input = h.input as { owner_brief: { title: string; summary: string; risk: string }; sections: { label: string; text: string }[] };
    expect(input.owner_brief).toMatchObject({ title: "Republic Day offer: 3 sales, ₹94,997", risk: "low" });
    expect(input.owner_brief.summary.length).toBeLessThanOrEqual(600);
    expect(input.sections.find((s) => s.label === "Numbers")!.text).toMatch(/Opened checkout with the code: 14 \(12% of those who saw it\)/);
    expect(input.sections.find((s) => s.label === "Against normal days")!.text).toMatch(/before it: 1, ₹24,999/);
    expect(input.sections.find((s) => s.label === "By course")!.text).toMatch(/Machine Learning: 2 sales/);
    expect(input.sections.find((s) => s.label.startsWith("What it says"))!.text).toMatch(/Sales rose: 4 in the window against 1[\s\S]*keep 5%/);
    expect(input.sections.length).toBeLessThanOrEqual(8);
    expect(r.memory).toEqual([{ scope: "dept:marketing", key: "campaign.republicday27", value: { text: expect.stringMatching(/3 sales with the code[\s\S]*keep 5%/) } }]);
    expect(JSON.stringify(r.memory).length).toBeLessThan(3000);
  });

  it("says plainly when a campaign sold nothing or lifted nothing", () => {
    const none = reviewLessons(CAMPAIGN, { ...STATS, views: 0, checkouts: 0, orders: 0, paid: 0, revenue_paise: 0, discount_paise: 0, all_paid: 0, before_paid: 0 }, "ended").join(" ");
    expect(none).toMatch(/No views were counted/);
    expect(none).toMatch(/No sale used the code/);
    expect(none).toMatch(/try this occasion once at 10%/);
    const flat = reviewLessons({ ...CAMPAIGN, percent: 10 }, { ...STATS, all_paid: 3, before_paid: 3 }, "stopped").join(" ");
    expect(flat).toMatch(/stopped this campaign/);
    expect(flat).toMatch(/Sales did not rise/);
    expect(flat).toMatch(/consider dropping this occasion/);
    const leaky = reviewLessons(CAMPAIGN, { ...STATS, views: 400, checkouts: 6, paid: 1 }, "ended").join(" ");
    expect(leaky).toMatch(/did not pay \(1 of 6\)/);
    expect(leaky).toMatch(/Few of the people who saw the offer/);
  });
});

describe("Campaign manager in the team", () => {
  const deps = (over: Partial<R4Deps>): R4Deps => ({
    llm: null, siteUrl: null, images: null, youtube: null, instagram: null, fetchImpl: fetch, now: () => new Date(), log: () => {}, ...over,
  });
  it("runs with or without a model route", () => {
    const spec = marketingAgents.find((a) => a.agent === "campaign-manager")!;
    expect(spec.job).toBe("campaign-plan");
    expect(typeof spec.make(deps({}))).toBe("function");
    expect(typeof spec.make(deps({ llm: hub() }))).toBe("function");
  });
  it("writes an email body that needs no model at all", () => {
    const body = emailBody(CAMPAIGN, BRAND, templateIntro(CAMPAIGN));
    expect(body.startsWith("Hi there,")).toBe(true);
    expect(body.endsWith("The Ship AI Academy team")).toBe(true);
    expect(body).toContain("https://shipaiacademy.com");
  });
});
