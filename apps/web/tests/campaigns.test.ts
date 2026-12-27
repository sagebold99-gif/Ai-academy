import { describe, expect, it } from "vitest";
import {
  campaignDays, campaignStatusBadge, istDay, lastDay, lastDayLabel, occasionCampaignLabel, offerAppliedLine,
  parseActiveCampaign, parseCampaignStats,
} from "@/lib/campaign-format";
import { visitorKey } from "@/lib/campaign-visitor";
import { campaignTermsSchema, occasionSchema } from "@/lib/validation/campaigns";
import { newsletterSignupSchema } from "@/lib/validation/newsletter";

const ID = "ca000000-0000-4000-8000-000000000001";
// A campaign for 22 to 26 January 2027 in India: it starts at 00:00 IST on the 22nd and ends at 00:00 IST on the 27th.
const STARTS = "2027-01-21T18:30:00+00:00";
const ENDS = "2027-01-26T18:30:00+00:00";
const DURING = Date.parse("2027-01-24T06:00:00Z");

describe("campaign days in India time", () => {
  it("reads the day in India on both sides of midnight", () => {
    expect(istDay("2027-01-26T18:29:59Z")).toBe("2027-01-26"); // 23:59:59 IST
    expect(istDay("2027-01-26T18:30:00Z")).toBe("2027-01-27"); // 00:00:00 IST
    expect(istDay(new Date("2027-01-01T00:00:00Z"))).toBe("2027-01-01"); // 05:30 IST
    expect(istDay(Date.parse("2026-12-31T19:00:00Z"))).toBe("2027-01-01");
    expect(istDay("not a time")).toBe("");
  });

  it("takes the last day as one second before the end", () => {
    expect(lastDay(ENDS)).toBe("2027-01-26");
    expect(lastDayLabel(ENDS)).toBe("26 Jan");
    // The same moment written with the India offset.
    expect(lastDayLabel("2027-01-27T00:00:00+05:30")).toBe("26 Jan");
    // An end one second later is already the next day.
    expect(lastDayLabel("2027-01-26T18:30:01Z")).toBe("27 Jan");
    expect(lastDayLabel("soon")).toBe("");
    expect(lastDay("soon")).toBe("");
  });

  it("counts the days and writes the checkout line", () => {
    expect(campaignDays(STARTS, ENDS)).toBe(5);
    expect(campaignDays("2027-01-25T18:30:00Z", ENDS)).toBe(1);
    expect(offerAppliedLine({ name: "Republic Day offer", percent: 10, ends_at: ENDS })).toBe("Republic Day offer applied: 10% off until 26 Jan.");
  });
});

describe("the active campaign's answer", () => {
  const row = { id: ID, name: "Republic Day offer", code: "REPUBLICDAY27", percent: 10, ends_at: ENDS,
    banner: "Republic Day offer: 10% off every course until 26 Jan. Use code REPUBLICDAY27 at checkout." };

  it("accepts one row, as a list or alone", () => {
    expect(parseActiveCampaign([row], DURING)).toEqual(row);
    expect(parseActiveCampaign(row, DURING)).toEqual(row);
  });

  it("reads no rows, an error body or nonsense as no campaign", () => {
    expect(parseActiveCampaign([], DURING)).toBeNull();
    expect(parseActiveCampaign(null, DURING)).toBeNull();
    expect(parseActiveCampaign("<html>", DURING)).toBeNull();
    expect(parseActiveCampaign({ code: "PGRST202", message: "Could not find the function" }, DURING)).toBeNull();
  });

  it("refuses anything the site should not show", () => {
    const bad = (change: Record<string, unknown>) => parseActiveCampaign([{ ...row, ...change }], DURING);
    expect(bad({ id: "1" })).toBeNull();
    expect(bad({ code: "save-10" })).toBeNull();
    expect(bad({ code: "ABCD" })).toBeNull();
    expect(bad({ percent: 11 })).toBeNull();
    expect(bad({ percent: 4 })).toBeNull();
    expect(bad({ percent: 7.5 })).toBeNull();
    expect(bad({ percent: "10" })).toBeNull();
    expect(bad({ banner: "Too short" })).toBeNull();
    expect(bad({ banner: "x".repeat(161) })).toBeNull();
    expect(bad({ banner: "Ten percent off <script>alert(1)</script> today" })).toBeNull();
    expect(bad({ name: "A <b>bold</b> offer" })).toBeNull();
    expect(bad({ ends_at: "tomorrow" })).toBeNull();
    expect(bad({ ends_at: null })).toBeNull();
  });

  it("refuses a campaign whose end has passed", () => {
    expect(parseActiveCampaign([row], Date.parse(ENDS) - 1)).toEqual(row);
    expect(parseActiveCampaign([row], Date.parse(ENDS))).toBeNull();
    expect(parseActiveCampaign([row], Date.parse(ENDS) + 60_000)).toBeNull();
  });
});

describe("visitor key", () => {
  const base = { salt: "salt-one", ip: "203.0.113.7", userAgent: "Mozilla/5.0 (test)", day: "2027-01-24" };

  it("is 32 hex characters, the same for the same visitor and day", () => {
    const key = visitorKey(base);
    expect(key).toMatch(/^[0-9a-f]{32}$/);
    expect(visitorKey({ ...base })).toBe(key);
    expect(visitorKey({ ...base, ip: " 203.0.113.7 " })).toBe(key);
  });

  it("changes with the day, the salt, the address and the browser", () => {
    const key = visitorKey(base);
    expect(visitorKey({ ...base, day: "2027-01-25" })).not.toBe(key);
    expect(visitorKey({ ...base, salt: "salt-two" })).not.toBe(key);
    expect(visitorKey({ ...base, ip: "203.0.113.8" })).not.toBe(key);
    expect(visitorKey({ ...base, userAgent: "curl/8" })).not.toBe(key);
  });
});

describe("campaign status on the admin page", () => {
  const c = (status: "proposed" | "approved" | "ended" | "stopped" | "rejected", is_live = false) =>
    ({ status, is_live, starts_at: STARTS, ends_at: ENDS });
  const before = Date.parse("2027-01-20T06:00:00Z");
  const after = Date.parse(ENDS) + 1000;

  it("names each state in plain words", () => {
    expect(campaignStatusBadge(c("proposed"), before).label).toBe("Waiting for approval");
    expect(campaignStatusBadge(c("approved"), before)).toMatchObject({ kind: "upcoming", label: "Approved, starts 22 Jan" });
    expect(campaignStatusBadge(c("approved", true), DURING)).toMatchObject({ kind: "live", label: "On now" });
    expect(campaignStatusBadge(c("ended"), after).label).toBe("Ended");
    expect(campaignStatusBadge(c("stopped"), DURING).label).toBe("Stopped early");
    expect(campaignStatusBadge(c("rejected"), DURING).label).toBe("Rejected");
  });

  it("covers an approved campaign that is not on the site", () => {
    // Inside its days but its coupon was paused.
    expect(campaignStatusBadge(c("approved"), DURING)).toMatchObject({ kind: "held", label: "Approved, not showing" });
    // Past its last day, before the hourly check has closed it.
    expect(campaignStatusBadge(c("approved"), after)).toMatchObject({ kind: "ended", label: "Ended" });
  });

  it("says where an occasion's campaign stands", () => {
    const o = (campaign_status: string | null, is_active = true) => ({ campaign_status, is_active, ends_on: "2027-01-26" });
    expect(occasionCampaignLabel(o("proposed"), "2027-01-20")).toBe("Waiting for approval");
    expect(occasionCampaignLabel(o("stopped"), "2027-01-20")).toBe("Stopped early");
    expect(occasionCampaignLabel(o(null), "2027-01-20")).toBe("Not proposed yet");
    expect(occasionCampaignLabel(o(null, false), "2027-01-20")).toBe("Switched off");
    expect(occasionCampaignLabel(o(null), "2027-01-26")).toBe("Not proposed yet");
    expect(occasionCampaignLabel(o(null), "2027-01-27")).toBe("Passed without a campaign");
  });
});

describe("campaign numbers", () => {
  it("reads missing and odd values as zero", () => {
    const stats = parseCampaignStats({
      views: 120, checkouts: 14, orders: 5, paid: 3, revenue_paise: 5400000, discount_paise: "600000", before_paid: -2,
      by_course: [{ title: "Data Science", paid: 2, revenue_paise: 3600000 }, null, "x"],
      by_day: [{ day: "2027-01-22", views: 40, checkouts: 5, paid: 1 }, { day: "22 Jan", views: 1 }],
    });
    expect(stats).toMatchObject({ views: 120, checkouts: 14, orders: 5, paid: 3, refunded: 0, revenue_paise: 5400000, discount_paise: 0, before_paid: 0, all_paid: 0 });
    expect(stats?.by_course).toEqual([{ title: "Data Science", paid: 2, revenue_paise: 3600000 }]);
    expect(stats?.by_day).toEqual([{ day: "2027-01-22", views: 40, checkouts: 5, paid: 1 }]);
    expect(parseCampaignStats(null)).toBeNull();
    expect(parseCampaignStats([])).toBeNull();
  });
});

describe("campaign forms", () => {
  const terms = (v: Record<string, string>) => campaignTermsSchema.safeParse({ id: ID, percent: "10", starts_on: "2027-01-22", ends_on: "2027-01-26", ...v });

  it("accepts 5 to 10 percent for 1 to 7 days", () => {
    expect(terms({}).data).toEqual({ id: ID, percent: 10, starts_on: "2027-01-22", ends_on: "2027-01-26" });
    expect(terms({ percent: "5" }).success).toBe(true);
    expect(terms({ ends_on: "2027-01-22" }).success).toBe(true);
    expect(terms({ ends_on: "2027-01-28" }).success).toBe(true);
    // Across a month end.
    expect(terms({ starts_on: "2027-01-29", ends_on: "2027-02-04" }).success).toBe(true);
  });

  it("refuses other discounts", () => {
    for (const percent of ["4", "11", "7.5", "", "ten", "-5"]) expect(terms({ percent }).success).toBe(false);
  });

  it("refuses a last day before the first, a window over 7 days and dates that don't exist", () => {
    const early = terms({ ends_on: "2027-01-21" });
    expect(early.success).toBe(false);
    expect(early.error?.issues[0]).toMatchObject({ path: ["ends_on"], message: "The last day can't be before the first day" });
    const long = terms({ ends_on: "2027-01-29" });
    expect(long.error?.issues[0]).toMatchObject({ path: ["ends_on"], message: "A campaign runs 1 to 7 days" });
    expect(terms({ starts_on: "2027-02-30" }).success).toBe(false);
    expect(terms({ starts_on: "22/01/2027" }).success).toBe(false);
    expect(terms({ id: "nope" }).success).toBe(false);
  });

  const occasion = (v: Record<string, string>) =>
    occasionSchema.safeParse({ name: "Republic Day", starts_on: "2027-01-22", ends_on: "2027-01-26", percent: "5", ...v });

  it("adds an occasion with a blank id and changes one with an id", () => {
    expect(occasion({ is_active: "on" }).data).toEqual({
      id: null, name: "Republic Day", starts_on: "2027-01-22", ends_on: "2027-01-26", percent: 5, note: null, is_active: true,
    });
    expect(occasion({ id: "", note: "  Five days around 26 January  " }).data).toMatchObject({ id: null, note: "Five days around 26 January", is_active: false });
    expect(occasion({ id: ID }).data?.id).toBe(ID);
  });

  it("checks the name, the note and the window", () => {
    expect(occasion({ name: "  Teachers'   Day " }).data?.name).toBe("Teachers' Day");
    expect(occasion({ name: "Hi" }).success).toBe(false);
    expect(occasion({ name: "x".repeat(61) }).success).toBe(false);
    expect(occasion({ name: "Big <sale>" }).success).toBe(false);
    expect(occasion({ note: "n".repeat(300) }).success).toBe(true);
    expect(occasion({ note: "n".repeat(301) }).success).toBe(false);
    expect(occasion({ percent: "12" }).success).toBe(false);
    expect(occasion({ ends_on: "2027-01-30" }).success).toBe(false);
  });
});

describe("newsletter sign-up with the offers box", () => {
  it("counts offers only when the box is ticked", () => {
    expect(newsletterSignupSchema.parse({ email: "Reader@Example.com" })).toEqual({ email: "reader@example.com", offers: false });
    expect(newsletterSignupSchema.parse({ email: "reader@example.com", offers: "on" })).toEqual({ email: "reader@example.com", offers: true });
    expect(newsletterSignupSchema.parse({ email: "reader@example.com", offers: "no" }).offers).toBe(false);
  });
});
