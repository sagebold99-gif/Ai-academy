import { z } from "zod";

// Admin > Campaigns (docs/automation/campaigns.md). The database enforces the same limits again, whoever writes:
// a discount of 5 to 10 percent, for 1 to 7 days. Days are dates in India (IST), first and last both included.

const checkbox = z.preprocess((v) => v === "on" || v === "true", z.boolean());

export const campaignPercent = z.coerce
  .number({ message: "Enter the discount as a number" })
  .int("The discount must be a whole number")
  .min(5, "A campaign discount is 5 to 10 percent")
  .max(10, "A campaign discount is 5 to 10 percent");

const day = (label: string) => z.iso.date(`Pick the ${label}`);
const DAY_MS = 86_400_000;
const daysBetween = (first: string, last: string) => Math.round((Date.parse(`${last}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) / DAY_MS);

type Window = { starts_on: string; ends_on: string };
/** The last day is not before the first, and at most 6 days after it (7 days in all). */
function checkWindow(v: Window, ctx: z.RefinementCtx) {
  const gap = daysBetween(v.starts_on, v.ends_on);
  if (!Number.isFinite(gap)) return;
  if (gap < 0) ctx.addIssue({ code: "custom", path: ["ends_on"], message: "The last day can't be before the first day" });
  else if (gap > 6) ctx.addIssue({ code: "custom", path: ["ends_on"], message: "A campaign runs 1 to 7 days" });
}

/** The discount and the days of a campaign that still waits for approval. */
export const campaignTermsSchema = z
  .object({ id: z.uuid(), percent: campaignPercent, starts_on: day("first day"), ends_on: day("last day") })
  .superRefine(checkWindow);

export const campaignIdSchema = z.object({ id: z.uuid() });

/** One occasion on the calendar. A blank id adds it; an id changes that one. */
export const occasionSchema = z
  .object({
    id: z.union([z.literal(""), z.uuid()]).optional().default("").transform((v) => (v === "" ? null : v)),
    name: z
      .string()
      .transform((s) => s.replace(/\s+/g, " ").trim())
      .pipe(z.string().min(3, "Name the occasion in 3 to 60 characters").max(60, "Name the occasion in 3 to 60 characters").regex(/^[^<>]*$/, "The name can't have < or >")),
    starts_on: day("first day"),
    ends_on: day("last day"),
    percent: campaignPercent,
    note: z.string().trim().max(300, "Keep the note to 300 characters").optional().default("").transform((v) => (v === "" ? null : v)),
    is_active: checkbox,
  })
  .superRefine(checkWindow);

export const occasionIdSchema = z.object({ id: z.uuid() });
