import { z } from "zod";
import { parseHashtagInput } from "@academy/shared/brand";
import { REEL_LIMITS, YOUTUBE_LIMITS } from "@academy/shared/video";

export const VIDEO_VIEWS = ["review", "making", "scheduled", "published", "closed"] as const;
export type VideoView = (typeof VIDEO_VIEWS)[number];

export const videoViewSchema = z.object({
  view: z.enum(VIDEO_VIEWS).catch("review").default("review"),
});

/** Kokoro-82M English voices with the best quality grades (hexgrad/Kokoro-82M VOICES.md). */
export const VOICES = [
  { id: "af_heart", label: "Heart (female, US)" },
  { id: "af_bella", label: "Bella (female, US)" },
  { id: "af_nicole", label: "Nicole (female, US)" },
  { id: "am_michael", label: "Michael (male, US)" },
  { id: "am_fenrir", label: "Fenrir (male, US)" },
  { id: "am_puck", label: "Puck (male, US)" },
  { id: "bf_emma", label: "Emma (female, UK)" },
  { id: "bm_george", label: "George (male, UK)" },
] as const;

const hashtagList = z
  .string()
  .default("")
  .transform(parseHashtagInput)
  .pipe(
    z
      .array(z.string().regex(/^[A-Za-z0-9_]{1,60}$/, "Hashtags may only use letters, numbers and _"))
      .max(REEL_LIMITS.hashtags, `Up to ${REEL_LIMITS.hashtags} hashtags`),
  );
const checkbox = z.preprocess((v) => v === "on" || v === "true", z.boolean());

export const makeVideoSchema = z.object({ storyId: z.uuid() });

export const updateVideoSchema = z.object({
  videoId: z.uuid(),
  caption: z.string().trim().min(10, "At least 10 characters").max(REEL_LIMITS.caption),
  hashtags: hashtagList,
});

export const decideVideoSchema = z.object({
  videoId: z.uuid(),
  action: z.enum(["approve", "unapprove", "reject", "remake"]),
  note: z.string().trim().max(300).default(""),
  /** A local IST date-time from <input type="datetime-local">, or empty for the next free slot. */
  when: z
    .string()
    .trim()
    .default("")
    .refine((v) => v === "" || /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v), "Pick a date and time"),
});

export const saveVideoSettingsSchema = z.object({
  autoRender: checkbox,
  perDay: z.coerce.number().int().min(1).max(6),
  slots: z
    .string()
    .transform((v) => v.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean))
    .pipe(z.array(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Times like 09:00 or 19:30")).min(1, "At least one time").max(6, "Up to 6 times")),
  voice: z.enum(VOICES.map((v) => v.id) as [string, ...string[]]),
  speed: z.coerce.number().min(0.8).max(1.3),
  cta: z.string().trim().min(5, "At least 5 characters").max(120),
  hashtags: hashtagList,
  instagramEnabled: checkbox,
});

// ---------------------------------------------------------------------------
// Stage C3: YouTube Shorts
// ---------------------------------------------------------------------------
/** YouTube's own category ids (videoCategories.list for India): the few that fit AI news. */
export const YOUTUBE_CATEGORIES = [
  { id: "28", label: "Science & Technology" },
  { id: "27", label: "Education" },
  { id: "25", label: "News & Politics" },
  { id: "22", label: "People & Blogs" },
] as const;
export const YOUTUBE_PRIVACY = [
  { id: "public", label: "Public" },
  { id: "unlisted", label: "Unlisted (only people with the link)" },
  { id: "private", label: "Private (only you)" },
] as const;

const noAngles = (v: string) => !/[<>]/.test(v);

export const updateYoutubeSchema = z.object({
  videoId: z.uuid(),
  title: z.string().trim().min(1, "Add a title").max(YOUTUBE_LIMITS.title, `Up to ${YOUTUBE_LIMITS.title} characters`)
    .refine(noAngles, "YouTube doesn't allow < or >"),
  description: z.string().trim().max(YOUTUBE_LIMITS.description, `Up to ${YOUTUBE_LIMITS.description} characters`)
    .refine(noAngles, "YouTube doesn't allow < or >"),
});

export const retryYoutubeSchema = z.object({ videoId: z.uuid() });

export const saveYoutubeSettingsSchema = z.object({
  enabled: checkbox,
  privacy: z.enum(["public", "unlisted", "private"]),
  category: z.enum(YOUTUBE_CATEGORIES.map((c) => c.id) as [string, ...string[]]),
  synthetic: checkbox,
  link: z.string().trim().max(300).default("")
    .refine((v) => v === "" || /^https:\/\/[^\s<>]+$/.test(v), "Use a full link starting with https://"),
});

// Stage C4: the public AI news page.
export const saveNewsSettingsSchema = z.object({ enabled: checkbox });
export const REELS_TRIAL = [
  { id: "", label: "Off: normal Reels, shown to followers" },
  { id: "SS_PERFORMANCE", label: "Trial first; Instagram shares it to followers if it does well" },
  { id: "MANUAL", label: "Trial first; you share it to followers in the Instagram app" },
] as const;
export const saveReelsTrialSchema = z.object({ mode: z.enum(["", "SS_PERFORMANCE", "MANUAL"]) });

/** "2026-12-21T19:00" typed in IST -> an ISO time with the +05:30 offset. */
export const istToIso = (local: string) => new Date(`${local}:00+05:30`).toISOString();
