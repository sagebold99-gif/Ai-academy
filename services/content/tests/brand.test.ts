import { describe, expect, it, vi } from "vitest";
import type { BrandRepo, DuePost } from "../src/brand/db.js";
import { runBrandDraft, runBrandPublish } from "../src/brand/jobs.js";
import { publishLinkedIn } from "../src/brand/networks.js";
import { buildBrandMessage, finishBody, writeDraft, type BrandProfile } from "../src/brand/writer.js";

const profile: BrandProfile & { auto_approve: boolean } = {
  academy_name: "AI Academy", tagline: null, audience: "Indian learners of AI", voice: "Friendly.", key_messages: [],
  website_url: "https://academy.example.in", linkedin_hashtags: ["AI"], instagram_hashtags: ["AI", "LearnAI"],
  banned_words: ["guaranteed job"], brand_color: "#4F46E5", auto_approve: false,
};
const llm = { baseUrl: "http://llm.test/v1", model: "m", timeoutMs: 5000 };

function fakeRepo(over: Partial<BrandRepo> = {}): BrandRepo & { calls: string[] } {
  const calls: string[] = [];
  const rec = (name: string) => (...args: unknown[]) => {
    calls.push(`${name}:${JSON.stringify(args.slice(0, 3))}`);
    return Promise.resolve(undefined as never);
  };
  return {
    calls,
    profile: async () => profile,
    channels: async () => [],
    openSlots: async () => [],
    nextKind: async () => "fact",
    pickFact: async () => null,
    pickStory: async () => null,
    factById: async () => null,
    storyById: async () => null,
    recentOpenings: async () => [],
    saveDraft: async (...a) => { calls.push(`saveDraft:${a[0]}:${a[2]}`); return "id-1"; },
    redrafts: async () => [],
    saveRedraft: rec("saveRedraft") as BrandRepo["saveRedraft"],
    recordRedraftError: rec("recordRedraftError") as BrandRepo["recordRedraftError"],
    due: async () => [],
    markPublishing: async (id, c) => { calls.push(`markPublishing:${id}:${c}`); return true; },
    markPublished: async (id, e, p) => { calls.push(`markPublished:${id}:${e}:${p}`); },
    markFailed: async (id, e, r) => { calls.push(`markFailed:${id}:${r}:${e}`); return r ? "approved" : "failed"; },
    channelError: async (p, e) => { calls.push(`channelError:${p}:${e}`); },
    notifyReview: async () => 0,
    ...over,
  };
}

const modelReply = (obj: unknown) =>
  vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(obj) } }] }), { status: 200 }));

describe("writer", () => {
  it("adds the link on LinkedIn and the source on news, but no link on Instagram", () => {
    const news = { kind: "news" as const, story: { id: "s", title: "T", summary: "S", outlets: ["OpenAI News", "HN"] } };
    expect(finishBody("linkedin", "Body.", profile, news)).toBe("Body.\n\nSource: OpenAI News, HN\n\nLearn more: https://academy.example.in");
    expect(finishBody("instagram", "Body.", profile, news)).toBe("Body.\n\nSource: OpenAI News, HN");
    const fact = { kind: "fact" as const, fact: { id: 1, kind: "course", title: "C", body: "B", link_url: "https://academy.example.in/c" } };
    expect(finishBody("linkedin", "Body.", profile, fact)).toContain("Learn more: https://academy.example.in/c");
  });

  it("marks feed text as data in the prompt input", () => {
    const msg = JSON.parse(buildBrandMessage({ platform: "instagram", profile, material: { kind: "tip" }, recentOpenings: ["Hi"] }));
    expect(msg.material).toBeNull();
    expect(msg.recent_openings).toEqual(["Hi"]);
  });

  it("retries a draft that uses a banned phrase, then gives up", async () => {
    const fetchImpl = modelReply({ body: "Join now for a guaranteed job in AI!", hashtags: ["AI"], image_headline: "Join now" });
    await expect(writeDraft({ platform: "linkedin", profile, material: { kind: "tip" }, recentOpenings: [] }, { ...llm, fetchImpl }))
      .rejects.toThrow(/avoids/);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it("returns a clean draft with merged hashtags", async () => {
    const fetchImpl = modelReply({ body: "Learning AI? Start with one small project a week.", hashtags: ["#Learning", "bad tag"], image_headline: "One project a week", image_subline: "" });
    const d = await writeDraft({ platform: "instagram", profile, material: { kind: "tip" }, recentOpenings: [] }, { ...llm, fetchImpl });
    expect(d.hashtags).toEqual(["Learning", "AI", "LearnAI"]);
    expect(d.image_subline).toBeNull();
  });
});

describe("drafting job", () => {
  it("fills each open slot, falling back from news to a tip when there is nothing to say", async () => {
    const repo = fakeRepo({
      openSlots: async () => [{ platform: "linkedin", slot_at: new Date(Date.now() + 86_400_000) }],
      nextKind: async () => "news",
    });
    const write = vi.fn(async () => ({ body: "A useful tip.", hashtags: ["AI"], image_headline: "Tip", image_subline: null }));
    const stats = await runBrandDraft({ repo, llm, days: 3, log: () => {}, write });
    expect(stats.drafted).toBe(1);
    expect(repo.calls).toContain("saveDraft:linkedin:tip");
  });

  it("follows an approved weekly plan: skips dropped slots, uses the planned fact and passes the brief", async () => {
    const day = Date.now() + 86_400_000;
    const repo = fakeRepo({
      openSlots: async () => [
        { platform: "linkedin", slot_at: new Date(day) },
        { platform: "instagram", slot_at: new Date(day + 3_600_000) },
      ],
      nextKind: async () => "tip",
      factById: async (id) => ({ id, kind: "course", title: "RAG course", body: "Build retrieval that holds up.", link_url: null }),
      plannedSlot: async (platform) => platform === "linkedin"
        ? { kind: "fact", fact_id: 7, brief: "Mention the cohort", dropped: false }
        : { kind: "tip", fact_id: null, brief: null, dropped: true },
    });
    const write = vi.fn(async (_input: { brief?: string | null; material: { kind: string } }) =>
      ({ body: "A course worth a look.", hashtags: ["AI"], image_headline: "Course", image_subline: null }));
    const stats = await runBrandDraft({ repo, llm, days: 3, log: () => {}, write });
    expect(stats.drafted).toBe(1);
    expect(stats.skipped).toBe(1);
    expect(repo.calls).toEqual(["saveDraft:linkedin:fact"]);
    expect(write.mock.calls[0]![0].brief).toBe("Mention the cohort");
    expect(write.mock.calls[0]![0].material.kind).toBe("fact");
  });

  it("puts the owner's brief into the model input", () => {
    const msg = JSON.parse(buildBrandMessage({ platform: "linkedin", profile, material: { kind: "tip" }, recentOpenings: [], brief: "Mention the cohort" }));
    expect(msg.owner_brief).toBe("Mention the cohort");
  });

  it("warns a week before a token ends and skips drafting without a model", async () => {
    const repo = fakeRepo({
      channels: async () => [{ platform: "instagram", enabled: true, with_image: true, token_expires_on: "2027-01-03", last_error: null }],
    });
    await runBrandDraft({ repo, llm: null, days: 3, log: () => {}, now: () => new Date("2026-12-30T10:00:00Z") });
    expect(repo.calls.some((c) => c.startsWith("channelError:instagram:Access token ends on 2027-01-03"))).toBe(true);
  });
});

const post = (over: Partial<DuePost> = {}): DuePost => ({
  id: "p1", platform: "linkedin", kind: "tip", status: "approved", body: "Hello (world) #1", hashtags: ["AI"],
  image_headline: "Hello", image_subline: null, fact_kind: null, with_image: false, external_container_id: null,
  publish_started_at: null, attempts: 0, ...over,
});

describe("LinkedIn", () => {
  it("posts escaped text and returns the post link", async () => {
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      expect(body.commentary).toBe("Hello \\(world\\) \\#1\n\n#AI");
      expect((init?.headers as Record<string, string>)["linkedin-version"]).toBe("202611");
      return new Response(null, { status: 201, headers: { "x-restli-id": "urn:li:share:7" } });
    });
    const r = await publishLinkedIn(post(), null, { token: "t", author: "urn:li:person:abc", version: "202611", fetchImpl: fetchImpl as typeof fetch });
    expect(r).toEqual({ externalId: "urn:li:share:7", permalink: "https://www.linkedin.com/feed/update/urn%3Ali%3Ashare%3A7/" });
  });

  it("uploads the card first when the image is on", async () => {
    const urls: string[] = [];
    const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      urls.push(`${init?.method} ${String(url)}`);
      if (String(url).includes("initializeUpload")) {
        return Response.json({ value: { uploadUrl: "https://upload.linkedin.test/x", image: "urn:li:image:9" } });
      }
      if (String(url).startsWith("https://upload.")) return new Response(null, { status: 201 });
      expect(JSON.parse(String(init?.body)).content.media.id).toBe("urn:li:image:9");
      return new Response(null, { status: 201, headers: { "x-restli-id": "urn:li:share:8" } });
    });
    await publishLinkedIn(post(), Buffer.from("jpeg"), { token: "t", author: "urn:li:person:abc", version: "202611", fetchImpl: fetchImpl as typeof fetch });
    expect(urls.map((u) => u.split("?")[0])).toEqual([
      "POST https://api.linkedin.com/rest/images", "PUT https://upload.linkedin.test/x", "POST https://api.linkedin.com/rest/posts",
    ]);
  });

  it("an expired token fails the post for good and flags the network", async () => {
    const repo = fakeRepo({ due: async () => [post(), post({ id: "p2" })] });
    const fetchImpl = vi.fn(async () => new Response(null, { status: 401 }));
    await runBrandPublish({
      repo, images: null, instagram: null, log: () => {},
      linkedin: { token: "t", author: "urn:li:person:abc", version: "202611", fetchImpl: fetchImpl as typeof fetch },
    });
    expect(repo.calls).toContain("markFailed:p1:false:LinkedIn token is expired or was revoked: renew it");
    expect(repo.calls.some((c) => c.startsWith("channelError:linkedin"))).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1); // the second post waits instead of failing the same way
  });

  it("no answer while posting is never retried, so nothing posts twice", async () => {
    const repo = fakeRepo({ due: async () => [post()] });
    const fetchImpl = vi.fn(async () => { throw new TypeError("fetch failed"); });
    await runBrandPublish({
      repo, images: null, instagram: null, log: () => {},
      linkedin: { token: "t", author: "urn:li:person:abc", version: "202611", fetchImpl: fetchImpl as typeof fetch },
    });
    expect(repo.calls.find((c) => c.startsWith("markFailed"))).toMatch(/^markFailed:p1:false:no answer/);
  });

  it("a claimed post left without an answer for 15 minutes is failed for a human to check", async () => {
    const repo = fakeRepo({ due: async () => [post({ status: "publishing", publish_started_at: new Date(Date.now() - 20 * 60_000) })] });
    await runBrandPublish({ repo, images: null, instagram: null, linkedin: null, log: () => {} });
    expect(repo.calls.find((c) => c.startsWith("markFailed"))).toMatch(/^markFailed:p1:false:publishing stopped part-way/);
  });
});

describe("Instagram", () => {
  const ig = (handler: (url: string, init?: RequestInit) => Response) =>
    ({ token: "t", userId: "123", version: "v24.0", fetchImpl: vi.fn(async (u: string | URL | Request, i?: RequestInit) => handler(String(u), i)) as unknown as typeof fetch });
  const images = { put: vi.fn(async () => "https://storage.test/signed.jpg"), remove: vi.fn(async () => {}) };

  it("uploads the card, makes a container, publishes it and cleans up", async () => {
    const repo = fakeRepo({ due: async () => [post({ platform: "instagram", with_image: true })] });
    const seen: string[] = [];
    const opts = ig((url, init) => {
      seen.push(url.replace(/\?.*/, ""));
      if (url.endsWith("/123/media")) {
        const form = new URLSearchParams(String(init?.body));
        expect(form.get("image_url")).toBe("https://storage.test/signed.jpg");
        expect(form.get("caption")).toBe("Hello (world) #1\n\n#AI");
        return Response.json({ id: "c1" });
      }
      if (url.includes("/c1?")) return Response.json({ status_code: "FINISHED" });
      if (url.endsWith("/media_publish")) return Response.json({ id: "m1" });
      return Response.json({ permalink: "https://www.instagram.com/p/abc/" });
    });
    const stats = await runBrandPublish({ repo, images, instagram: opts, linkedin: null, log: () => {}, pollDelayMs: 1 });
    expect(stats.published).toBe(1);
    expect(repo.calls).toContain("markPublishing:p1:c1");
    expect(repo.calls).toContain("markPublished:p1:m1:https://www.instagram.com/p/abc/");
    expect(images.remove).toHaveBeenCalledWith("posts/p1.jpg");
  });

  it("leaves a container that is still processing for the next run", async () => {
    const repo = fakeRepo({ due: async () => [post({ platform: "instagram", status: "publishing", external_container_id: "c2", publish_started_at: new Date() })] });
    const stats = await runBrandPublish({
      repo, images, linkedin: null, log: () => {}, pollDelayMs: 1, instagram: ig(() => Response.json({ status_code: "IN_PROGRESS" })),
    });
    expect(stats.waiting).toBe(1);
    expect(repo.calls.some((c) => c.startsWith("markFailed"))).toBe(false);
  });

  it("an expired container is retried with a new one", async () => {
    const repo = fakeRepo({ due: async () => [post({ platform: "instagram", status: "publishing", external_container_id: "c3", publish_started_at: new Date() })] });
    await runBrandPublish({ repo, images, linkedin: null, log: () => {}, pollDelayMs: 1, instagram: ig(() => Response.json({ status_code: "EXPIRED" })) });
    expect(repo.calls).toContain("markFailed:p1:true:Instagram container expired");
  });

  it("is flagged as not connected when its secrets are missing", async () => {
    const repo = fakeRepo({ due: async () => [post({ platform: "instagram" })] });
    await runBrandPublish({ repo, images: null, instagram: null, linkedin: null, log: () => {} });
    expect(repo.calls).toContain("channelError:instagram:Not connected: set IG_ACCESS_TOKEN and IG_USER_ID");
  });
});
