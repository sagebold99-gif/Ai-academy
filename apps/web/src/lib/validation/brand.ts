import { z } from "zod";
import { BRAND_FACT_KINDS, BRAND_PLATFORMS, LIMITS, parseHashtagInput } from "@academy/shared/brand";

export const BRAND_VIEWS = ["review", "scheduled", "published", "closed"] as const;
export type BrandView = (typeof BRAND_VIEWS)[number];

export const brandViewSchema = z.object({
  view: z.enum(BRAND_VIEWS).catch("review").default("review"),
});

const emptyToUndefined = (v: unknown) => (v === "" || v === null ? undefined : v);
const bool = z.enum(["true", "false"]).transform((v) => v === "true");
const checkbox = z.preprocess((v) => v === "on" || v === "true", z.boolean());
const hashtagList = (max: number) =>
  z
    .string()
    .default("")
    .transform(parseHashtagInput)
    .pipe(
      z
        .array(z.string().regex(/^[A-Za-z0-9_]{1,60}$/, "Hashtags may only use letters, numbers and _"))
        .max(max, `Up to ${max} hashtags`),
    );
/** One item per line (or comma-separated for short words). */
const lines = (maxItems: number, maxLen: number, split = /\n/) =>
  z
    .string()
    .default("")
    .transform((v) => v.split(split).map((s) => s.trim()).filter(Boolean))
    .pipe(z.array(z.string().max(maxLen, `Each item up to ${maxLen} characters`)).max(maxItems, `Up to ${maxItems} items`));
const httpsLink = z.url({ protocol: /^https$/, error: "Must be an https:// link" }).max(500);

export const updatePostSchema = z.object({
  postId: z.uuid(),
  body: z.string().trim().min(10, "At least 10 characters").max(LIMITS.body),
  hashtags: hashtagList(10),
  headline: z.string().trim().max(LIMITS.headline).default(""),
  subline: z.string().trim().max(LIMITS.subline).default(""),
});

export const decidePostSchema = z.object({
  postId: z.uuid(),
  action: z.enum(["approve", "unapprove", "reject", "redraft"]),
  note: z.string().trim().max(300).default(""),
});

export const saveProfileSchema = z.object({
  academyName: z.string().trim().min(2).max(80),
  tagline: z.string().trim().max(160).default(""),
  audience: z.string().trim().min(10, "At least 10 characters").max(500),
  voice: z.string().trim().min(10, "At least 10 characters").max(500),
  keyMessages: lines(10, 200),
  websiteUrl: z.preprocess(emptyToUndefined, httpsLink.optional()),
  linkedinHashtags: hashtagList(LIMITS.linkedin.hashtags),
  instagramHashtags: hashtagList(LIMITS.instagram.hashtags),
  bannedWords: lines(50, 60, /[\n,]/),
  brandColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/, "Use a colour like #4F46E5"),
  autoApprove: checkbox,
});

export const saveChannelSchema = z
  .object({
    platform: z.enum(BRAND_PLATFORMS),
    enabled: checkbox,
    // One checkbox per weekday (FormData keeps only one value per name).
    day1: checkbox, day2: checkbox, day3: checkbox, day4: checkbox, day5: checkbox, day6: checkbox, day7: checkbox,
    postTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time like 10:00"),
    withImage: checkbox,
    accountLabel: z.string().trim().max(100).default(""),
    tokenExpiresOn: z.preprocess(emptyToUndefined, z.iso.date().optional()),
  })
  .transform((v) => ({
    ...v,
    postDays: ([1, 2, 3, 4, 5, 6, 7] as const).filter((d) => v[`day${d}`]),
    withImage: v.platform === "instagram" ? true : v.withImage,
  }))
  .refine((v) => v.postDays.length > 0, { path: ["day1"], message: "Pick at least one day" });

export const saveFactSchema = z.object({
  id: z.preprocess(emptyToUndefined, z.coerce.number().int().positive().optional()),
  kind: z.enum(BRAND_FACT_KINDS),
  title: z.string().trim().min(3, "At least 3 characters").max(120),
  body: z.string().trim().min(10, "At least 10 characters").max(1000),
  linkUrl: z.preprocess(emptyToUndefined, httpsLink.optional()),
  active: bool,
  useUntil: z.preprocess(emptyToUndefined, z.iso.date().optional()),
});
