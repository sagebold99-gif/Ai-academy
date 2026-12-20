import { z } from "zod";

const checkbox = z.preprocess((v) => v === "on" || v === "true", z.boolean());

/** Agent keys as ops.agents allows them. */
export const setAgentSchema = z.object({
  key: z.string().regex(/^[a-z][a-z0-9-]{1,39}$/),
  enabled: z.enum(["true", "false"]).transform((v) => v === "true"),
});

export const saveOpsSettingsSchema = z.object({
  digestEnabled: checkbox,
  replaceReviewMail: checkbox,
});

/** A Monday, as YYYY-MM-DD. */
const monday = z.iso.date().refine((d) => new Date(`${d}T00:00:00Z`).getUTCDay() === 1, "A plan starts on a Monday");

export const planWeekQuerySchema = z.object({ week: monday.optional().catch(undefined) });
export const makePlanSchema = z.object({ weekStart: monday });
export const decidePlanSchema = z.object({ planId: z.uuid(), action: z.enum(["approve", "reopen"]) });
export const updatePlanItemSchema = z.object({
  itemId: z.coerce.number().int().positive(),
  dropped: checkbox,
  brief: z.string().trim().max(300, "Keep the brief to 300 characters").default(""),
});

/** Monday of the IST week that holds `now`, and the Monday after, as YYYY-MM-DD. */
export function istMondays(now = new Date()): { thisMonday: string; nextMonday: string } {
  const ist = new Date(now.getTime() + 330 * 60_000);
  const dow = (ist.getUTCDay() + 6) % 7; // Monday = 0
  const m = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() - dow));
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  return { thisMonday: iso(m), nextMonday: iso(new Date(m.getTime() + 7 * 86_400_000)) };
}
