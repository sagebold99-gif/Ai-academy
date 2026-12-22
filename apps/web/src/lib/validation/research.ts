import { z } from "zod";

const checkbox = z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean());
const list = (sep: RegExp) => z.string().transform((v) => v.split(sep).map((s) => s.trim()).filter(Boolean));

export const saveResearchSettingsSchema = z.object({
  enabled: checkbox,
  perDay: z.coerce.number().int().min(1, "1 to 3").max(3, "1 to 3"),
  maxAgeDays: z.coerce.number().int().min(2, "2 to 30 days").max(30, "2 to 30 days"),
});

export const saveResearchTopicSchema = z.object({
  id: z.string().trim().toLowerCase().regex(/^[a-z][a-z0-9-]{1,30}$/, "Lowercase letters, digits and dashes, like rag"),
  label: z.string().trim().min(2).max(40),
  // arXiv category codes like cs.CL, separated by commas or spaces.
  categories: list(/[\s,]+/).pipe(
    z.array(z.string().regex(/^[a-z-]+(\.[A-Za-z-]+)?$/, "arXiv categories like cs.CL")).min(1, "At least one").max(8, "Up to 8"),
  ),
  // Keywords, one per comma, so a phrase like "tool use" stays whole.
  keywords: list(/,/).pipe(
    z.array(z.string().max(40, "Up to 40 characters each").regex(/^[^"\\]+$/, "No quotes")).min(1, "At least one").max(12, "Up to 12"),
  ),
  enabled: checkbox,
});
