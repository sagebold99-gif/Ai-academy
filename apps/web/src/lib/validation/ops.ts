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
