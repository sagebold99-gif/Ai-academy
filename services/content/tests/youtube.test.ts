import { describe, expect, it } from "vitest";
import type { DueYoutube, YoutubeRepo } from "../src/video/db.js";
import { runYoutubePublish } from "../src/video/jobs.js";
import type { VideoStore } from "../src/video/storage.js";
import { googleAccessToken, sendYoutubeBytes, startYoutubeUpload, youtubeUploadState } from "../src/video/youtube.js";

const SESSION = "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=sess1";
const BYTES = Buffer.alloc(1000, 1);

type Call = { url: string; method: string; headers: Record<string, string>; body?: string; size?: number };
type Reply = { status: number; json?: unknown; headers?: Record<string, string> };

/** A fake Google: answers in order and records what was sent. */
function fakeGoogle(replies: Reply[]) {
  const calls: Call[] = [];
  const fetchImpl = (async (url: string | URL, init?: RequestInit) => {
    const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
    const body = init?.body;
    calls.push({
      url: String(url), method: init?.method ?? "GET", headers,
      body: typeof body === "string" ? body : undefined,
      size: body instanceof Uint8Array ? body.length : undefined,
    });
    const r = replies.shift();
    if (!r) throw new Error("no more replies");
    return new Response(r.json === undefined ? null : JSON.stringify(r.json), { status: r.status, headers: r.headers });
  }) as typeof fetch;
  return { calls, opts: { clientId: "1-a.apps.googleusercontent.com", clientSecret: "s", refreshToken: "r", fetchImpl } };
}

const token: Reply = { status: 200, json: { access_token: "at", expires_in: 3600 } };

function due(over: Partial<DueYoutube> = {}): DueYoutube {
  return {
    id: "v1", status: "approved", yt_status: null, upload_uri: null, attempts: 0, started_at: null,
    title: "Open model tops a test", description: "Body.\n\nVoice: AI-generated.", hashtags: ["AI", "AINews"],
    headline: "Open model tops a test", caption: "Caption", video_path: "videos/11111111-1111-1111-1111-111111111111/video.mp4",
    size_bytes: 1000, privacy: "public", category: "28", synthetic: true, ...over,
  };
}
function fakeRepo(list: DueYoutube[]): YoutubeRepo & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    link: async () => null,
    saveText: async () => {},
    due: async () => list,
    begin: async (id, uri) => { calls.push(`begin:${id}:${uri ? "new" : "keep"}`); return true; },
    posted: async (id, y) => { calls.push(`posted:${id}:${y}`); },
    failed: async (id, e, r) => { calls.push(`failed:${id}:${r}:${e}`); return r ? "pending" : "failed"; },
    channelError: async (e) => { calls.push(`channelError:${e}`); },
  };
}
const store: VideoStore = {
  put: async () => {}, signedUrl: async () => "", remove: async () => {}, get: async () => BYTES,
};
const videos = { brand: async () => ({ academy_name: "AI Academy", brand_color: "#4F46E5", website_url: null, banned_words: ["guaranteed job"] }) };

describe("YouTube client", () => {
  it("turns a revoked refresh token into a connection problem", async () => {
    const g = fakeGoogle([{ status: 400, json: { error: "invalid_grant" } }]);
    await expect(googleAccessToken(g.opts)).rejects.toMatchObject({ channelProblem: true, message: expect.stringMatching(/refresh token/) });
  });

  it("starts a resumable upload with the Shorts details and keeps only a Google session link", async () => {
    const g = fakeGoogle([{ status: 200, headers: { location: SESSION } }]);
    const uri = await startYoutubeUpload({
      title: "T", description: "D", tags: ["AI"], categoryId: "28", privacy: "public", synthetic: true,
    }, 1000, "at", g.opts);
    expect(uri).toBe(SESSION);
    const c = g.calls[0];
    expect(c.url).toMatch(/^https:\/\/www\.googleapis\.com\/upload\/youtube\/v3\/videos\?uploadType=resumable&part=snippet,status$/);
    expect(c.headers["x-upload-content-length"]).toBe("1000");
    const body = JSON.parse(c.body!);
    expect(body.status).toEqual({ privacyStatus: "public", selfDeclaredMadeForKids: false, containsSyntheticMedia: true, embeddable: true });
    expect(body.snippet).toMatchObject({ title: "T", categoryId: "28", tags: ["AI"] });

    const bad = fakeGoogle([{ status: 200, headers: { location: "https://evil.example/upload" } }]);
    await expect(startYoutubeUpload({ title: "T", description: "", tags: [], categoryId: "28", privacy: "public", synthetic: false },
      10, "at", bad.opts)).rejects.toThrow(/no upload link/);
  });

  it("reads how far an upload got", async () => {
    const g = fakeGoogle([
      { status: 308, headers: { range: "bytes=0-499" } },
      { status: 308 },
      { status: 200, json: { id: "abcDEF12345" } },
      { status: 404 },
    ]);
    expect(await youtubeUploadState(SESSION, 1000, "at", g.opts)).toEqual({ kind: "partial", next: 500 });
    expect(await youtubeUploadState(SESSION, 1000, "at", g.opts)).toEqual({ kind: "partial", next: 0 });
    expect(await youtubeUploadState(SESSION, 1000, "at", g.opts)).toEqual({ kind: "done", videoId: "abcDEF12345" });
    expect(await youtubeUploadState(SESSION, 1000, "at", g.opts)).toEqual({ kind: "gone" });
    expect(g.calls[0].headers["content-range"]).toBe("bytes */1000");
  });

  it("sends only the missing bytes when resuming", async () => {
    const g = fakeGoogle([{ status: 201, json: { id: "abcDEF12345" } }]);
    expect(await sendYoutubeBytes(SESSION, BYTES, 500, "at", g.opts)).toEqual({ kind: "done", videoId: "abcDEF12345" });
    expect(g.calls[0].headers["content-range"]).toBe("bytes 500-999/1000");
    expect(g.calls[0].size).toBe(500);
  });

  it("treats the daily upload limit as a pause, not a broken video", async () => {
    const g = fakeGoogle([{ status: 403, json: { error: { code: 403, errors: [{ reason: "quotaExceeded" }] } } }]);
    await expect(startYoutubeUpload({ title: "T", description: "", tags: [], categoryId: "28", privacy: "public", synthetic: false },
      10, "at", g.opts)).rejects.toMatchObject({ retryable: true, channelProblem: true });
  });
});

describe("YouTube publish job", () => {
  it("uploads a due video and records its id", async () => {
    const g = fakeGoogle([token, { status: 200, headers: { location: SESSION } }, { status: 201, json: { id: "abcDEF12345" } }]);
    const repo = fakeRepo([due()]);
    const stats = await runYoutubePublish({ repo, videos, youtube: g.opts, store, log: () => {} });
    expect(stats.posted).toBe(1);
    expect(repo.calls).toEqual(["begin:v1:new", "posted:v1:abcDEF12345"]);
    expect(g.calls[2].method).toBe("PUT");
    expect(g.calls[2].size).toBe(1000);
  });

  it("never uploads twice: a finished upload found on resume is just recorded", async () => {
    const g = fakeGoogle([token, { status: 200, json: { id: "abcDEF12345" } }]);
    const repo = fakeRepo([due({ yt_status: "uploading", upload_uri: SESSION, started_at: new Date() })]);
    await runYoutubePublish({ repo, videos, youtube: g.opts, store, log: () => {} });
    expect(repo.calls).toEqual(["posted:v1:abcDEF12345"]);
    expect(g.calls).toHaveLength(2);
  });

  it("resumes a part-done upload from where it stopped", async () => {
    const g = fakeGoogle([token, { status: 308, headers: { range: "bytes=0-599" } }, { status: 200, json: { id: "abcDEF12345" } }]);
    const repo = fakeRepo([due({ yt_status: "uploading", upload_uri: SESSION, started_at: new Date() })]);
    await runYoutubePublish({ repo, videos, youtube: g.opts, store, log: () => {} });
    expect(repo.calls).toEqual(["begin:v1:keep", "posted:v1:abcDEF12345"]);
    expect(g.calls[2].size).toBe(400);
  });

  it("starts over when a recent session is gone, but stops for a human when an old one is", async () => {
    const g = fakeGoogle([token, { status: 404 }, { status: 200, headers: { location: SESSION } }, { status: 201, json: { id: "abcDEF12345" } }]);
    const repo = fakeRepo([due({ yt_status: "uploading", upload_uri: SESSION, started_at: new Date() })]);
    await runYoutubePublish({ repo, videos, youtube: g.opts, store, log: () => {} });
    expect(repo.calls).toEqual(["begin:v1:new", "posted:v1:abcDEF12345"]);

    const old = fakeGoogle([token, { status: 404 }]);
    const repo2 = fakeRepo([due({ yt_status: "uploading", upload_uri: SESSION, started_at: new Date(Date.now() - 8 * 86_400_000) })]);
    await runYoutubePublish({ repo: repo2, videos, youtube: old.opts, store, log: () => {} });
    expect(repo2.calls[0]).toMatch(/^failed:v1:false:the earlier upload link expired/);
  });

  it("checks the text against the brand's banned words before uploading", async () => {
    const g = fakeGoogle([token]);
    const repo = fakeRepo([due({ description: "Get a guaranteed job in AI." })]);
    await runYoutubePublish({ repo, videos, youtube: g.opts, store, log: () => {} });
    expect(repo.calls[0]).toMatch(/^failed:v1:false:Uses words the brand avoids: guaranteed job/);
    expect(g.calls).toHaveLength(1);
  });

  it("stops at a connection problem without counting it against the video", async () => {
    const g = fakeGoogle([token, { status: 403, json: { error: { errors: [{ reason: "uploadLimitExceeded" }] } } }]);
    const repo = fakeRepo([due(), due({ id: "v2" })]);
    const stats = await runYoutubePublish({ repo, videos, youtube: g.opts, store, log: () => {} });
    expect(repo.calls).toEqual(["channelError:YouTube's daily upload limit is reached; uploads try again later"]);
    expect(stats.skipped).toBe(2);
  });

  it("a broken connection mid-upload is retried next run", async () => {
    const g = fakeGoogle([token, { status: 200, headers: { location: SESSION } }]);
    const repo = fakeRepo([due()]);
    await runYoutubePublish({ repo, videos, youtube: g.opts, store, log: () => {} });
    expect(repo.calls).toEqual(["begin:v1:new", expect.stringMatching(/^failed:v1:true:the upload was interrupted/)]);
  });

  it("says what is missing when YouTube isn't connected", async () => {
    const repo = fakeRepo([due()]);
    const stats = await runYoutubePublish({ repo, videos, youtube: null, store, log: () => {} });
    expect(stats.skipped).toBe(1);
    expect(repo.calls).toEqual(["channelError:Not connected: set YT_CLIENT_ID, YT_CLIENT_SECRET and YT_REFRESH_TOKEN"]);
  });
});
