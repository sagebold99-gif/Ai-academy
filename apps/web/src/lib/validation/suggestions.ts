import { z } from "zod";

// Course suggestions for the learner (migration 20270105000000, docs/automation/warm-learners.md).
const checkbox = z.preprocess((v) => v === "on" || v === "true", z.boolean());
const slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(120);

/** "Email me course suggestions": the learner's own tick. */
export const courseEmailsSchema = z.object({ on: checkbox });
/** "Not now" on the dashboard card. */
export const hideSuggestionSchema = z.object({ slug });
/** A course slug, for noting that a signed-in learner opened its page. */
export const courseSlug = slug;
