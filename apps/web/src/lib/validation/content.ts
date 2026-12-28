import { z } from "zod";

export const STORY_STATUSES = ["picked", "candidate", "dropped"] as const;

export const storyListSchema = z.object({
  status: z.enum(STORY_STATUSES).catch("picked").default("picked"),
});

export const setStoryStatusSchema = z.object({
  storyId: z.uuid(),
  status: z.enum(STORY_STATUSES),
});

export const takeOffSiteSchema = z.object({ storyId: z.uuid() });

const webLink = z.url({ protocol: /^https?$/ }).max(2000);

export const addStorySchema = z.object({
  title: z.string().trim().min(3, "At least 3 characters").max(300),
  // One link per line, 1 to 5 links.
  urls: z
    .string()
    .transform((v) => v.split(/\s+/).map((s) => s.trim()).filter(Boolean))
    .pipe(z.array(webLink, { error: "Each line must be a web link" }).min(1, "Add at least one link").max(5, "Up to 5 links")),
});

export const saveSourceSchema = z.object({
  id: z.preprocess((v) => (v === "" ? undefined : v), z.coerce.number().int().positive().optional()),
  name: z.string().trim().min(2).max(80),
  url: z.url({ protocol: /^https$/, error: "Must be an https:// link" }).max(500),
  kind: z.enum(["rss", "hn"]),
  weight: z.coerce.number().int().min(1).max(10),
  enabled: z.enum(["true", "false"]).transform((v) => v === "true"),
});
