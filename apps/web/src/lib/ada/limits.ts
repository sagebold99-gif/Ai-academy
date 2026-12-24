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
