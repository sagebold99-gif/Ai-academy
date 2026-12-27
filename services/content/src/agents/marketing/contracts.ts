import { z } from "zod";
import { ownerBrief } from "../contracts.js";

/**
 * Hand-off contracts of the marketing group (step R4): the Designer, the Community manager and the Email marketer.
 * The scanners (supabase/migrations/20261225130000_ops_r4_marketing.sql) build the first inputs; every model answer
 * is checked here too. The database checks which type may hand off to which and the owner's brief on outward types.
 */

const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
const hex = z.string().regex(/^#[0-9A-Fa-f]{6}$/);
/** A comment, video or post id on YouTube or Instagram, as content.comments stores it. */
export const externalId = z.string().regex(/^[A-Za-z0-9_.-]{3,120}$/);
export const PLATFORMS = ["youtube", "instagram"] as const;
export type CommentPlatform = (typeof PLATFORMS)[number];

/** What the agents may know about the brand (content.brand_profile). */
export const brandFields = z.object({
  academy_name: z.string().min(2).max(80),
  voice: z.string().max(500).nullish(),
  website_url: z.string().max(300).nullish(),
  banned_words: z.array(z.string().max(100)).max(50).default([]),
});
export type BrandFields = z.infer<typeof brandFields>;

// ---------------------------------------------------------------------------
// Designer
// ---------------------------------------------------------------------------
export const designCardInput = z.object({
  post_id: uuid,
  platform: z.enum(["linkedin", "instagram"]),
  kind: z.enum(["fact", "news", "tip"]),
  fact_kind: z.string().max(40).nullish(),
  body: z.string().min(1).max(2000),
  image_headline: z.string().max(90).nullish(),
  image_subline: z.string().max(140).nullish(),
  updated_at: z.string().min(10).max(40),
  profile: z.object({
    academy_name: z.string().min(2).max(80),
    brand_color: hex,
    website_url: z.string().max(300).nullish(),
    banned_words: z.array(z.string().max(100)).max(50).default([]),
  }),
});
export type DesignCardInput = z.infer<typeof designCardInput>;

// ---------------------------------------------------------------------------
// Community manager
// ---------------------------------------------------------------------------
const mediaList = z.array(z.object({
  media_id: externalId,
  since: z.string().max(40).nullish(),
  known: z.array(z.string().max(120)).max(200).default([]),
})).max(30).default([]);

export const communityPullInput = z.object({
  slot: z.string().max(20),
  youtube: mediaList,
  instagram: mediaList,
  brand: brandFields,
});
export type CommunityPullInput = z.infer<typeof communityPullInput>;

/** One comment, as the pull hands it to the sorter. Other people's words: data only. */
export const commentFields = z.object({
  platform: z.enum(PLATFORMS),
  external_id: externalId,
  media_id: externalId,
  author: z.string().max(100).nullish(),
  text: z.string().min(1).max(2000),
  published_at: z.string().max(40).nullish(),
});
export type CommentFields = z.infer<typeof commentFields>;

export const LABELS = ["question", "praise", "spam", "complaint", "other"] as const;
export type CommentLabel = (typeof LABELS)[number];

/** community.sort: a new comment, or (sent back by the superadmin) a reply to write again with the owner's note. */
export const communitySortInput = commentFields.extend({
  brand: brandFields,
  owner_note: z.string().max(1000).optional(),
  label: z.enum(LABELS).optional(),
  draft: z.string().max(1000).optional(),
});
export type CommunitySortInput = z.infer<typeof communitySortInput>;

export const section = z.object({ label: z.string().min(1).max(60), text: z.string().max(3000) });

export const communityReplyInput = commentFields.extend({
  brand: brandFields,
  label: z.enum(["question", "complaint"]),
  to: z.string().min(3).max(120),
  draft: z.string().min(2).max(1000),
  draft_label: z.string().max(60),
  sections: z.array(section).max(8),
  findings: z.array(z.string().max(300)).max(20),
  owner_brief: ownerBrief,
});
export type CommunityReplyInput = z.infer<typeof communityReplyInput>;

export const communityPostInput = z.object({
  platform: z.enum(PLATFORMS),
  external_id: externalId,
  media_id: externalId.optional(),
  reply: z.string().min(2).max(1000),
});
export type CommunityPostInput = z.infer<typeof communityPostInput>;

/** The model only picks a label from the fixed list and, for questions and complaints, writes a short reply. */
export const sortAnswer = z
  .object({
    label: z.enum(LABELS),
    reply: z.string().trim().max(500).nullish(),
  })
  .superRefine((a, ctx) => {
    if ((a.label === "question" || a.label === "complaint") && (a.reply ?? "").length < 5) {
      ctx.addIssue({ code: "custom", path: ["reply"], message: "a question or complaint needs a reply of 5 to 500 characters" });
    }
  });

/** A rewrite after the superadmin's note: the label stays, only the reply changes. */
export const rewriteAnswer = z.object({ reply: z.string().trim().min(5).max(500) });

// ---------------------------------------------------------------------------
// Email marketer
// ---------------------------------------------------------------------------
export const storyFact = z.object({ title: z.string().min(1).max(300), summary: z.string().max(1500) });
export const postFact = z.object({ headline: z.string().max(200).nullish(), text: z.string().max(2000) });

export const emailDraftInput = z.object({
  week: z.string().regex(/^\d{4}-W\d{2}$/),
  stories: z.array(storyFact).min(1).max(10),
  posts: z.array(postFact).max(10).default([]),
  subscribers: z.number().int().min(1),
  brand: brandFields,
  owner_note: z.string().max(1000).optional(),
  subject: z.string().max(150).optional(),
  draft: z.string().max(6000).optional(),
});
export type EmailDraftInput = z.infer<typeof emailDraftInput>;

export const emailCampaignInput = emailDraftInput.extend({
  subject: z.string().min(3).max(150),
  draft: z.string().min(50).max(6000),
  draft_label: z.string().max(60),
  to: z.string().min(3).max(120),
  sections: z.array(section).max(8),
  owner_brief: ownerBrief,
});
export type EmailCampaignInput = z.infer<typeof emailCampaignInput>;

// ---------------------------------------------------------------------------
// Campaign manager (docs/automation/campaigns.md)
// ---------------------------------------------------------------------------
const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const campaignCourse = z.object({
  title: z.string().min(1).max(160),
  slug: z.string().max(120),
  price_paise: z.number().int().positive(),
  cohort_price_paise: z.number().int().positive().nullish(),
});

/** One campaign as ops.campaign_facts builds it: its terms, the courses on sale and who asked for offer emails. */
export const campaignFacts = z.object({
  id: uuid,
  name: z.string().min(3).max(80),
  code: z.string().regex(/^[A-Z0-9]{5,20}$/),
  percent: z.number().int().min(5).max(10),
  banner: z.string().max(160).nullish(),
  starts_on: isoDay,
  ends_on: isoDay,
  note: z.string().max(300).nullish(),
  courses: z.array(campaignCourse).max(20).default([]),
  subscribers: z.number().int().min(0).default(0),
  brand: brandFields.nullish(),
});
export type CampaignFacts = z.infer<typeof campaignFacts>;

/** An earlier campaign's numbers (ops.campaign_past). */
export const campaignPast = z.object({
  name: z.string().max(80),
  percent: z.number().int(),
  days: z.number().int().min(1),
  ended_on: z.string().max(10),
  views: z.number().int().min(0),
  checkouts: z.number().int().min(0),
  paid: z.number().int().min(0),
  revenue_paise: z.number().int().min(0),
  before_paid: z.number().int().min(0),
});
export type CampaignPast = z.infer<typeof campaignPast>;

/** campaign.plan: a new proposal, or a rewrite after the superadmin's note or a change of terms. */
export const campaignPlanInput = z.object({
  campaign_id: uuid,
  campaign: campaignFacts,
  past: z.array(campaignPast).max(5).default([]),
  owner_note: z.string().max(1000).optional(),
});
export type CampaignPlanInput = z.infer<typeof campaignPlanInput>;

export const campaignLaunchInput = campaignPlanInput.extend({
  draft: z.string().min(10).max(160),
  draft_label: z.string().max(60),
  to: z.string().min(3).max(120),
  sections: z.array(section).max(8),
  owner_brief: ownerBrief,
});
export type CampaignLaunchInput = z.infer<typeof campaignLaunchInput>;

export const campaignAnnounceInput = z.object({
  campaign_id: uuid,
  subject: z.string().min(3).max(150),
  draft: z.string().min(50).max(4000),
  draft_label: z.string().max(60),
  to: z.string().min(3).max(120),
  sections: z.array(section).max(8),
  owner_brief: ownerBrief,
});
export type CampaignAnnounceInput = z.infer<typeof campaignAnnounceInput>;

/** A campaign's numbers (ops.campaign_stats). */
export const campaignStats = z.object({
  views: z.number().int().min(0),
  checkouts: z.number().int().min(0),
  orders: z.number().int().min(0),
  paid: z.number().int().min(0),
  refunded: z.number().int().min(0).default(0),
  revenue_paise: z.number().int().min(0),
  discount_paise: z.number().int().min(0),
  all_paid: z.number().int().min(0),
  all_revenue_paise: z.number().int().min(0),
  before_paid: z.number().int().min(0),
  before_revenue_paise: z.number().int().min(0),
  by_course: z.array(z.object({ title: z.string().max(200), paid: z.number().int(), revenue_paise: z.number().int() })).max(10).default([]),
  by_day: z.array(z.object({ day: isoDay, views: z.number().int(), checkouts: z.number().int(), paid: z.number().int() })).max(8).default([]),
});
export type CampaignStats = z.infer<typeof campaignStats>;

export const campaignReviewInput = z.object({
  campaign_id: uuid,
  campaign: campaignFacts,
  status: z.enum(["ended", "stopped"]),
  stats: campaignStats,
  past: z.array(campaignPast).max(5).default([]),
});
export type CampaignReviewInput = z.infer<typeof campaignReviewInput>;
