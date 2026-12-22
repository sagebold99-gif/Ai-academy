import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { cardFooter } from "@academy/shared/brand";
import {
  checkReelCaption,
  checkYoutubeText,
  composeReelCaption,
  composeYoutubeDescription,
  withUtm,
  youtubeTags,
  youtubeTitle,
} from "@academy/shared/video";
import type { LlmOptions } from "../llm.js";
import {
  createInstagramReelContainer,
  instagramContainerStatus,
  publishInstagramContainer,
  PublishError,
  type InstagramOptions,
} from "../brand/networks.js";
import type { BrandLook, DueVideo, DueYoutube, RenderJob, VideoRepo, YoutubeRepo } from "./db.js";
import { makePlan, type VideoStory } from "./plan.js";
import { renderVideo, type RenderInput, type Rendered, type Toolchain } from "./render.js";
import { reviewPoints, segmentsOf, type ResearchVideo } from "../research/plan.js";
import { renderResearch, type ResearchRendered } from "../research/render.js";
import { coverPath, videoPath, type VideoStore } from "./storage.js";
import {
  googleAccessToken,
  sendYoutubeBytes,
  startYoutubeUpload,
  youtubeUploadState,
  type UploadState,
  type YoutubeOptions,
} from "./youtube.js";

export type Log = (msg: string) => void;
const errText = (e: unknown, max = 300) => (e instanceof Error ? e.message : String(e)).slice(0, max);

// ---------------------------------------------------------------------------
// Rendering: queue today's picked stories, then make each queued video.
// ---------------------------------------------------------------------------
export type RenderDeps = {
  repo: VideoRepo;
  store: VideoStore | null;
  llm: LlmOptions | null;
  tools: Toolchain;
  limit: number;
  log: Log;
  render?: (input: RenderInput, tools: Toolchain) => Promise<Rendered>;
  /** Stage C3: also writes the YouTube title and description with each video. */
  youtube?: YoutubeRepo;
  /** Research Shorts R2: the paper and checked plan behind a research story (null for news). */
  research?: (storyId: string) => Promise<(ResearchVideo & { topicLabel: string }) | null>;
  renderResearch?: typeof renderResearch;
};
export type RenderStats = { queued: number; rendered: number; failed: number };

export async function runVideoRender(d: RenderDeps): Promise<RenderStats> {
  const { repo, log } = d;
  const stats: RenderStats = { queued: 0, rendered: 0, failed: 0 };
  if (!d.store) {
    log("video render: skipped (SUPABASE_URL and SUPABASE_SECRET_KEY are needed to keep the files)");
    return stats;
  }
  stats.queued = await repo.queuePicked();
  const jobs = await repo.claimRender(d.limit);
  if (jobs.length === 0) {
    log(`video render: ${stats.queued} queued, nothing to make`);
    return stats;
  }
  const brand = await repo.brand();
  const render = d.render ?? renderVideo;
  const ytLink = d.youtube ? withUtm(await d.youtube.link()) : null;

  for (const job of jobs) {
    try {
      const research = d.research ? await d.research(job.story_id) : null;
      if (research) {
        await renderResearchJob(d, job, research, brand, ytLink);
        stats.rendered++;
        continue;
      }
      if (!job.summary || !job.script) throw new Error("story has no summary or script yet");
      const story: VideoStory = { title: job.title, summary: job.summary, script: job.script, outlets: job.outlets };
      const plan = await makePlan(story, job.cta, d.llm);
      if (plan.note) log(`video ${job.id}: plain script used (${plan.note})`);
      const out = await render({
        plan,
        brand: { academyName: brand.academy_name, color: brand.brand_color, footer: cardFooter(brand.website_url) },
        label: "AI news",
        cta: job.cta,
        voice: job.voice,
        speed: job.speed,
      }, d.tools);
      const caption = composeReelCaption({ body: plan.caption, outlets: job.outlets, cta: job.cta, hashtags: job.hashtags });
      await d.store.put(videoPath(job.id), out.video, "video/mp4");
      await d.store.put(coverPath(job.id), out.cover, "image/jpeg");
      await repo.saveRender(job.id, {
        headline: plan.headline,
        points: plan.points,
        narration: plan.segments.join("\n"),
        caption,
        hashtags: job.hashtags,
        duration_s: Math.round(out.duration * 100) / 100,
        size_bytes: out.video.length,
        video_path: videoPath(job.id),
        cover_path: coverPath(job.id),
        voice: job.voice,
        model: plan.model ?? "plain-script",
      });
      if (d.youtube) {
        try {
          await d.youtube.saveText(job.id, youtubeTitle(plan.headline), composeYoutubeDescription({
            body: plan.caption, outlets: job.outlets, sourceUrls: job.source_urls, cta: job.cta, link: ytLink, hashtags: job.hashtags,
          }));
        } catch (e) {
          // The admin can still write it on the review page.
          log(`video ${job.id}: YouTube text not saved (${errText(e, 120)})`);
        }
      }
      stats.rendered++;
      log(`video ${job.id}: ready for review (${out.duration.toFixed(1)} s, ${(out.video.length / 1048576).toFixed(1)} MB)`);
    } catch (e) {
      const status = await repo.renderFailed(job.id, errText(e));
      stats.failed++;
      log(`video ${job.id}: ${status} (${errText(e, 160)})`);
    }
  }
  const told = stats.rendered ? await repo.notifyReview() : 0;
  log(`video render: ${stats.queued} queued, ${stats.rendered} made, ${stats.failed} failed; ${told} admins told`);
  return stats;
}

/** Research Shorts R2: animates the stored, checked plan of a research story; review and posting stay C2's. */
async function renderResearchJob(
  d: RenderDeps, job: RenderJob, v: ResearchVideo & { topicLabel: string }, brand: BrandLook, ytLink: string | null,
): Promise<void> {
  const out: ResearchRendered = await (d.renderResearch ?? renderResearch)(v, d.tools, {
    topicLabel: v.topicLabel,
    voice: job.voice,
    speed: job.speed,
    brand: { academyName: brand.academy_name, color: brand.brand_color, accent: "#22D3EE" },
  });
  const outlets = [`arXiv ${v.paper.id}`];
  const caption = composeReelCaption({ body: v.plan.caption, outlets, cta: job.cta, hashtags: job.hashtags });
  await d.store!.put(videoPath(job.id), out.video, "video/mp4");
  await d.store!.put(coverPath(job.id), out.cover, "image/jpeg");
  await d.repo.saveRender(job.id, {
    headline: v.plan.headline,
    points: reviewPoints(v.plan),
    narration: segmentsOf(v.plan).join("\n"),
    caption,
    hashtags: job.hashtags,
    duration_s: Math.round(out.duration * 100) / 100,
    size_bytes: out.video.length,
    video_path: videoPath(job.id),
    cover_path: coverPath(job.id),
    voice: job.voice,
    model: "research-plan",
  });
  if (d.youtube) {
    try {
      await d.youtube.saveText(job.id, youtubeTitle(v.plan.headline), composeYoutubeDescription({
        body: v.plan.caption, outlets, sourceUrls: [v.paper.url], cta: job.cta, link: ytLink, hashtags: job.hashtags,
      }));
    } catch (e) {
      d.log(`video ${job.id}: YouTube text not saved (${errText(e, 120)})`);
    }
  }
  d.log(`video ${job.id}: research video ready for review (${out.duration.toFixed(1)} s)`);
}

// ---------------------------------------------------------------------------
// Publishing: approved videos that are due go to Instagram as Reels.
// ---------------------------------------------------------------------------
export type VideoPublishDeps = {
  repo: VideoRepo;
  instagram: InstagramOptions | null;
  store: VideoStore | null;
  log: Log;
  /** Milliseconds between container checks in one run (Meta suggests about a minute). */
  pollDelayMs?: number;
  polls?: number;
  now?: () => Date;
};
export type VideoPublishStats = { due: number; published: number; waiting: number; failed: number; skipped: number };

const STALE_PUBLISH_MS = 15 * 60_000;
const PROCESSING_LIMIT_MS = 2 * 60 * 60_000;
/** Instagram fetches the files while it processes, so the links outlive the processing limit. */
const LINK_SECONDS = 3 * 60 * 60;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function runVideoPublish(d: VideoPublishDeps): Promise<VideoPublishStats> {
  const { repo, log } = d;
  const now = () => (d.now ? d.now() : new Date());
  const stats: VideoPublishStats = { due: 0, published: 0, waiting: 0, failed: 0, skipped: 0 };
  const due = await repo.due(5);
  if (due.length === 0) {
    log("video publish: nothing due");
    return stats;
  }
  if (!d.instagram || !d.store) {
    await repo.channelError(d.instagram
      ? "Not connected: set SUPABASE_URL and SUPABASE_SECRET_KEY so Instagram can fetch the video"
      : "Not connected: set IG_ACCESS_TOKEN and IG_USER_ID");
    stats.skipped = due.length;
    log("video publish: Instagram not connected");
    return stats;
  }
  const ig = d.instagram;
  const store = d.store;
  const brand = await repo.brand();
  const trial = repo.reelsTrial ? await repo.reelsTrial() : null;
  let stop = false;

  const fail = async (v: DueVideo, e: unknown) => {
    const err = e instanceof PublishError ? e : new PublishError(errText(e, 200), false);
    const status = await repo.markFailed(v.id, err.message, err.retryable);
    if (err.channelProblem) {
      await repo.channelError(err.message);
      stop = true;
    }
    stats.failed++;
    log(`video ${v.id}: ${status} (${err.message.slice(0, 120)})`);
  };

  for (const v of due) {
    stats.due++;
    if (stop) {
      stats.skipped++;
      continue;
    }
    // Claimed but no container: a run stopped mid-call. Never post twice; a human checks the account.
    if (v.status === "publishing" && !v.external_container_id) {
      if (v.publish_started_at && now().getTime() - new Date(v.publish_started_at).getTime() > STALE_PUBLISH_MS) {
        await fail(v, new PublishError("publishing stopped part-way; check the account before approving it again", false));
      } else {
        stats.skipped++;
      }
      continue;
    }
    try {
      let container = v.external_container_id;
      if (!container) {
        if (!v.video_path) throw new PublishError("the video file is missing: remake it", false);
        const problems = checkReelCaption(v.caption ?? "", v.hashtags, brand.banned_words);
        if (problems.length) throw new PublishError(`caption: ${problems.map((p) => p.message).join("; ")}`, false);
        if (!(await repo.markPublishing(v.id, null))) {
          stats.skipped++;
          continue;
        }
        const videoUrl = await store.signedUrl(v.video_path, LINK_SECONDS);
        const coverUrl = v.cover_path ? await store.signedUrl(v.cover_path, LINK_SECONDS) : null;
        container = await createInstagramReelContainer({ caption: v.caption ?? "", videoUrl, coverUrl, trial }, ig);
        await repo.markPublishing(v.id, container);
      }
      let status = await instagramContainerStatus(container, ig);
      for (let i = 0; status === "IN_PROGRESS" && i < (d.polls ?? 4); i++) {
        await sleep(d.pollDelayMs ?? 45_000);
        status = await instagramContainerStatus(container, ig);
      }
      if (status === "FINISHED") {
        const p = await publishInstagramContainer(container, ig);
        await repo.markPublished(v.id, p.externalId, p.permalink);
        stats.published++;
        log(`video ${v.id}: published`);
      } else if (status === "PUBLISHED") {
        // Published by an earlier run that stopped before recording it.
        await repo.markPublished(v.id, container, null);
        stats.published++;
      } else if (status === "IN_PROGRESS") {
        const started = v.publish_started_at ? new Date(v.publish_started_at).getTime() : now().getTime();
        if (now().getTime() - started > PROCESSING_LIMIT_MS) {
          await fail(v, new PublishError("Instagram kept processing the video for 2 hours", true));
        } else {
          stats.waiting++;
        }
      } else {
        await fail(v, new PublishError(`Instagram container ${status.toLowerCase()}`, status === "EXPIRED"));
      }
    } catch (e) {
      await fail(v, e);
    }
  }
  log(`video publish: ${stats.published} published, ${stats.waiting} processing, ${stats.failed} failed, ${stats.skipped} skipped`);
  return stats;
}

// ---------------------------------------------------------------------------
// YouTube (stage C3): approved videos whose time has come go up as Shorts.
// A run that stops part-way asks the stored upload session how far it got
// before sending anything, so a video is never uploaded twice.
// ---------------------------------------------------------------------------
export type YoutubePublishDeps = {
  repo: YoutubeRepo;
  videos: Pick<VideoRepo, "brand">;
  youtube: YoutubeOptions | null;
  store: VideoStore | null;
  log: Log;
  now?: () => Date;
};
export type YoutubePublishStats = { due: number; posted: number; failed: number; skipped: number };

/** Google keeps an upload session for about a week; past that, a lost session may hide a finished upload. */
const SESSION_TRUST_MS = 6 * 24 * 60 * 60_000;

export async function runYoutubePublish(d: YoutubePublishDeps): Promise<YoutubePublishStats> {
  const { repo, log } = d;
  const now = () => (d.now ? d.now() : new Date());
  const stats: YoutubePublishStats = { due: 0, posted: 0, failed: 0, skipped: 0 };
  const due = await repo.due(3);
  if (due.length === 0) {
    log("youtube publish: nothing due");
    return stats;
  }
  if (!d.youtube || !d.store) {
    await repo.channelError(d.youtube
      ? "Not connected: set SUPABASE_URL and SUPABASE_SECRET_KEY so the video files can be read"
      : "Not connected: set YT_CLIENT_ID, YT_CLIENT_SECRET and YT_REFRESH_TOKEN");
    stats.skipped = due.length;
    log("youtube publish: YouTube not connected");
    return stats;
  }
  const yt = d.youtube;
  const store = d.store;
  let token: string;
  try {
    token = await googleAccessToken(yt);
  } catch (e) {
    const msg = e instanceof PublishError ? e.message : "Google sign-in failed";
    await repo.channelError(msg);
    stats.skipped = due.length;
    log(`youtube publish: ${msg}`);
    return stats;
  }
  const brand = await d.videos.brand();
  let stop = false;

  for (const v of due) {
    stats.due++;
    if (stop) {
      stats.skipped++;
      continue;
    }
    try {
      const posted = await uploadOne(v, { repo, yt, store, token, banned: brand.banned_words, now: now() });
      if (posted === null) {
        stats.skipped++;
      } else {
        stats.posted++;
        log(`video ${v.id}: on YouTube`);
      }
    } catch (e) {
      const err = e instanceof PublishError ? e : new PublishError(errText(e, 200), true);
      if (err.channelProblem) {
        // The connection, not the video: the video stays due and resumes once it's fixed.
        await repo.channelError(err.message);
        stop = true;
        stats.skipped++;
        log(`youtube publish: stopped (${err.message.slice(0, 120)})`);
        continue;
      }
      const status = await repo.failed(v.id, err.message, err.retryable);
      stats.failed++;
      log(`video ${v.id}: YouTube ${status} (${err.message.slice(0, 120)})`);
    }
  }
  log(`youtube publish: ${stats.posted} posted, ${stats.failed} failed, ${stats.skipped} skipped`);
  return stats;
}

async function uploadOne(
  v: DueYoutube,
  c: { repo: YoutubeRepo; yt: YoutubeOptions; store: VideoStore; token: string; banned: string[]; now: Date },
): Promise<string | null> {
  if (!v.video_path) throw new PublishError("the video file is missing: remake it", false);
  const bytes = await c.store.get(v.video_path);
  let state: UploadState | null = null;
  let uri = v.upload_uri;
  if (uri) {
    state = await youtubeUploadState(uri, bytes.length, c.token, c.yt);
    if (state.kind === "done") {
      // Finished in an earlier run that stopped before recording it.
      await c.repo.posted(v.id, state.videoId);
      return state.videoId;
    }
    if (state.kind === "gone") {
      const started = v.started_at ? new Date(v.started_at).getTime() : c.now.getTime();
      if (c.now.getTime() - started > SESSION_TRUST_MS) {
        throw new PublishError("the earlier upload link expired; check the channel for a copy before trying again", false);
      }
      uri = null;
      state = null;
    }
  }
  if (!uri) {
    const title = (v.title ?? youtubeTitle(v.headline ?? "AI news")).trim();
    const description = v.description ?? composeYoutubeDescription({
      body: v.caption ?? "", outlets: [], cta: "", link: null, hashtags: v.hashtags,
    });
    const problems = checkYoutubeText(title, description, c.banned);
    if (problems.length) throw new PublishError(problems.map((p) => p.message).join("; "), false);
    uri = await startYoutubeUpload({
      title, description, tags: youtubeTags(v.hashtags), categoryId: v.category, privacy: v.privacy, synthetic: v.synthetic,
    }, bytes.length, c.token, c.yt);
    if (!(await c.repo.begin(v.id, uri))) return null;
  } else if (!(await c.repo.begin(v.id, null))) {
    return null;
  }

  let result = await sendYoutubeBytes(uri, bytes, state?.kind === "partial" ? state.next : 0, c.token, c.yt);
  if (result.kind === "partial") result = await youtubeUploadState(uri, bytes.length, c.token, c.yt);
  if (result.kind === "done") {
    await c.repo.posted(v.id, result.videoId);
    return result.videoId;
  }
  if (result.kind === "gone") throw new PublishError("YouTube dropped the upload link part-way; it starts again next time", true);
  throw new PublishError("the upload stopped part-way; it picks up where it stopped next time", true);
}

// ---------------------------------------------------------------------------
// Clean-up: delete files a week after posting, so the free storage stays free.
// ---------------------------------------------------------------------------
export async function runVideoCleanup(d: { repo: VideoRepo; store: VideoStore | null; log: Log }): Promise<number> {
  if (!d.store) {
    d.log("video clean-up: skipped (no storage set up)");
    return 0;
  }
  let n = 0;
  for (const f of await d.repo.filesToRemove(50)) {
    try {
      await d.store.remove([f.video_path, f.cover_path].filter((p): p is string => !!p));
      await d.repo.filesRemoved(f.id);
      n++;
    } catch (e) {
      d.log(`video ${f.id}: files not removed (${errText(e, 120)})`);
    }
  }
  d.log(`video clean-up: ${n} videos' files removed`);
  return n;
}

// ---------------------------------------------------------------------------
// Sample: one video from a built-in story, with no database, model or upload.
// CI runs it on every pull request that touches the video code and keeps the file.
// ---------------------------------------------------------------------------
export const SAMPLE_STORY: VideoStory = {
  title: "What a context window means when you use an AI model",
  summary:
    "A language model reads your prompt in pieces called tokens, and its context window is how many tokens it can consider at once. Knowing the limit helps learners write prompts that fit and get better answers.",
  script:
    "Ever wondered why an AI model forgets the start of a long chat? It comes down to the context window. " +
    "Models read text as tokens, which are small pieces of words. " +
    "The context window is the number of tokens the model can look at in one go, counting your prompt and its answer. " +
    "When a conversation grows past that limit, the oldest parts drop out, so the model loses track of them. " +
    "Keep prompts focused, and put the instructions that matter most near the end. " +
    "Small habits like these make a real difference when you build with AI.",
  outlets: [],
};

export async function runVideoSample(d: { tools: Toolchain; outDir: string; voice: string; log: Log; render?: typeof renderVideo }): Promise<void> {
  const cta = "Learn this at AI Academy. Link in bio.";
  const plan = await makePlan(SAMPLE_STORY, cta, null);
  const out = await (d.render ?? renderVideo)({
    plan,
    brand: { academyName: "AI Academy", color: "#4F46E5", footer: null },
    label: "AI explained",
    cta,
    voice: d.voice,
    speed: 1,
  }, d.tools);
  await mkdir(d.outDir, { recursive: true });
  await writeFile(join(d.outDir, "sample.mp4"), out.video);
  await writeFile(join(d.outDir, "cover.jpg"), out.cover);
  const caption = composeReelCaption({ body: plan.caption, outlets: [], cta, hashtags: ["AI", "LearnAI"] });
  await writeFile(join(d.outDir, "caption.txt"), `${caption}\n`);
  await writeFile(join(d.outDir, "plan.json"), `${JSON.stringify(plan, null, 2)}\n`);
  d.log(`video sample: ${out.duration.toFixed(1)} s, ${(out.video.length / 1048576).toFixed(1)} MB, ${out.words} words captioned`);
}
