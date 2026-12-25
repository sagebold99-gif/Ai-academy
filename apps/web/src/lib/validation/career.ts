import { z } from "zod";

/** Input of the soft-skills check (docs/career-skills.md). The database checks all of it again. */

export const SKILL_POINTS_PER_SKILL = 8;

export const startCheckSchema = z.object({
  consent: z.literal("yes", { error: "Tick this box to agree" }),
  adult: z.literal("yes", { error: "Tick this box if you are 18 or over" }),
});

const optionId = z.string().regex(/^[a-z]$/);
const answers = z
  .array(z.object({ id: z.uuid(), best: optionId, worst: optionId }).refine((a) => a.best !== a.worst))
  .min(1)
  .max(100);

export const submitCheckSchema = z.object({
  checkId: z.uuid(),
  answers: z.string().max(20_000).transform((v, ctx) => {
    let raw: unknown;
    try { raw = JSON.parse(v); } catch { /* reported below */ }
    const parsed = answers.safeParse(raw);
    if (parsed.success) return parsed.data;
    ctx.addIssue({ code: "custom", message: "Pick a best and a different worst reply for every question" });
    return z.NEVER;
  }),
});

export const deleteChecksSchema = z.object({ confirm: z.literal("delete") });

/** What a learner reads for a skill. Never a percentage, a rank or "weak" (docs/career-skills.md). */
export function skillBand(points: number, max = SKILL_POINTS_PER_SKILL): { label: string; text: string } {
  const p = (points / max) * SKILL_POINTS_PER_SKILL;
  if (p < 4) return { label: "Start here", text: "These situations are worth practising first." };
  if (p < 7) return { label: "Building", text: "You handle some of these well. Here's what to sharpen." };
  return { label: "Solid", text: "Solid on these situations. The practice will still stretch you." };
}
