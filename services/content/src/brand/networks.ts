import { composePost, linkedinCommentary } from "@academy/shared/brand";

/** What a network call ended with. `retryable` = nothing was posted, try again later. */
export class PublishError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
    /** The token or account is the problem: the network is flagged on the admin page. */
    readonly channelProblem = false,
  ) {
    super(message);
  }
}

export type PostText = { body: string; hashtags: string[]; image_headline: string | null };
export type Published = { externalId: string; permalink: string | null };
type Fetch = typeof fetch;

const TIMEOUT_MS = 30_000;

/** Network failures before a response arrive here. For a create call the outcome is unknown. */
async function call(doFetch: Fetch, url: string, init: RequestInit, createsPost: boolean): Promise<Response> {
  try {
    return await doFetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    if (createsPost) {
      // Don't retry: the post may have gone out. A human checks the account first.
      throw new PublishError("no answer from the network while posting; check the account before approving it again", false);
    }
    throw new PublishError("network did not answer", true);
  }
}

// ---------------------------------------------------------------------------
// LinkedIn: Posts API, plus the Images API when the card is attached.
// https://learn.microsoft.com/linkedin/marketing/community-management/shares/posts-api
// ---------------------------------------------------------------------------
export type LinkedInOptions = { token: string; author: string; version: string; fetchImpl?: Fetch };

function linkedinError(status: number, what: string): PublishError {
  if (status === 401) return new PublishError("LinkedIn token is expired or was revoked: renew it", false, true);
  if (status === 403) return new PublishError(`LinkedIn refused ${what} (HTTP 403): check the app's permissions and the author`, false, true);
  if (status === 426) return new PublishError("LinkedIn API version retired: update LINKEDIN_API_VERSION", false, true);
  if (status === 429 || status >= 500) return new PublishError(`LinkedIn ${what} answered HTTP ${status}`, true);
  return new PublishError(`LinkedIn ${what} answered HTTP ${status}`, false);
}

export async function publishLinkedIn(post: PostText, jpeg: Buffer | null, o: LinkedInOptions): Promise<Published> {
  const doFetch = o.fetchImpl ?? fetch;
  const headers = {
    authorization: `Bearer ${o.token}`,
    "linkedin-version": o.version,
    "x-restli-protocol-version": "2.0.0",
    "content-type": "application/json",
  };

  let imageUrn: string | null = null;
  if (jpeg) {
    const init = await call(doFetch, "https://api.linkedin.com/rest/images?action=initializeUpload", {
      method: "POST", headers, body: JSON.stringify({ initializeUploadRequest: { owner: o.author } }),
    }, false);
    if (!init.ok) throw linkedinError(init.status, "image upload");
    const v = ((await init.json()) as { value?: { uploadUrl?: string; image?: string } }).value;
    if (!v?.uploadUrl?.startsWith("https://") || !v.image) throw new PublishError("LinkedIn gave no image upload link", true);
    const put = await call(doFetch, v.uploadUrl, {
      method: "PUT", headers: { authorization: `Bearer ${o.token}`, "content-type": "image/jpeg" }, body: new Uint8Array(jpeg),
    }, false);
    if (!put.ok) throw linkedinError(put.status, "image upload");
    imageUrn = v.image;
  }

  const res = await call(doFetch, "https://api.linkedin.com/rest/posts", {
    method: "POST",
    headers,
    body: JSON.stringify({
      author: o.author,
      commentary: linkedinCommentary(post.body, post.hashtags),
      visibility: "PUBLIC",
      distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
      ...(imageUrn ? { content: { media: { id: imageUrn, altText: (post.image_headline ?? "").slice(0, 300) } } } : {}),
      lifecycleState: "PUBLISHED",
      isReshareDisabledByAuthor: false,
    }),
  }, true);
  if (res.status !== 201) throw linkedinError(res.status, "post");
  const urn = res.headers.get("x-restli-id");
  if (!urn) return { externalId: "unknown", permalink: null };
  return { externalId: urn, permalink: `https://www.linkedin.com/feed/update/${encodeURIComponent(urn)}/` };
}

// ---------------------------------------------------------------------------
// Instagram: API with Instagram Login (graph.instagram.com), single image post.
// https://developers.facebook.com/documentation/instagram-platform/content-publishing
// ---------------------------------------------------------------------------
export type InstagramOptions = { token: string; userId: string; version: string; fetchImpl?: Fetch };
export type ContainerStatus = "IN_PROGRESS" | "FINISHED" | "PUBLISHED" | "ERROR" | "EXPIRED";

type GraphError = { error?: { code?: number; error_subcode?: number; message?: string } };

export async function graph(o: InstagramOptions, method: "GET" | "POST", path: string, params: Record<string, string>, createsPost: boolean) {
  const doFetch = o.fetchImpl ?? fetch;
  const base = `https://graph.instagram.com/${o.version}/${path}`;
  const qs = new URLSearchParams(params).toString();
  const res = await call(doFetch, method === "GET" ? `${base}${qs ? `?${qs}` : ""}` : base, {
    method,
    headers: { authorization: `Bearer ${o.token}`, ...(method === "POST" ? { "content-type": "application/x-www-form-urlencoded" } : {}) },
    ...(method === "POST" ? { body: qs } : {}),
  }, createsPost);
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown> & GraphError;
  if (!res.ok || json.error) {
    const code = json.error?.code;
    // Meta's messages name the problem, never the token; still cut them short.
    const detail = `Instagram ${path.split("/").pop()} failed (HTTP ${res.status}${code ? `, code ${code}` : ""})`;
    if (code === 190 || res.status === 401) throw new PublishError("Instagram token is expired or was revoked: renew it", false, true);
    if (code === 10 || code === 200) throw new PublishError(`${detail}: missing permission`, false, true);
    if (code === 4 || code === 17 || code === 32 || code === 613 || code === 9 || res.status === 429 || res.status >= 500) {
      throw new PublishError(detail, true);
    }
    throw new PublishError(`${detail}: ${(json.error?.message ?? "").slice(0, 160)}`, false);
  }
  return json;
}

export function instagramCaption(post: PostText): string {
  return composePost("instagram", post.body, post.hashtags);
}

export async function createInstagramContainer(post: PostText, imageUrl: string, o: InstagramOptions): Promise<string> {
  const r = await graph(o, "POST", `${o.userId}/media`, {
    image_url: imageUrl,
    caption: instagramCaption(post),
    ...(post.image_headline ? { alt_text: post.image_headline } : {}),
  }, false);
  if (typeof r.id !== "string") throw new PublishError("Instagram gave no container id", true);
  return r.id;
}

export async function instagramContainerStatus(containerId: string, o: InstagramOptions): Promise<ContainerStatus> {
  const r = await graph(o, "GET", containerId, { fields: "status_code" }, false);
  const s = r.status_code;
  return s === "FINISHED" || s === "PUBLISHED" || s === "ERROR" || s === "EXPIRED" ? s : "IN_PROGRESS";
}

export async function publishInstagramContainer(containerId: string, o: InstagramOptions): Promise<Published> {
  const r = await graph(o, "POST", `${o.userId}/media_publish`, { creation_id: containerId }, true);
  if (typeof r.id !== "string") throw new PublishError("Instagram gave no media id; check the account", false);
  let permalink: string | null = null;
  try {
    const m = await graph(o, "GET", r.id, { fields: "permalink" }, false);
    if (typeof m.permalink === "string" && m.permalink.startsWith("https://")) permalink = m.permalink;
  } catch {
    // The post is live; a missing link is not worth failing over.
  }
  return { externalId: r.id, permalink };
}

/**
 * A Reel container (stage C2). Instagram fetches the video and cover from these links, so they
 * must be reachable without a sign-in while it processes (signed links that expire later).
 * https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media
 */
export async function createInstagramReelContainer(
  r: { caption: string; videoUrl: string; coverUrl: string | null; trial?: "MANUAL" | "SS_PERFORMANCE" | null },
  o: InstagramOptions,
): Promise<string> {
  const res = await graph(o, "POST", `${o.userId}/media`, {
    media_type: "REELS",
    video_url: r.videoUrl,
    caption: r.caption,
    // Stage C4: a trial Reel is shown to non-followers first; it isn't shared to the feed at posting time.
    ...(r.trial ? { trial_params: JSON.stringify({ graduation_strategy: r.trial }) } : { share_to_feed: "true" }),
    ...(r.coverUrl ? { cover_url: r.coverUrl } : {}),
  }, false);
  if (typeof res.id !== "string") throw new PublishError("Instagram gave no container id", true);
  return res.id;
}
