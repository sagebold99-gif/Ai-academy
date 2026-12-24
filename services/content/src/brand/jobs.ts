import type { BrandPlatform, BrandPostKind } from "@academy/shared/brand";
import type { LlmOptions } from "../llm.js";
import type { BrandRepo, DuePost } from "./db.js";
import { cardSvgFor, renderJpeg, type ImageHost } from "./image.js";
import {
  createInstagramContainer,
  instagramContainerStatus,
  publishInstagramContainer,
  publishLinkedIn,
  PublishError,
  type InstagramOptions,
  type LinkedInOptions,
  type Published,
} from "./networks.js";
import { writeDraft, type Material } from "./writer.js";

export type Log = (msg: string) => void;

// ---------------------------------------------------------------------------
// Drafting: fill open slots, rewrite posts sent back by an admin, warn about tokens.
// ---------------------------------------------------------------------------
export type DraftDeps = {
  repo: BrandRepo; llm: LlmOptions | null; days: number; log: Log; write?: typeof writeDraft; now?: () => Date;
  /**
   * Model calls this run may make (the marketing share left today and the hub's room; docs/automation/llm-budget.md).
   * Open slots and rewrites past it wait for the next run. Unset = no limit (as before).
   */
  maxCalls?: number;
};
export type DraftStats = { slots: number; drafted: number; skipped: number; failed: number; rewritten: number };

const FALLBACK: Record<BrandPostKind, BrandPostKind[]> = { fact: ["fact", "news", "tip"], news: ["news", "fact", "tip"], tip: ["tip"] };

async function materialFor(repo: BrandRepo, platform: BrandPlatform, want: BrandPostKind, slotAt: Date): Promise<Material> {
  for (const kind of FALLBACK[want]) {
    if (kind === "fact") {
      const fact = await repo.pickFact(platform, slotAt);
      if (fact) return { kind, fact };
    } else if (kind === "news") {
      const story = await repo.pickStory(platform);
      if (story) return { kind, story };
    } else {
      return { kind: "tip" };
    }
  }
  return { kind: "tip" };
}

export async function runBrandDraft(d: DraftDeps): Promise<DraftStats> {
  const { repo, log } = d;
  const write = d.write ?? writeDraft;
  const now = (d.now ?? (() => new Date()))();
  const stats: DraftStats = { slots: 0, drafted: 0, skipped: 0, failed: 0, rewritten: 0 };

  // Tokens can't be refreshed for us (LinkedIn) or are refreshed by hand (Instagram): warn a week ahead.
  for (const c of await repo.channels()) {
    if (!c.enabled || !c.token_expires_on) continue;
    const days = Math.floor((Date.parse(`${c.token_expires_on}T00:00:00+05:30`) - now.getTime()) / 86_400_000);
    if (days <= 7) {
      await repo.channelError(c.platform, days < 0
        ? `Access token expired on ${c.token_expires_on}: renew it to keep posting`
        : `Access token ends on ${c.token_expires_on}: renew it before then`);
      log(`${c.platform}: token ends in ${days} days`);
    }
  }

  if (!d.llm) {
    log("brand drafts: skipped (CONTENT_LLM_BASE_URL not set)");
    return stats;
  }
  const max = d.maxCalls ?? Infinity;
  if (max <= 0) {
    log("brand drafts: no model calls this run (marketing's share is used today, or the hub held it); open slots wait for the next run");
    return stats;
  }
  let calls = 0;
  const profile = await repo.profile();

  for (const slot of await repo.openSlots(d.days)) {
    if (calls >= max) break;
    stats.slots++;
    // Agent team S2: an approved weekly plan sets the kind, the fact and a brief for the slot.
    const plan = repo.plannedSlot ? await repo.plannedSlot(slot.platform, slot.slot_at) : null;
    if (plan?.dropped) {
      stats.skipped++;
      continue;
    }
    let material: Material | null = null;
    if (plan?.kind === "fact" && plan.fact_id) {
      const fact = await repo.factById(plan.fact_id);
      if (fact) material = { kind: "fact", fact };
    }
    material ??= await materialFor(repo, slot.platform, plan?.kind ?? (await repo.nextKind(slot.platform)), slot.slot_at);
    calls++;
    try {
      const draft = await write({
        platform: slot.platform, profile, material, recentOpenings: await repo.recentOpenings(slot.platform), brief: plan?.brief ?? null,
      }, d.llm);
      const id = await repo.saveDraft(
        slot.platform, slot.slot_at, material.kind,
        material.kind === "fact" ? material.fact.id : null,
        material.kind === "news" ? material.story.id : null,
        draft, d.llm.model);
      if (id) stats.drafted++;
      else stats.skipped++;
    } catch (e) {
      stats.failed++;
      log(`${slot.platform} draft failed: ${(e instanceof Error ? e.message : String(e)).slice(0, 160)}`);
    }
  }

  for (const r of calls < max ? await repo.redrafts(Math.min(10, max - calls)) : []) {
    if (calls >= max) break;
    calls++;
    try {
      let material: Material = { kind: "tip" };
      if (r.kind === "fact" && r.fact_id) {
        const fact = await repo.factById(r.fact_id);
        if (fact) material = { kind: "fact", fact };
      } else if (r.kind === "news" && r.story_id) {
        const story = await repo.storyById(r.story_id);
        if (story) material = { kind: "news", story };
      }
      const draft = await write({
        platform: r.platform, profile, material, recentOpenings: await repo.recentOpenings(r.platform),
        adminNote: r.admin_note, previousBody: r.body,
      }, d.llm);
      await repo.saveRedraft(r.id, draft, d.llm.model);
      stats.rewritten++;
    } catch (e) {
      await repo.recordRedraftError(r.id, (e instanceof Error ? e.message : String(e)).slice(0, 300));
      stats.failed++;
    }
  }

  const notified = await repo.notifyReview();
  log(`brand drafts: ${stats.drafted} new, ${stats.rewritten} rewritten, ${stats.failed} failed, ${stats.skipped} slots taken meanwhile; ${notified} admins told`);
  return stats;
}

// ---------------------------------------------------------------------------
// Publishing: approved posts that are due, one network call sequence per post.
// ---------------------------------------------------------------------------
export type PublishDeps = {
  repo: BrandRepo;
  linkedin: LinkedInOptions | null;
  instagram: InstagramOptions | null;
  images: ImageHost | null;
  log: Log;
  /** Milliseconds between Instagram container checks in one run. */
  pollDelayMs?: number;
  now?: () => Date;
};
export type PublishStats = { due: number; published: number; waiting: number; failed: number; skipped: number };

const STALE_PUBLISH_MS = 15 * 60_000;
const IG_PROCESSING_LIMIT_MS = 2 * 60 * 60_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const imagePath = (id: string) => `posts/${id}.jpg`;

export async function runBrandPublish(d: PublishDeps): Promise<PublishStats> {
  const { repo, log } = d;
  const now = () => (d.now ? d.now() : new Date());
  const stats: PublishStats = { due: 0, published: 0, waiting: 0, failed: 0, skipped: 0 };
  const due = await repo.due(10);
  if (due.length === 0) {
    log("brand publish: nothing due");
    return stats;
  }
  const profile = await repo.profile();
  const flagged = new Set<BrandPlatform>();

  const fail = async (post: DuePost, e: unknown) => {
    const err = e instanceof PublishError ? e : new PublishError((e instanceof Error ? e.message : String(e)).slice(0, 200), false);
    const status = await repo.markFailed(post.id, err.message, err.retryable);
    if (err.channelProblem) {
      await repo.channelError(post.platform, err.message);
      flagged.add(post.platform);
    }
    stats.failed++;
    log(`${post.platform} post ${post.id}: ${status} (${err.message.slice(0, 120)})`);
  };
  const done = async (post: DuePost, p: Published) => {
    await repo.markPublished(post.id, p.externalId, p.permalink);
    stats.published++;
    log(`${post.platform} post ${post.id}: published`);
  };

  for (const post of due) {
    stats.due++;
    if (flagged.has(post.platform)) {
      stats.skipped++;
      continue;
    }

    // A claimed post with no container means a run stopped mid-call. Never post twice: a human checks.
    if (post.status === "publishing" && !post.external_container_id) {
      if (post.publish_started_at && now().getTime() - new Date(post.publish_started_at).getTime() > STALE_PUBLISH_MS) {
        await fail(post, new PublishError("publishing stopped part-way; check the account before approving it again", false));
      } else {
        stats.skipped++;
      }
      continue;
    }

    if (post.platform === "linkedin") {
      if (!d.linkedin) {
        await repo.channelError("linkedin", "Not connected: set LINKEDIN_ACCESS_TOKEN and LINKEDIN_AUTHOR_URN");
        flagged.add("linkedin");
        stats.skipped++;
        continue;
      }
      if (!(await repo.markPublishing(post.id, null))) {
        stats.skipped++;
        continue;
      }
      try {
        const jpeg = post.with_image ? await renderJpeg(cardSvgFor(post, profile)) : null;
        await done(post, await publishLinkedIn(post, jpeg, d.linkedin));
      } catch (e) {
        await fail(post, e);
      }
      continue;
    }

    // Instagram
    if (!d.instagram || !d.images) {
      await repo.channelError("instagram", d.instagram
        ? "Not connected: set SUPABASE_URL and SUPABASE_SECRET_KEY for image hosting"
        : "Not connected: set IG_ACCESS_TOKEN and IG_USER_ID");
      flagged.add("instagram");
      stats.skipped++;
      continue;
    }
    const ig = d.instagram;
    const images = d.images;
    try {
      let container = post.external_container_id;
      if (!container) {
        if (!(await repo.markPublishing(post.id, null))) {
          stats.skipped++;
          continue;
        }
        const url = await images.put(imagePath(post.id), await renderJpeg(cardSvgFor(post, profile)));
        container = await createInstagramContainer(post, url, ig);
        await repo.markPublishing(post.id, container);
      }
      let status = await instagramContainerStatus(container, ig);
      for (let i = 0; status === "IN_PROGRESS" && i < 5; i++) {
        await sleep(d.pollDelayMs ?? 10_000);
        status = await instagramContainerStatus(container, ig);
      }
      if (status === "FINISHED") {
        await done(post, await publishInstagramContainer(container, ig));
        await images.remove(imagePath(post.id)).catch(() => undefined);
      } else if (status === "PUBLISHED") {
        // Published by an earlier run that stopped before recording it.
        await done(post, { externalId: container, permalink: null });
        await images.remove(imagePath(post.id)).catch(() => undefined);
      } else if (status === "IN_PROGRESS") {
        const started = post.publish_started_at ? new Date(post.publish_started_at).getTime() : now().getTime();
        if (now().getTime() - started > IG_PROCESSING_LIMIT_MS) {
          await fail(post, new PublishError("Instagram kept processing the image for 2 hours", true));
        } else {
          stats.waiting++;
        }
      } else {
        await fail(post, new PublishError(`Instagram container ${status.toLowerCase()}`, status === "EXPIRED"));
      }
    } catch (e) {
      await fail(post, e);
    }
  }
  log(`brand publish: ${stats.published} published, ${stats.waiting} processing, ${stats.failed} failed, ${stats.skipped} skipped`);
  return stats;
}
