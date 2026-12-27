import type { AppRole } from "@academy/shared/rbac";
import type { AdaAudience } from "./types";

// Ada's limits (docs/ada.md, "Limits"). Rishi, 2026-12-25: "dont delay llm calls, utilise as required". So Ada
// answers every message at once through the hub, with no queue. These limits only stop abuse: a learner who uses
// Ada all day stays well inside them, and the hub's own daily limit is the real ceiling.

/** Messages a day Ada answers with the model, per person. Counted in the database (check_rate_limit). */
export const ADA_DAILY: Record<Exclude<AdaAudience, "visitor">, number> = {
  learner: 60,
  instructor: 120,
  admin: 300,
};

/** At most this many messages a minute per person, so a stuck key or script can't drain the hub. */
export const ADA_BURST = { max: 8, windowSeconds: 60 } as const;

export const ADA_DAY_BUCKET = "ada.day";

/**
 * Tutor questions per person per hour, shared by Ada and the lesson tutor (bucket tutor.hour). Default 30;
 * LIMIT_TUTOR_PER_HOUR in Vercel changes it. Read at call time so tests and deploys pick up the value.
 */
export const TUTOR_HOUR_BUCKET = "tutor.hour";
export function tutorHourLimit(): { bucket: string; max: number; windowSeconds: number } {
  const n = Number((process.env.LIMIT_TUTOR_PER_HOUR ?? "").trim());
  return { bucket: TUTOR_HOUR_BUCKET, max: Number.isInteger(n) && n >= 1 && n <= 10_000 ? n : 30, windowSeconds: 3600 };
}
export const ADA_BURST_BUCKET = "ada.burst";

/** The highest audience a person's roles give them. Suspended people have no roles and count as learners. */
export function audienceFor(roles: readonly AppRole[] | null): AdaAudience {
  if (!roles) return "visitor";
  if (roles.includes("admin")) return "admin";
  if (roles.includes("instructor")) return "instructor";
  return "learner";
}

export function dailyLimit(audience: AdaAudience): number {
  return audience === "visitor" ? 0 : ADA_DAILY[audience];
}

/** The longest answer, in model tokens: room for a full explanation of a lesson; everything else is short. */
export const MAX_TOKENS = { support: 700, lesson: 1400 } as const;
