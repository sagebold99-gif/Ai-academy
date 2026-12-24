import { describe, expect, it } from "vitest";
import { cohortOnlyFeatures, cohortStartLabel, courseOffer, tierFeatures } from "@/lib/lms/tiers";
import { checkoutSchema } from "@/lib/validation/billing";
import { cohortTierSchema, liveSessionSchema } from "@/lib/validation/builder";

const C = "a0000000-0000-4000-8000-000000000001";

describe("cohort tier form", () => {
  it("an empty price removes the tier", () => {
    const r = cohortTierSchema.parse({ courseId: C, cohort_price_rupees: "", cohort_starts_on: "", cohort_seats: "", cohort_details: "" });
    expect(r).toEqual({ courseId: C, cohort_price_rupees: null, cohort_starts_on: null, cohort_seats: null, cohort_details: null });
  });
  it("takes a price, date, seats and details", () => {
    const r = cohortTierSchema.parse({ courseId: C, cohort_price_rupees: "75000", cohort_starts_on: "2027-02-01", cohort_seats: "20", cohort_details: "Saturdays 10 am IST" });
    expect(r.cohort_price_rupees).toBe(75000);
    expect(r.cohort_seats).toBe(20);
  });
  it("refuses zero, fractions of a seat and odd dates", () => {
    const base = { courseId: C, cohort_starts_on: "", cohort_seats: "", cohort_details: "" };
    expect(cohortTierSchema.safeParse({ ...base, cohort_price_rupees: "0" }).success).toBe(false);
    expect(cohortTierSchema.safeParse({ ...base, cohort_price_rupees: "100", cohort_seats: "2.5" }).success).toBe(false);
    expect(cohortTierSchema.safeParse({ ...base, cohort_price_rupees: "100", cohort_starts_on: "next week" }).success).toBe(false);
  });
});

describe("checkout tier", () => {
  it("defaults to self-paced and accepts the cohort", () => {
    expect(checkoutSchema.parse({ courseId: C, courseSlug: "rag", coupon: "" }).tier).toBe("self_paced");
    expect(checkoutSchema.parse({ courseId: C, courseSlug: "rag", coupon: "", tier: "cohort" }).tier).toBe("cohort");
    expect(checkoutSchema.safeParse({ courseId: C, courseSlug: "rag", coupon: "", tier: "gold" }).success).toBe(false);
  });
  it("live classes are for everyone unless marked for the cohort", () => {
    const base = { courseId: C, title: "Week 1", description: "", starts_at: "2027-02-01T10:00", tz: "-330", duration_minutes: "60",
      provider: "google_meet", join_url: "https://meet.google.com/abc" };
    expect(liveSessionSchema.parse(base).audience).toBe("all");
    expect(liveSessionSchema.parse({ ...base, audience: "cohort" }).audience).toBe("cohort");
  });
});

describe("course page tiers", () => {
  const base = { price_paise: 15_000_000, cohort_price_paise: null, cohort_starts_on: null, cohort_seats: null, cohort_details: null };

  it("a course without a cohort price is self-paced only", () => {
    const o = courseOffer(base, "2027-01-01");
    expect(o.cohort).toBeNull();
    expect(o.selfPaced).toEqual({ pricePaise: 15_000_000, free: false });
    expect(courseOffer({ ...base, price_paise: 0 }, "2027-01-01").selfPaced.free).toBe(true);
  });

  it("a cohort shows its price, start date, seats and details", () => {
    const o = courseOffer({ ...base, cohort_price_paise: 20_000_000, cohort_starts_on: "2027-02-01", cohort_seats: 20, cohort_details: "  Saturdays 10 am IST " }, "2027-01-01");
    expect(o.cohort).toEqual({ pricePaise: 20_000_000, startLabel: "Starts 1 Feb 2027", seatsLabel: "20 seats", details: "Saturdays 10 am IST" });
  });

  it("says Started once the date has passed, and leaves out what was not saved", () => {
    expect(cohortStartLabel("2027-02-01", "2027-03-01")).toBe("Started 1 Feb 2027");
    expect(cohortStartLabel("2027-02-01", "2027-02-01")).toBe("Starts 1 Feb 2027");
    expect(cohortStartLabel(null, "2027-02-01")).toBeNull();
    const o = courseOffer({ ...base, cohort_price_paise: 1, cohort_seats: 1, cohort_details: "   " }, "2027-01-01");
    expect(o.cohort).toEqual({ pricePaise: 1, startLabel: null, seatsLabel: "1 seat", details: null });
  });

  it("both tiers share the course; only the cohort has cohort-only classes and 1:1 sessions", () => {
    const o = courseOffer({ ...base, cohort_price_paise: 20_000_000 }, "2027-01-01");
    const rows = tierFeatures(o);
    const shared = rows.filter((r) => r.selfPaced === true && r.cohort === true).map((r) => r.label);
    expect(shared).toEqual(expect.arrayContaining(["Every lesson, lab and notebook", "Verifiable certificate"]));
    expect(cohortOnlyFeatures(o)).toEqual([
      "Cohort-only live classes with the instructor",
      "1:1 sessions with the instructor",
      "A batch of classmates on the same schedule",
    ]);
    // Nothing is in self-paced that the cohort lacks.
    expect(rows.some((r) => r.selfPaced === true && r.cohort === false)).toBe(false);
    expect(rows[0]).toMatchObject({ selfPaced: "Any time, at your own pace", cohort: "On the cohort's start date" });
  });
});
