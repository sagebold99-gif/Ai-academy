import type { Course } from "@/lib/database.types";

/**
 * How a course is sold, for the course page's "Two ways to learn" comparison and the catalog card.
 * Pure (no I/O) so it can be unit-tested; the rules follow migration 20261226300000_course_tiers.sql:
 * self-paced keeps lessons, quizzes, the tutor, the discussion, the certificate and live classes open to
 * everyone; the live cohort adds cohort-only live classes and 1:1 sessions, with a start date and seat cap.
 */
export type TierCourse = Pick<Course, "price_paise" | "cohort_price_paise" | "cohort_starts_on" | "cohort_seats" | "cohort_details">;

export type CohortOffer = {
  pricePaise: number;
  /** "Starts 1 Feb 2027" / "Started 1 Feb 2027", or null when no date is saved. */
  startLabel: string | null;
  /** "20 seats", or null when there is no cap. */
  seatsLabel: string | null;
  details: string | null;
};

export type CourseOffer = {
  selfPaced: { pricePaise: number; free: boolean };
  cohort: CohortOffer | null;
};

/** A feature row. `true`/`false` render as included / not included; a string is shown as the cell's text. */
export type TierFeature = { label: string; selfPaced: boolean | string; cohort: boolean | string };

const dateFmt = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "UTC" });

/** `today` is a YYYY-MM-DD string (UTC), passed in so the label is testable and stable across renders. */
export function cohortStartLabel(startsOn: string | null, today: string): string | null {
  if (!startsOn || !/^\d{4}-\d{2}-\d{2}$/.test(startsOn)) return null;
  const pretty = dateFmt.format(new Date(`${startsOn}T00:00:00Z`));
  return startsOn < today ? `Started ${pretty}` : `Starts ${pretty}`;
}

export function courseOffer(course: TierCourse, today: string = new Date().toISOString().slice(0, 10)): CourseOffer {
  const cohort = course.cohort_price_paise != null && course.cohort_price_paise > 0
    ? {
        pricePaise: course.cohort_price_paise,
        startLabel: cohortStartLabel(course.cohort_starts_on, today),
        seatsLabel: course.cohort_seats ? `${course.cohort_seats} ${course.cohort_seats === 1 ? "seat" : "seats"}` : null,
        details: course.cohort_details?.trim() || null,
      }
    : null;
  return { selfPaced: { pricePaise: course.price_paise, free: course.price_paise === 0 }, cohort };
}

/** The rows of the comparison, in the order shown. Shared rows first, then what only the cohort adds. */
export function tierFeatures(offer: CourseOffer): TierFeature[] {
  return [
    { label: "When you start", selfPaced: "Any time, at your own pace", cohort: offer.cohort?.startLabel ?? "On the cohort's start date" },
    { label: "Every lesson, lab and notebook", selfPaced: true, cohort: true },
    { label: "Auto-graded quizzes and the final exam", selfPaced: true, cohort: true },
    { label: "AI tutor and the course discussion", selfPaced: true, cohort: true },
    { label: "Verifiable certificate", selfPaced: true, cohort: true },
    { label: "Live classes open to all learners", selfPaced: true, cohort: true },
    { label: "Cohort-only live classes with the instructor", selfPaced: false, cohort: true },
    { label: "1:1 sessions with the instructor", selfPaced: false, cohort: true },
    { label: "A batch of classmates on the same schedule", selfPaced: false, cohort: true },
  ];
}

/** The cohort-only rows, for the "what a live cohort adds" note when no cohort is open. */
export function cohortOnlyFeatures(offer: CourseOffer): string[] {
  return tierFeatures(offer).filter((f) => f.selfPaced === false && f.cohort === true).map((f) => f.label);
}
