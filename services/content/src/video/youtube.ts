import { PublishError } from "../brand/networks.js";

/**
 * YouTube Data API v3, resumable upload of a finished video (stage C3).
 * https://developers.google.com/youtube/v3/guides/using_resumable_upload_protocol
 * https://developers.google.com/youtube/v3/docs/videos/insert
 *
 * The flow: refresh-token -> access token; POST the video's details to get an upload session
 * link; PUT the bytes to it. Before sending anything to a session again, ask it how far it got
 * (PUT with "Content-Range: bytes * / size"): a finished upload answers with the video, so a
 * run that stopped after YouTube had the whole file records it instead of uploading a copy.
 * Tokens and session links never reach logs or error messages.
 */
type Fetch = typeof fetch;
export type YoutubeOptions = { clientId: string; clientSecret: string; refreshToken: string; fetchImpl?: Fetch };
export type YoutubeMeta = {
  title: string;
  description: string;
  tags: string[];
  categoryId: string;
  privacy: "public" | "unlisted" | "private";
  synthetic: boolean;
};
export type UploadState = { kind: "done"; videoId: string } | { kind: "partial"; next: number } | { kind: "gone" };

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const UPLOAD_URL = "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status";
export const SESSION_RE = /^https:\/\/(www|youtube)\.googleapis\.com\/upload\/youtube\/v3\/videos\?/;
const VIDEO_ID_RE = /^[A-Za-z0-9_-]{6,20}$/;
const SHORT_TIMEOUT_MS = 30_000;
const UPLOAD_TIMEOUT_MS = 10 * 60_000;

type GoogleError = { error?: string | { code?: number; message?: string; status?: string; errors?: { reason?: string }[] } };

async function send(o: YoutubeOptions, url: string, init: RequestInit, timeoutMs: number, onNetwork: () => PublishError) {
  try {
    return await (o.fetchImpl ?? fetch)(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    throw onNetwork();
  }
}

const reasonOf = (j: GoogleError) =>
  typeof j.error === "object" ? (j.error.errors?.[0]?.reason ?? j.error.status ?? "") : (j.error ?? "");

function youtubeError(status: number, j: GoogleError, what: string): PublishError {
  const reason = reasonOf(j);
  const detail = `YouTube ${what} failed (HTTP ${status}${reason ? `, ${reason}` : ""})`;
  if (status === 401) return new PublishError("YouTube refused the sign-in: make a new refresh token", false, true);
  if (status === 403 && /quota|uploadLimit|rateLimit/i.test(reason)) {
    // Not the video's fault: stop for now, nothing counts against the video.
    return new PublishError("YouTube's daily upload limit is reached; uploads try again later", true, true);
  }
  if (status === 403) return new PublishError(`${detail}: check the channel and the app's permissions`, false, true);
  if (status === 429 || status >= 500) return new PublishError(detail, true);
  const msg = typeof j.error === "object" ? (j.error.message ?? "") : "";
  return new PublishError(`${detail}${msg ? `: ${msg.replace(/https?:\/\/\S+/g, "").slice(0, 160)}` : ""}`, false);
}

/** A short-lived access token from the refresh token. */
export async function googleAccessToken(o: YoutubeOptions): Promise<string> {
  const res = await send(o, TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token", client_id: o.clientId, client_secret: o.clientSecret, refresh_token: o.refreshToken,
    }).toString(),
  }, SHORT_TIMEOUT_MS, () => new PublishError("Google sign-in did not answer", true, true));
  const j = (await res.json().catch(() => ({}))) as GoogleError & { access_token?: unknown };
  if (res.ok && typeof j.access_token === "string") return j.access_token;
  const reason = reasonOf(j);
  if (reason === "invalid_grant") {
    throw new PublishError("The YouTube refresh token expired or was revoked: make a new one", false, true);
  }
  if (reason === "invalid_client" || reason === "unauthorized_client") {
    throw new PublishError("The Google client id or secret is wrong", false, true);
  }
  throw new PublishError(`Google sign-in failed (HTTP ${res.status})`, res.status >= 500, true);
}

/** Opens an upload session. Nothing appears on the channel until bytes arrive. */
export async function startYoutubeUpload(meta: YoutubeMeta, size: number, token: string, o: YoutubeOptions): Promise<string> {
  const res = await send(o, UPLOAD_URL, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json; charset=UTF-8",
      "x-upload-content-length": String(size),
      "x-upload-content-type": "video/mp4",
    },
    body: JSON.stringify({
      snippet: {
        title: meta.title,
        description: meta.description,
        tags: meta.tags,
        categoryId: meta.categoryId,
        defaultLanguage: "en",
        defaultAudioLanguage: "en",
      },
      status: {
        privacyStatus: meta.privacy,
        selfDeclaredMadeForKids: false,
        containsSyntheticMedia: meta.synthetic,
        embeddable: true,
      },
    }),
  }, SHORT_TIMEOUT_MS, () => new PublishError("YouTube did not answer when starting the upload", true));
  if (!res.ok) throw youtubeError(res.status, (await res.json().catch(() => ({}))) as GoogleError, "upload start");
  const location = res.headers.get("location");
  if (!location || !SESSION_RE.test(location)) throw new PublishError("YouTube gave no upload link", true);
  return location;
}

async function readState(res: Response, what: string): Promise<UploadState> {
  if (res.status === 200 || res.status === 201) {
    const j = (await res.json().catch(() => ({}))) as { id?: unknown };
    if (typeof j.id !== "string" || !VIDEO_ID_RE.test(j.id)) {
      throw new PublishError("YouTube finished the upload but gave no video id; check the channel", false);
    }
    return { kind: "done", videoId: j.id };
  }
  if (res.status === 308) {
    const m = /bytes=0-(\d+)/.exec(res.headers.get("range") ?? "");
    return { kind: "partial", next: m ? Number(m[1]) + 1 : 0 };
  }
  if (res.status === 404 || res.status === 410) return { kind: "gone" };
  throw youtubeError(res.status, (await res.json().catch(() => ({}))) as GoogleError, what);
}

/** Asks a session how far it got. Safe to call any number of times. */
export async function youtubeUploadState(uri: string, size: number, token: string, o: YoutubeOptions): Promise<UploadState> {
  if (!SESSION_RE.test(uri)) return { kind: "gone" };
  const res = await send(o, uri, {
    method: "PUT",
    // An empty body: fetch sends Content-Length: 0 itself.
    headers: { authorization: `Bearer ${token}`, "content-range": `bytes */${size}` },
    body: new Uint8Array(0),
  }, SHORT_TIMEOUT_MS, () => new PublishError("YouTube did not answer about the upload", true));
  return readState(res, "upload check");
}

/** Sends the bytes from `from` to the end. A broken connection is retryable: the next run asks first. */
export async function sendYoutubeBytes(uri: string, bytes: Buffer, from: number, token: string, o: YoutubeOptions): Promise<UploadState> {
  if (!SESSION_RE.test(uri)) return { kind: "gone" };
  const size = bytes.length;
  const res = await send(o, uri, {
    method: "PUT",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "video/mp4",
      ...(from > 0 ? { "content-range": `bytes ${from}-${size - 1}/${size}` } : {}),
    },
    body: new Uint8Array(bytes.subarray(from)),
  }, UPLOAD_TIMEOUT_MS, () => new PublishError("the upload was interrupted; it picks up where it stopped next time", true));
  return readState(res, "upload");
}
