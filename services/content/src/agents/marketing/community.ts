import { graph, PublishError, type InstagramOptions } from "../../brand/networks.js";
import { googleAccessToken, type YoutubeOptions } from "../../video/youtube.js";
import type { LlmOptions } from "../../llm.js";
import { askModel, DATA_RULE } from "../model.js";
import { codeChecks } from "../quality.js";
import { memoryNotes, type Handler, type HandlerResult, type TaskContext } from "../runtime.js";
import type { OwnerBrief } from "../contracts.js";
import type { InstagramCreds, YoutubeCreds } from "../r4.js";
import {
  communityPostInput, communityPullInput, communitySortInput, rewriteAnswer, sortAnswer,
  type BrandFields, type CommentFields, type CommentLabel, type CommentPlatform, type CommunitySortInput,
} from "./contracts.js";
import { withPersona } from "@academy/shared/personas";

/**
 * Community manager (marketing). Three task types, one handler:
 *   community.pull  new comments on the academy's recent YouTube videos (commentThreads.list) and Instagram posts
 *                   (/{media-id}/comments), oldest first, at most 25 a pull; one community.sort each.
 *   community.sort  code rules first (links, spam words, phone numbers: spam), then the hub-fast model picks one label
 *                   from a fixed list and, for a question or a complaint, writes a short reply in the brand voice,
 *                   which goes to the superadmin as community.reply (outward).
 *   community.post  posts a reply the superadmin approved (comments.insert with parentId; /{comment-id}/replies).
 *                   One try only: a lost answer must never become a second reply.
 * Comments are other people's words: they reach the model as JSON data. Nothing is ever hidden or deleted.
 */

export const SORT_PROMPT = "community-sort@2";
export const MAX_NEW_PER_PULL = 25;
const ID_RE = /^[A-Za-z0-9_.-]{3,120}$/;
const TIMEOUT_MS = 30_000;

type Fetch = typeof fetch;
export type CommunityDeps = {
  llm: LlmOptions;
  youtube: YoutubeCreds | null;
  instagram: InstagramCreds | null;
  fetchImpl: Fetch;
};

// ---------------------------------------------------------------------------
// Fetching comments
// ---------------------------------------------------------------------------

/** Plain text, no control characters, trimmed to a length. */
const clean = (s: unknown, max: number) =>
  typeof s === "string" ? s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim().slice(0, max) : "";

type GoogleError = { error?: { code?: number; errors?: { reason?: string }[] } };

/** The newest top-level comments of one video (up to 50). Comments turned off or a removed video: none. */
export async function youtubeComments(videoId: string, token: string, fetchImpl: Fetch): Promise<CommentFields[]> {
  const url = `https://www.googleapis.com/youtube/v3/commentThreads?part=snippet&videoId=${encodeURIComponent(videoId)}`
    + "&maxResults=50&order=time&textFormat=plainText";
  let res: Response;
  try {
    res = await fetchImpl(url, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new PublishError("YouTube did not answer", true);
  }
  const j = (await res.json().catch(() => ({}))) as GoogleError & {
    items?: { snippet?: { topLevelComment?: { id?: string; snippet?: { authorDisplayName?: string; textOriginal?: string; textDisplay?: string; publishedAt?: string } } } }[];
  };
  if (!res.ok) {
    const reason = j.error?.errors?.[0]?.reason ?? "";
    if (res.status === 404 || /commentsDisabled|videoNotFound/i.test(reason)) return [];
    if (res.status === 401) throw new PublishError("YouTube refused the sign-in: make a new refresh token", false, true);
    if (res.status === 403 && /insufficientPermissions|forbidden/i.test(reason)) {
      throw new PublishError("The YouTube sign-in can't read comments: make a new refresh token with the youtube.force-ssl scope", false, true);
    }
    throw new PublishError(`YouTube comments failed (HTTP ${res.status}${reason ? `, ${reason}` : ""})`, res.status >= 500 || res.status === 429);
  }
  const out: CommentFields[] = [];
  for (const item of j.items ?? []) {
    const c = item.snippet?.topLevelComment;
    const id = c?.id ?? "";
    const text = clean(c?.snippet?.textOriginal ?? c?.snippet?.textDisplay, 2000);
    if (!ID_RE.test(id) || !text) continue;
    out.push({
      platform: "youtube", external_id: id, media_id: videoId,
      author: clean(c?.snippet?.authorDisplayName, 100) || null, text, published_at: c?.snippet?.publishedAt ?? null,
    });
  }
  return out;
}

/** The newest comments of one Instagram post or Reel (up to 50), without the academy's own. */
export async function instagramComments(mediaId: string, o: InstagramOptions): Promise<CommentFields[]> {
  let r: Record<string, unknown>;
  try {
    r = await graph(o, "GET", `${mediaId}/comments`, { fields: "id,text,timestamp,username,from", limit: "50" }, false);
  } catch (e) {
    // A removed post (or one that no longer takes comments) is not the account's problem: skip it.
    if (e instanceof PublishError && !e.channelProblem && !e.retryable) return [];
    throw e;
  }
  const out: CommentFields[] = [];
  for (const item of Array.isArray(r.data) ? r.data : []) {
    const c = item as { id?: unknown; text?: unknown; timestamp?: unknown; username?: unknown; from?: { id?: unknown } };
    const id = typeof c.id === "string" ? c.id : "";
    const text = clean(c.text, 2000);
    if (!ID_RE.test(id) || !text) continue;
    if (c.from && String(c.from.id ?? "") === o.userId) continue;
    out.push({
      platform: "instagram", external_id: id, media_id: mediaId, author: clean(c.username, 100) || null, text,
      published_at: typeof c.timestamp === "string" ? c.timestamp : null,
    });
  }
  return out;
}

/** Drops comments the academy already has: listed as known, or older than the newest stored one. */
export function newOnly(comments: CommentFields[], since: string | null | undefined, known: readonly string[]): CommentFields[] {
  const seen = new Set(known);
  const after = since ? Date.parse(since) : NaN;
  return comments.filter((c) => {
    if (seen.has(c.external_id)) return false;
    if (Number.isFinite(after) && c.published_at && Date.parse(c.published_at) < after) return false;
    return true;
  });
}

const timeOf = (c: CommentFields) => (c.published_at ? Date.parse(c.published_at) || 0 : 0);

async function pull(task: { input: Record<string, unknown> }, d: CommunityDeps): Promise<HandlerResult> {
  const t = communityPullInput.parse(task.input);
  const found: CommentFields[] = [];
  const skipped: string[] = [];
  const failed: string[] = [];
  let fetched = 0;

  if (t.youtube.length) {
    if (!d.youtube) skipped.push("youtube");
    else {
      try {
        const yo: YoutubeOptions = { ...d.youtube, fetchImpl: d.fetchImpl };
        const token = await googleAccessToken(yo);
        for (const m of t.youtube) {
          const all = await youtubeComments(m.media_id, token, d.fetchImpl);
          fetched += all.length;
          found.push(...newOnly(all, m.since, m.known));
        }
      } catch (e) {
        failed.push(`youtube: ${(e instanceof Error ? e.message : String(e)).slice(0, 160)}`);
      }
    }
  }
  if (t.instagram.length) {
    if (!d.instagram) skipped.push("instagram");
    else {
      try {
        const io: InstagramOptions = { ...d.instagram, fetchImpl: d.fetchImpl };
        for (const m of t.instagram) {
          const all = await instagramComments(m.media_id, io);
          fetched += all.length;
          found.push(...newOnly(all, m.since, m.known));
        }
      } catch (e) {
        failed.push(`instagram: ${(e instanceof Error ? e.message : String(e)).slice(0, 160)}`);
      }
    }
  }
  // Every platform that had work failed: try the pull again (its attempts are counted).
  const tried = (t.youtube.length && d.youtube ? 1 : 0) + (t.instagram.length && d.instagram ? 1 : 0);
  if (tried > 0 && failed.length === tried) throw new Error(failed.join("; "));

  // Oldest first, so the newest stored comment marks where the next pull starts.
  const picked = found
    .sort((a, b) => timeOf(a) - timeOf(b) || a.external_id.localeCompare(b.external_id))
    .filter((c, i, all) => all.findIndex((x) => x.platform === c.platform && x.external_id === c.external_id) === i)
    .slice(0, MAX_NEW_PER_PULL);
  return {
    output: { fetched, new: picked.length, left_for_next_pull: Math.max(0, found.length - picked.length), skipped, failed },
    handoffs: picked.map((c) => ({
      type: "community.sort", key: `${c.platform}:${c.external_id}`.slice(0, 60), input: { ...c, brand: t.brand },
    })),
  };
}

// ---------------------------------------------------------------------------
// Sorting
// ---------------------------------------------------------------------------

const LINK = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|io|xyz|ru|top|link|info|biz|click|site|online|shop)\b|t\.me\/|wa\.me\/|bit\.ly)/i;
export const SPAM_WORDS = [
  "whatsapp", "telegram", "dm me", "inbox me", "earn money", "make money", "earn from home", "work from home", "crypto",
  "bitcoin", "forex", "trading signal", "investment plan", "follow me", "follow back", "check my", "subscribe to my",
  "promo code", "giveaway", "onlyfans", "click here", "free followers", "sugar daddy",
];
const PHONE = /(\+?\d[\d\s-]{8,}\d)/;

/** Fixed rules first. Spam, and why, or null when the model should decide. */
export function spamRule(text: string): string | null {
  if (LINK.test(text)) return "rule:link";
  const low = text.toLowerCase();
  if (SPAM_WORDS.some((w) => low.includes(w))) return "rule:spam-words";
  if (PHONE.test(text)) return "rule:phone-number";
  return null;
}

export function sortSystem(brand: BrandFields): string {
  return withPersona("community", [
    `You look after the comments on ${brand.academy_name}'s YouTube videos and Instagram posts. The academy teaches`,
    "practical AI to working professionals and students in India.",
    DATA_RULE,
    "Pick exactly one label for the comment:",
    "- question: asks something the academy could answer (courses, how to learn, what a video meant)",
    "- complaint: unhappy with the academy, a video or a course",
    "- praise: thanks or compliments",
    "- spam: ads, scams, self-promotion, nonsense",
    "- other: anything else",
    "For a question or a complaint, write a reply of one to three short sentences (under 300 characters) in this voice:",
    `${brand.voice || "Friendly, clear and practical. No hype."}`,
    "Use only the notes you are given for facts about the academy. If they don't answer it, say the team will help and",
    `invite them to ask on the academy's site${brand.website_url ? ` (${brand.website_url})` : ""}. Never promise prices,`,
    "discounts, dates, jobs, placements or results. Never ask for contact details. No links except the academy's site.",
    "For a complaint, thank them and say the team will look into it; never argue.",
    'Reply with one JSON object and nothing else: {"label": "question|complaint|praise|spam|other", "reply": "..." or null}.',
  ].join("\n"));
}

const REWRITE_SYSTEM = (brand: BrandFields) => withPersona("community", [
  `You rewrite a reply to a comment on ${brand.academy_name}'s YouTube or Instagram so it meets the owner's note.`,
  DATA_RULE,
  `Voice: ${brand.voice || "Friendly, clear and practical. No hype."}`,
  "One to three short sentences, under 300 characters. Never promise prices, discounts, dates, jobs or results.",
  'Reply with one JSON object and nothing else: {"reply": "..."}.',
].join("\n"));

const hostOf = (u: string | null | undefined) => {
  try {
    return u ? new URL(u).host : null;
  } catch {
    return null;
  }
};

/** The reply's checks: the help desk's code checks (links, contact details, money, guarantees) and banned words. */
export function replyChecks(reply: string, brand: BrandFields): string[] {
  const findings = codeChecks(reply, hostOf(brand.website_url)).filter((f) => f !== "The reply is too short.");
  if (reply.trim().length < 5) findings.push("The reply is too short.");
  if (reply.length > 500) findings.push("The reply is longer than 500 characters.");
  const low = reply.toLowerCase();
  const banned = brand.banned_words.map((w) => w.trim()).filter((w) => w && low.includes(w.toLowerCase()));
  if (banned.length) findings.push(`It uses words the brand avoids: ${banned.join(", ")}.`);
  return findings;
}

const NETWORK: Record<CommentPlatform, string> = { youtube: "YouTube", instagram: "Instagram" };
export const handleOf = (author: string | null | undefined) => {
  const a = (author ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
  if (!a) return "a viewer";
  return a.startsWith("@") ? a : `@${a}`;
};

export function replyBrief(t: CommentFields, label: "question" | "complaint", findings: string[]): OwnerBrief {
  const who = handleOf(t.author);
  const said = t.text.length > 160 ? `${t.text.slice(0, 157)}...` : t.text;
  return {
    title: `Reply to ${who} on ${NETWORK[t.platform]}`.slice(0, 120),
    summary: [
      `A ${label} on your ${NETWORK[t.platform]} ${t.platform === "youtube" ? "video" : "post"}: "${said}"`,
      findings.length ? `The reply draft has problems: ${findings.slice(0, 3).join(" ")}` : "The reply draft passed the checks.",
      "Approving posts it once from the academy's account.",
    ].join(" ").slice(0, 600),
    risk: findings.length ? "high" : label === "complaint" ? "medium" : "low",
  };
}

async function sort(task: { input: Record<string, unknown> }, ctx: TaskContext, llm: LlmOptions): Promise<HandlerResult> {
  const t: CommunitySortInput = communitySortInput.parse(task.input);
  const meta = (model: string | null) => ({ prompt: SORT_PROMPT, route: llm.model, model });
  const comment = { platform: t.platform, external_id: t.external_id, media_id: t.media_id, author: t.author ?? null, text: t.text, published_at: t.published_at ?? null };
  const notes = memoryNotes(ctx.memory, "dept:marketing").concat(memoryNotes(ctx.memory, "team")).slice(0, 15);

  let label: CommentLabel;
  let reply: string | null = null;
  let reason: string;
  let model: string | null = null;
  if (t.owner_note && (t.label === "question" || t.label === "complaint")) {
    // Sent back by the superadmin: keep the label, write the reply again with the note.
    const a = await askModel({
      llm, system: REWRITE_SYSTEM(t.brand), schema: rewriteAnswer,
      user: JSON.stringify({ comment: { text: t.text, author: t.author ?? null }, previous_reply: t.draft ?? null, owner_note: t.owner_note, notes }),
    });
    label = t.label;
    reply = a.value.reply;
    reason = "owner-note";
    model = a.model;
  } else {
    const rule = spamRule(t.text);
    if (rule) {
      label = "spam";
      reason = rule;
    } else {
      const a = await askModel({
        llm, system: sortSystem(t.brand), schema: sortAnswer,
        user: JSON.stringify({ comment: { network: NETWORK[t.platform], author: t.author ?? null, text: t.text }, notes }),
      });
      label = a.value.label;
      reply = label === "question" || label === "complaint" ? (a.value.reply ?? null) : null;
      reason = "model";
      model = a.model;
    }
  }

  const output = { label, reason, reply_draft: reply, _meta: meta(model) };
  if (!reply || (label !== "question" && label !== "complaint")) return { output };
  const findings = replyChecks(reply, t.brand);
  const who = handleOf(t.author);
  return {
    output: { ...output, findings },
    handoffs: [{
      type: "community.reply",
      key: `${t.platform}:${t.external_id}`.slice(0, 60),
      input: {
        ...comment, brand: t.brand, label,
        to: `${who} on ${NETWORK[t.platform]}`,
        draft: reply, draft_label: "Reply",
        sections: [
          { label: "They wrote", text: t.text.slice(0, 3000) },
          { label: "On", text: `${NETWORK[t.platform]} ${t.platform === "youtube" ? "video" : "post"} ${t.media_id}` },
          { label: "Checks", text: findings.length ? findings.join(" ") : "All checks passed." },
          ...(t.owner_note ? [{ label: "Your note", text: t.owner_note.slice(0, 3000) }] : []),
        ],
        findings,
        owner_brief: replyBrief(comment, label, findings),
      },
    }],
  };
}

// ---------------------------------------------------------------------------
// Posting an approved reply
// ---------------------------------------------------------------------------

export async function postYoutubeReply(parentId: string, text: string, o: YoutubeOptions): Promise<string> {
  const token = await googleAccessToken(o);
  let res: Response;
  try {
    res = await (o.fetchImpl ?? fetch)("https://www.googleapis.com/youtube/v3/comments?part=snippet", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json; charset=UTF-8" },
      body: JSON.stringify({ snippet: { parentId, textOriginal: text } }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new PublishError("no answer from YouTube while posting the reply; check the comment before trying again", false);
  }
  const j = (await res.json().catch(() => ({}))) as GoogleError & { id?: unknown };
  if (!res.ok) {
    const reason = j.error?.errors?.[0]?.reason ?? "";
    if (res.status === 401) throw new PublishError("YouTube refused the sign-in: make a new refresh token", false, true);
    if (res.status === 403 && /insufficientPermissions|forbidden/i.test(reason)) {
      throw new PublishError("The YouTube sign-in can't post replies: make a new refresh token with the youtube.force-ssl scope", false, true);
    }
    throw new PublishError(`YouTube reply failed (HTTP ${res.status}${reason ? `, ${reason}` : ""})`, false);
  }
  if (typeof j.id !== "string") throw new PublishError("YouTube posted the reply but gave no id; check the comment", false);
  return j.id;
}

export async function postInstagramReply(commentId: string, text: string, o: InstagramOptions): Promise<string> {
  const r = await graph(o, "POST", `${commentId}/replies`, { message: text }, true);
  if (typeof r.id !== "string") throw new PublishError("Instagram posted the reply but gave no id; check the comment", false);
  return r.id;
}

async function post(task: { input: Record<string, unknown> }, d: CommunityDeps): Promise<HandlerResult> {
  const t = communityPostInput.parse(task.input);
  let id: string;
  if (t.platform === "youtube") {
    if (!d.youtube) throw new Error("YouTube is not connected (YT_CLIENT_ID, YT_CLIENT_SECRET, YT_REFRESH_TOKEN)");
    id = await postYoutubeReply(t.external_id, t.reply, { ...d.youtube, fetchImpl: d.fetchImpl });
  } else {
    if (!d.instagram) throw new Error("Instagram is not connected (IG_ACCESS_TOKEN, IG_USER_ID)");
    id = await postInstagramReply(t.external_id, t.reply, { ...d.instagram, fetchImpl: d.fetchImpl });
  }
  return { output: { platform: t.platform, reply_id: id.slice(0, 200) } };
}

export function communityHandler(d: CommunityDeps): Handler {
  return async (task, ctx) => {
    if (task.type === "community.pull") return pull(task, d);
    if (task.type === "community.sort") return sort(task, ctx, d.llm);
    if (task.type === "community.post") return post(task, d);
    throw new Error(`the Community manager does not work on ${task.type}`);
  };
}
