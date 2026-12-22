import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createInstagramReelContainer } from "../src/brand/networks.js";
import type { DueVideo, RenderJob, VideoRepo } from "../src/video/db.js";
import { cardDurations, checkVideo, concatList, renderArgs, type Probe } from "../src/video/ffmpeg.js";
import { runVideoCleanup, runVideoPublish, runVideoRender } from "../src/video/jobs.js";
import { makePlan, planWithoutModel, spokenCta, VIDEO_SYSTEM_PROMPT } from "../src/video/plan.js";
import { slidesFor } from "../src/video/render.js";
import type { VideoStore } from "../src/video/storage.js";
import { assTime, buildAss, groupWords } from "../src/video/subtitles.js";

const story = {
  title: "Open model tops a coding benchmark",
  summary: "A new open model scored highest on a coding test. Developers can download it today.",
  script:
    "A free AI model just beat paid ones at writing code. The model is open, so anyone can download it. " +
    "It scored highest on a well known coding test. Its makers say it runs on a single graphics card. " +
    "Smaller teams can now try strong coding help without big bills. That matters if you are learning to build with AI.",
  outlets: ["Hugging Face", "OpenAI News"],
};
const CTA = "Learn this at AI Academy. Link in bio.";
const tools = { python: "python3", narrateScript: "n.py", modelDir: "m", whisperModel: "base.en", ffmpeg: "ffmpeg", ffprobe: "ffprobe" };

describe("plan", () => {
  it("splits the C1 script over a hook, three cards and a closing line without a model", () => {
    const p = planWithoutModel(story, CTA);
    expect(p.segments).toHaveLength(5);
    expect(p.segments[0]).toBe("A free AI model just beat paid ones at writing code.");
    expect(p.points).toHaveLength(3);
    expect(p.points.every((x) => x.length <= 110)).toBe(true);
    expect(p.segments[4]).toBe("Learn this at AI Academy.");
    expect(p.headline).toBe("Open model tops a coding benchmark");
  });

  it("says the call to action without 'link in bio'", () => {
    expect(spokenCta("Learn this at AI Academy. Link in bio.")).toBe("Learn this at AI Academy.");
    expect(spokenCta("Link in bio")).toBe("Link in bio");
  });

  it("uses the model's plan when it passes the checks", async () => {
    const reply = {
      headline: "Open model beats paid ones at code",
      hook: "A free model just beat paid ones at writing code.",
      points: [
        { card: "It is open: anyone can download it", say: "The model is open, so anyone can download it and run it on their own computer today." },
        { card: "Top score on a well-known coding test", say: "It scored highest on a well known coding test that many labs use to compare models." },
        { card: "Runs on one graphics card", say: "Its makers say it runs on a single graphics card, which keeps costs low for small teams." },
      ],
      why: "If you are learning to build with AI, strong free tools mean you can practise more.",
      caption: "A free model just topped a coding test.\nHere is what that means for learners.",
    };
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply) } }] })));
    const p = await makePlan(story, CTA, { baseUrl: "http://llm.test/v1", model: "llama3.2:3b", timeoutMs: 1000, fetchImpl: fetchImpl as typeof fetch });
    expect(p.model).toBe("llama3.2:3b");
    expect(p.segments).toHaveLength(5);
    expect(p.segments[4]).toContain("Learn this at AI Academy.");
    const body = JSON.parse((fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1].body as string) as { messages: { content: string }[] };
    expect(body.messages[0]!.content).toBe(VIDEO_SYSTEM_PROMPT);
  });

  it("falls back to the plain plan when the model's answer fails the checks", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: '{"headline":"x"}' } }] })));
    const p = await makePlan(story, CTA, { baseUrl: "http://llm.test/v1", model: "m", timeoutMs: 1000, fetchImpl: fetchImpl as typeof fetch });
    expect(p.model).toBeNull();
    expect(p.note).toMatch(/failed checks/);
    expect(p.segments).toHaveLength(5);
  });

  it("makes a title card, three point cards and an end card", () => {
    const slides = slidesFor(planWithoutModel(story, CTA), "AI news", CTA);
    expect(slides.map((s) => s.kind)).toEqual(["title", "point", "point", "point", "end"]);
  });
});

describe("captions", () => {
  const words = ["A", "free", "AI", "model", "just", "beat", "paid", "ones.", "Here", "is", "why."].map((w, i) => ({ word: w, start: i * 0.4, end: i * 0.4 + 0.35 }));

  it("groups up to three words and breaks at sentence ends", () => {
    const g = groupWords(words).map((x) => x.map((w) => w.word).join(" "));
    expect(g).toEqual(["A free AI", "model just beat", "paid ones.", "Here is why."]);
  });

  it("writes ASS times", () => {
    expect(assTime(0)).toBe("0:00:00.00");
    expect(assTime(65.237)).toBe("0:01:05.24");
  });

  it("highlights the spoken word and keeps braces out of the text", () => {
    const ass = buildAss([{ word: "{\\evil}", start: 0, end: 0.5 }, { word: "ok", start: 0.5, end: 1 }]);
    expect(ass).toContain("PlayResY: 1920");
    expect(ass).not.toContain("{\\evil}");
    expect(ass.match(/^Dialogue:/gm)).toHaveLength(2);
    expect(ass).toContain("{\\c&H15CCFA&}ok{\\c&HFFFFFF&}");
  });
});

describe("ffmpeg", () => {
  it("changes cards in the pauses and runs the last card to the end", () => {
    const d = cardDurations([{ start: 0, end: 2 }, { start: 2.4, end: 6 }, { start: 6.4, end: 9 }], 10);
    expect(d).toEqual([2.2, 4, 3.8]);
    expect(d.reduce((a, b) => a + b, 0)).toBeCloseTo(10);
  });

  it("lists every card with its duration and repeats the last", () => {
    const list = concatList(["/t/a.png", "/t/it's.png"], [1.5, 2]);
    expect(list).toContain("file '/t/a.png'\nduration 1.500");
    expect(list.trim().endsWith("file '/t/it'\\''s.png'")).toBe(true);
  });

  it("encodes inside the Reels spec", () => {
    const args = renderArgs({ list: "l.txt", audio: "v.wav", ass: "/tmp/x/c.ass", out: "o.mp4", duration: 41.5 }).join(" ");
    for (const flag of ["-c:v libx264", "-profile:v high", "-pix_fmt yuv420p", "-r 30", "+cgop", "-c:a aac", "-b:a 128k", "-ar 48000", "+faststart", "-use_editlist 0"]) {
      expect(args).toContain(flag);
    }
    expect(args).toContain("subtitles=filename='/tmp/x/c.ass'");
  });

  const good: Probe = {
    streams: [
      { codec_type: "video", codec_name: "h264", width: 1080, height: 1920, pix_fmt: "yuv420p", r_frame_rate: "30/1", field_order: "progressive" },
      { codec_type: "audio", codec_name: "aac", sample_rate: "48000", channels: 2 },
    ],
    format: { format_name: "mov,mp4,m4a,3gp,3g2,mj2", duration: "41.5", size: "6000000", bit_rate: "1200000" },
  };
  const head = Buffer.from("....ftypisom....moov........mdat");

  it("passes a file that meets the spec", () => {
    expect(checkVideo(good, head, -20)).toEqual([]);
  });

  it("names every problem", () => {
    const bad: Probe = {
      streams: [{ codec_type: "video", codec_name: "hevc", width: 720, height: 1280, pix_fmt: "yuv444p", r_frame_rate: "15/1" }],
      format: { format_name: "matroska", duration: "5", size: String(60 * 1024 * 1024), bit_rate: "30000000" },
    };
    const problems = checkVideo(bad, Buffer.from("....mdat....moov"), -90);
    expect(problems).toEqual(expect.arrayContaining([
      "not an MP4 file", "video codec is hevc, not H.264", "size is 720x1280, not 1080x1920", "pixel format is yuv444p, not 4:2:0",
      "frame rate 15.00 is outside 23 to 60", "no audio track", "length 5.0 s is outside 10 to 90 s", "file is 60.0 MB, over 45 MB",
      "bit rate is over 25 Mbps", "moov atom is not at the front of the file", "the voice-over is silent",
    ]));
  });
});

// ---------------------------------------------------------------------------
function fakeRepo(over: Partial<VideoRepo> = {}): VideoRepo & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    queuePicked: async () => 0,
    claimRender: async () => [],
    saveRender: async (id, r) => { calls.push(`saveRender:${id}:${r.video_path}:${r.model}`); },
    renderFailed: async (id, e) => { calls.push(`renderFailed:${id}:${e}`); return "queued"; },
    notifyReview: async () => 1,
    brand: async () => ({ academy_name: "AI Academy", brand_color: "#4F46E5", website_url: null, banned_words: ["guaranteed job"] }),
    due: async () => [],
    markPublishing: async (id, c) => { calls.push(`markPublishing:${id}:${c}`); return true; },
    markPublished: async (id, e, p) => { calls.push(`markPublished:${id}:${e}:${p}`); },
    markFailed: async (id, e, r) => { calls.push(`markFailed:${id}:${r}:${e}`); return r ? "approved" : "failed"; },
    channelError: async (e) => { calls.push(`channelError:${e}`); },
    filesToRemove: async () => [],
    filesRemoved: async (id) => { calls.push(`filesRemoved:${id}`); },
    ...over,
  };
}
function fakeStore(): VideoStore & { puts: string[]; removed: string[] } {
  const puts: string[] = [];
  const removed: string[] = [];
  return {
    puts, removed,
    put: async (p) => { puts.push(p); },
    signedUrl: async (p) => `https://store.test/${p}?token=abc`,
    remove: async (ps) => { removed.push(...ps); },
    get: async () => Buffer.from("mp4"),
  };
}
const job = (over: Partial<RenderJob> = {}): RenderJob => ({
  id: "11111111-1111-1111-1111-111111111111", story_id: "s1", title: story.title, summary: story.summary, script: story.script,
  source_urls: [], outlets: story.outlets, language: "en", voice: "af_heart", speed: 1, cta: CTA, hashtags: ["AI", "AINews"], attempt: 1, ...over,
});

describe("render job", () => {
  it("makes, uploads and saves a video for review", async () => {
    const repo = fakeRepo({ claimRender: async () => [job()] });
    const store = fakeStore();
    const render = vi.fn(async () => ({ video: Buffer.alloc(2048), cover: Buffer.alloc(10), duration: 41.2, words: 110 }));
    const stats = await runVideoRender({ repo, store, llm: null, tools, limit: 2, log: () => {}, render });
    expect(stats).toEqual({ queued: 0, rendered: 1, failed: 0 });
    expect(store.puts).toEqual(["videos/11111111-1111-1111-1111-111111111111/video.mp4", "videos/11111111-1111-1111-1111-111111111111/cover.jpg"]);
    expect(repo.calls).toContain("saveRender:11111111-1111-1111-1111-111111111111:videos/11111111-1111-1111-1111-111111111111/video.mp4:plain-script");
    const input = (render.mock.calls[0] as unknown as [{ voice: string; label: string }])[0];
    expect(input.voice).toBe("af_heart");
  });

  it("animates a research story from its stored plan instead of writing a news plan", async () => {
    const sample = JSON.parse(readFileSync(join(__dirname, "..", "research-samples", "rag-2612.02851.json"), "utf8"));
    const repo = fakeRepo({ claimRender: async () => [job({ story_id: "rs1" })] });
    const store = fakeStore();
    const render = vi.fn(async () => ({ video: Buffer.alloc(1), cover: Buffer.alloc(1), duration: 1, words: 1 }));
    const renderResearch = vi.fn(async () => ({ video: Buffer.alloc(4096), cover: Buffer.alloc(10), duration: 66.9, frames: 2007 }));
    const research = vi.fn(async (id: string) => (id === "rs1" ? { paper: sample.paper, plan: sample.plan, topicLabel: "RAG and retrieval" } : null));
    const stats = await runVideoRender({ repo, store, llm: null, tools, limit: 2, log: () => {}, render, research, renderResearch });
    expect(stats.rendered).toBe(1);
    expect(render).not.toHaveBeenCalled();
    expect((renderResearch.mock.calls[0] as unknown as [unknown, unknown, { topicLabel: string }])[2].topicLabel).toBe("RAG and retrieval");
    expect(repo.calls).toContain("saveRender:11111111-1111-1111-1111-111111111111:videos/11111111-1111-1111-1111-111111111111/video.mp4:research-plan");
  });

  it("records a failed render with its reason", async () => {
    const repo = fakeRepo({ claimRender: async () => [job()] });
    const render = vi.fn(async () => { throw new Error("quality check: no audio track"); });
    const stats = await runVideoRender({ repo, store: fakeStore(), llm: null, tools, limit: 2, log: () => {}, render });
    expect(stats.failed).toBe(1);
    expect(repo.calls).toContain("renderFailed:11111111-1111-1111-1111-111111111111:quality check: no audio track");
  });

  it("does nothing without storage", async () => {
    const repo = fakeRepo({ queuePicked: vi.fn(async () => 2) });
    const stats = await runVideoRender({ repo, store: null, llm: null, tools, limit: 2, log: () => {} });
    expect(stats.queued).toBe(0);
    expect(repo.queuePicked).not.toHaveBeenCalled();
  });
});

const due = (over: Partial<DueVideo> = {}): DueVideo => ({
  id: "v1", status: "approved", caption: "A free model topped a coding test.\n\nSources: Hugging Face", hashtags: ["AI"], headline: "h",
  video_path: "videos/v1/video.mp4", cover_path: "videos/v1/cover.jpg", external_container_id: null, publish_started_at: null, attempts: 0, ...over,
});
const ig = (responses: Record<string, unknown>[]) => {
  const fetchImpl = vi.fn(async () => new Response(JSON.stringify(responses.shift() ?? {}), { status: 200 }));
  return { opts: { token: "t", userId: "17841", version: "v24.0", fetchImpl: fetchImpl as unknown as typeof fetch }, fetchImpl };
};

describe("publish job", () => {
  it("posts a due video as a Reel", async () => {
    const repo = fakeRepo({ due: async () => [due()] });
    const { opts, fetchImpl } = ig([{ id: "c1" }, { status_code: "FINISHED" }, { id: "m1" }, { permalink: "https://www.instagram.com/reel/x/" }]);
    const stats = await runVideoPublish({ repo, instagram: opts, store: fakeStore(), log: () => {}, pollDelayMs: 0 });
    expect(stats.published).toBe(1);
    expect(repo.calls).toEqual(["markPublishing:v1:null", "markPublishing:v1:c1", "markPublished:v1:m1:https://www.instagram.com/reel/x/"]);
    const create = (fetchImpl.mock.calls[0] as unknown as [string, RequestInit]);
    const body = new URLSearchParams(String(create[1].body));
    expect(body.get("media_type")).toBe("REELS");
    expect(body.get("video_url")).toBe("https://store.test/videos/v1/video.mp4?token=abc");
    expect(body.get("cover_url")).toBe("https://store.test/videos/v1/cover.jpg?token=abc");
  });

  it("keeps waiting while Instagram processes", async () => {
    const repo = fakeRepo({ due: async () => [due({ status: "publishing", external_container_id: "c1", publish_started_at: new Date() })] });
    const { opts } = ig([{ status_code: "IN_PROGRESS" }, { status_code: "IN_PROGRESS" }]);
    const stats = await runVideoPublish({ repo, instagram: opts, store: fakeStore(), log: () => {}, pollDelayMs: 0, polls: 1 });
    expect(stats.waiting).toBe(1);
    expect(repo.calls).toEqual([]);
  });

  it("retries an expired container", async () => {
    const repo = fakeRepo({ due: async () => [due({ status: "publishing", external_container_id: "c1", publish_started_at: new Date() })] });
    const { opts } = ig([{ status_code: "EXPIRED" }]);
    await runVideoPublish({ repo, instagram: opts, store: fakeStore(), log: () => {}, pollDelayMs: 0 });
    expect(repo.calls).toEqual(["markFailed:v1:true:Instagram container expired"]);
  });

  it("refuses a caption with words the brand avoids", async () => {
    const repo = fakeRepo({ due: async () => [due({ caption: "Join for a guaranteed job in AI." })] });
    const { opts, fetchImpl } = ig([]);
    await runVideoPublish({ repo, instagram: opts, store: fakeStore(), log: () => {}, pollDelayMs: 0 });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(repo.calls[0]).toMatch(/^markFailed:v1:false:caption: Uses words the brand avoids: guaranteed job/);
  });

  it("never posts twice after a run stopped mid-call", async () => {
    const repo = fakeRepo({ due: async () => [due({ status: "publishing", publish_started_at: new Date(Date.now() - 20 * 60_000) })] });
    const { opts, fetchImpl } = ig([]);
    await runVideoPublish({ repo, instagram: opts, store: fakeStore(), log: () => {} });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(repo.calls[0]).toMatch(/^markFailed:v1:false:publishing stopped part-way/);
  });

  it("flags the connection when Instagram isn't set up", async () => {
    const repo = fakeRepo({ due: async () => [due()] });
    const stats = await runVideoPublish({ repo, instagram: null, store: fakeStore(), log: () => {} });
    expect(stats.skipped).toBe(1);
    expect(repo.calls).toEqual(["channelError:Not connected: set IG_ACCESS_TOKEN and IG_USER_ID"]);
  });

  it("stops after an expired token", async () => {
    const repo = fakeRepo({ due: async () => [due({ id: "a" }), due({ id: "b" })] });
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ error: { code: 190 } }), { status: 400 }));
    const stats = await runVideoPublish({ repo, instagram: { token: "t", userId: "1", version: "v24.0", fetchImpl: fetchImpl as unknown as typeof fetch }, store: fakeStore(), log: () => {} });
    expect(stats).toMatchObject({ failed: 1, skipped: 1 });
    expect(repo.calls).toContain("channelError:Instagram token is expired or was revoked: renew it");
  });
});

describe("clean-up job", () => {
  it("removes files and records it", async () => {
    const repo = fakeRepo({ filesToRemove: async () => [{ id: "v1", video_path: "videos/v1/video.mp4", cover_path: null }] });
    const store = fakeStore();
    expect(await runVideoCleanup({ repo, store, log: () => {} })).toBe(1);
    expect(store.removed).toEqual(["videos/v1/video.mp4"]);
    expect(repo.calls).toEqual(["filesRemoved:v1"]);
  });
});

describe("Instagram Reel container", () => {
  it("sends the Reel fields", async () => {
    const { opts, fetchImpl } = ig([{ id: "c9" }]);
    expect(await createInstagramReelContainer({ caption: "Hi", videoUrl: "https://s/v.mp4", coverUrl: null }, opts)).toBe("c9");
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://graph.instagram.com/v24.0/17841/media");
    const body = new URLSearchParams(String(init.body));
    expect(body.get("share_to_feed")).toBe("true");
    expect(body.has("cover_url")).toBe(false);
  });

  it("sends a trial Reel to non-followers first (stage C4)", async () => {
    const { opts, fetchImpl } = ig([{ id: "c9" }]);
    await createInstagramReelContainer({ caption: "Hi", videoUrl: "https://s/v.mp4", coverUrl: null, trial: "SS_PERFORMANCE" }, opts);
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    const body = new URLSearchParams(String(init.body));
    expect(JSON.parse(body.get("trial_params") ?? "{}")).toEqual({ graduation_strategy: "SS_PERFORMANCE" });
    expect(body.has("share_to_feed")).toBe(false);
  });
});
