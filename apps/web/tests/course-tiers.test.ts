import { describe, expect, it } from "vitest";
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
