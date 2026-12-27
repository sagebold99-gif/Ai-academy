import { describe, expect, it } from "vitest";
import type { ImageHost } from "../src/brand/image.js";
import type { LlmOptions } from "../src/llm.js";
import type { ClaimedTask, TaskContext } from "../src/agents/runtime.js";
import type { R4Deps } from "../src/agents/r4.js";
import { marketingAgents } from "../src/agents/marketing/index.js";
import { contrastRatio, designChecks, designerHandler } from "../src/agents/marketing/designer.js";
import { communityHandler, newOnly, replyChecks, spamRule, MAX_NEW_PER_PULL } from "../src/agents/marketing/community.js";
import { daysFor, emailMarketerHandler, newsletterChecks } from "../src/agents/marketing/email-marketer.js";
import { communityReplyInput, emailCampaignInput, type DesignCardInput } from "../src/agents/marketing/contracts.js";

const EMPTY: TaskContext = { chain: [], memory: [] };
const task = (type: string, input: Record<string, unknown>): ClaimedTask => ({ id: 9, type, input, attempts: 1, parent_id: null, root_id: 9 });
const BRAND = { academy_name: "AI Academy", voice: "Friendly and plain.", website_url: "https://ai-academy-prod.vercel.app", banned_words: ["get rich"] };

/** A model endpoint that answers with the given replies in order and records each request. */
function hub(...replies: unknown[]): LlmOptions & { requests: { url: string; body: Record<string, unknown> }[] } {
  const requests: { url: string; body: Record<string, unknown> }[] = [];
  let i = 0;
  const fetchImpl = (async (url: string, init: { body: string }) => {
    requests.push({ url, body: JSON.parse(init.body) });
    const r = replies[Math.min(i++, replies.length - 1)];
    return new Response(JSON.stringify({ model: "groq/llama-3.1-8b", choices: [{ message: { content: typeof r === "string" ? r : JSON.stringify(r) } }] }), { status: 200 });
  }) as unknown as typeof fetch;
  return {
    baseUrl: "https://api.cloudflare.com/client/v4/accounts/acc/ai/v1", model: "hub-fast", apiKey: "cf-token", timeoutMs: 1000,
    gateway: "llm-hub", privateGateway: "llm-hub-private", fetchImpl, requests,
  };
}

type Call = { url: string; method: string; body: string; headers: Record<string, string> };
/** YouTube and Instagram, faked by address. No real network. */
function social(routes: Record<string, (c: Call) => Response>) {
  const calls: Call[] = [];
  const fetchImpl = (async (url: string | URL, init?: RequestInit) => {
    const c = { url: String(url), method: init?.method ?? "GET", body: typeof init?.body === "string" ? init.body : "", headers: (init?.headers ?? {}) as Record<string, string> };
    calls.push(c);
    for (const [k, f] of Object.entries(routes)) if (c.url.includes(k)) return f(c);
    return new Response("{}", { status: 404 });
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}
const json = (j: unknown, status = 200) => new Response(JSON.stringify(j), { status });
const YT = { clientId: "1-a.apps.googleusercontent.com", clientSecret: "s", refreshToken: "r" };
const IG = { token: "ig-token", userId: "1784000000000001", version: "v24.0" };

// ---------------------------------------------------------------------------
describe("Designer", () => {
  const card: DesignCardInput = {
    post_id: "11111111-1111-4111-8111-111111111111", platform: "instagram", kind: "tip", fact_kind: null,
    body: "Run small evals before you scale.", image_headline: "Evals first", image_subline: "Ten questions catch most mistakes.",
    updated_at: "2026-12-24T10:00:00.123456+00:00",
    profile: { academy_name: "AI Academy", brand_color: "#4F46E5", website_url: "https://ai-academy-prod.vercel.app", banned_words: ["get rich"] },
  };

  it("measures contrast as WCAG does", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#4F46E5", "#ffffff")).toBeGreaterThan(3);
    expect(contrastRatio("#FFFF00", "#ffffff")).toBeLessThan(1.2);
  });

  it("passes a good card and flags cut-off text, banned words, low contrast and a missing address", () => {
    expect(designChecks(card)).toEqual([]);
    const bad = designChecks({
      ...card, image_headline: "Get rich: supercalifragilisticexpialidocious containerization observability",
      image_subline: "A very long second line that keeps going and going well past what the card template can hold in three lines",
      profile: { ...card.profile, brand_color: "#FDE68A", website_url: null },
    });
    expect(bad).toHaveLength(5);
    expect(bad.join(" ")).toMatch(/headline is cut off/);
    expect(bad.join(" ")).toMatch(/second line is cut off/);
    expect(bad.join(" ")).toMatch(/get rich/);
    expect(bad.join(" ")).toMatch(/contrast of 1\.\d:1/);
    expect(bad.join(" ")).toMatch(/no web address/);
    expect(designChecks({ ...card, image_headline: null })[0]).toMatch(/no card headline/);
  });

  it("renders the card and uploads it to previews/<post id>.jpg", async () => {
    const put: { path: string; bytes: number }[] = [];
    const images: ImageHost = {
      async put(path, jpeg) {
        put.push({ path, bytes: jpeg.length });
        return "https://x.supabase.co/storage/v1/object/sign/brand-images/previews/a.jpg?token=t";
      },
      async remove() {},
    };
    const r = await designerHandler(images)(task("design.card", card), EMPTY);
    expect(put).toEqual([{ path: `previews/${card.post_id}.jpg`, bytes: expect.any(Number) }]);
    expect(put[0]!.bytes).toBeGreaterThan(1000);
    expect(r.output).toMatchObject({ uploaded: true, preview_path: `previews/${card.post_id}.jpg`, findings: [] });
    expect(r.handoffs).toBeUndefined();
  });

  it("still checks with no image host, and says so", async () => {
    const r = await designerHandler(null)(task("design.card", card), EMPTY);
    expect(r.output).toMatchObject({ uploaded: false, preview_path: null, preview_url: null });
    expect(String(r.output.note)).toMatch(/no preview was uploaded/);
  });
});

// ---------------------------------------------------------------------------
describe("Community manager", () => {
  const ytThreads = (items: { id: string; text: string; at: string; who?: string }[]) => json({
    items: items.map((c) => ({ snippet: { topLevelComment: { id: c.id, snippet: { authorDisplayName: c.who ?? "@viewer", textOriginal: c.text, publishedAt: c.at } } } })),
  });

  it("marks links, spam words and phone numbers as spam by rule", () => {
    expect(spamRule("Earn money fast, DM me")).toBe("rule:spam-words");
    expect(spamRule("see www.spam.example")).toBe("rule:link");
    expect(spamRule("call +91 98765 43210 now")).toBe("rule:phone-number");
    expect(spamRule("Which course covers RAG?")).toBeNull();
  });

  it("keeps only comments after the newest stored one that it doesn't know", () => {
    const c = (id: string, at: string) => ({ platform: "youtube" as const, external_id: id, media_id: "vid000001", author: null, text: "hi", published_at: at });
    const out = newOnly([c("old0001", "2026-12-01T00:00:00Z"), c("known01", "2026-12-21T00:00:00Z"), c("new0001", "2026-12-22T00:00:00Z")],
      "2026-12-20T00:00:00Z", ["known01"]);
    expect(out.map((x) => x.external_id)).toEqual(["new0001"]);
  });

  it("pulls new YouTube and Instagram comments, oldest first, and hands each to the sorter", async () => {
    const net = social({
      "oauth2.googleapis.com/token": () => json({ access_token: "yt-access" }),
      "commentThreads": () => ytThreads([
        { id: "UgxB0000002", text: "Which course covers RAG?", at: "2026-12-22T10:00:00Z", who: "@asha" },
        { id: "UgxA0000001", text: "Seen before", at: "2026-12-21T10:00:00Z" },
      ]),
      "/comments?": () => json({ data: [
        { id: "17900000000000001", text: "Great reel!", timestamp: "2026-12-21T12:00:00+0000", username: "meera", from: { id: "99" } },
        { id: "17900000000000002", text: "Our own reply", timestamp: "2026-12-21T13:00:00+0000", username: "aiacademy", from: { id: IG.userId } },
      ] }),
    });
    const h = communityHandler({ llm: hub(), youtube: YT, instagram: IG, fetchImpl: net.fetchImpl });
    const r = await h(task("community.pull", {
      slot: "2026-12-24T10:00",
      youtube: [{ media_id: "r4mVideo001", since: "2026-12-21T09:00:00Z", known: ["UgxA0000001"] }],
      instagram: [{ media_id: "17890000000000911", since: null, known: [] }],
      brand: BRAND,
    }), EMPTY);
    expect(r.handoffs?.map((x) => [x.type, x.key])).toEqual([
      ["community.sort", "instagram:17900000000000001"],
      ["community.sort", "youtube:UgxB0000002"],
    ]);
    expect(r.handoffs?.[1]?.input).toMatchObject({ platform: "youtube", media_id: "r4mVideo001", author: "@asha", text: "Which course covers RAG?", brand: BRAND });
    expect(r.output).toMatchObject({ fetched: 3, new: 2, skipped: [], failed: [] });
    const yt = net.calls.find((c) => c.url.includes("commentThreads"))!;
    expect(yt.url).toContain("videoId=r4mVideo001");
    expect(yt.headers.authorization).toBe("Bearer yt-access");
    const ig = net.calls.find((c) => new URL(c.url).host === "graph.instagram.com")!;
    expect(ig.url).toContain("/v24.0/17890000000000911/comments?");
    // Logs and outputs carry counts only, never what people wrote.
    expect(JSON.stringify(r.output)).not.toMatch(/RAG|Great reel/);
  });

  it("caps a pull and skips a network it has no sign-in for", async () => {
    const many = Array.from({ length: 40 }, (_, i) => ({ id: `Ugx${String(i).padStart(8, "0")}`, text: `Comment ${i}`, at: new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString() }));
    const net = social({ "oauth2.googleapis.com/token": () => json({ access_token: "t" }), "commentThreads": () => ytThreads(many) });
    const r = await communityHandler({ llm: hub(), youtube: YT, instagram: null, fetchImpl: net.fetchImpl })(task("community.pull", {
      slot: "s", youtube: [{ media_id: "r4mVideo001", since: null, known: [] }], instagram: [{ media_id: "17890000000000911", since: null, known: [] }], brand: BRAND,
    }), EMPTY);
    expect(r.handoffs).toHaveLength(MAX_NEW_PER_PULL);
    expect(r.handoffs?.[0]?.key).toBe("youtube:Ugx00000000");
    expect(r.output).toMatchObject({ new: MAX_NEW_PER_PULL, left_for_next_pull: 15, skipped: ["instagram"] });
  });

  it("tries the pull again when the only network fails, and treats turned-off comments as none", async () => {
    const off = social({ "oauth2.googleapis.com/token": () => json({ access_token: "t" }), "commentThreads": () => json({ error: { errors: [{ reason: "commentsDisabled" }] } }, 403) });
    const r = await communityHandler({ llm: hub(), youtube: YT, instagram: null, fetchImpl: off.fetchImpl })(task("community.pull", {
      slot: "s", youtube: [{ media_id: "r4mVideo001", since: null, known: [] }], instagram: [], brand: BRAND,
    }), EMPTY);
    expect(r.handoffs).toEqual([]);
    const expired = social({ "oauth2.googleapis.com/token": () => json({ error: "invalid_grant" }, 400) });
    await expect(communityHandler({ llm: hub(), youtube: YT, instagram: null, fetchImpl: expired.fetchImpl })(task("community.pull", {
      slot: "s", youtube: [{ media_id: "r4mVideo001", since: null, known: [] }], instagram: [], brand: BRAND,
    }), EMPTY)).rejects.toThrow(/refresh token/);
  });

  const comment = { platform: "youtube", external_id: "UgxB0000002", media_id: "r4mVideo001", author: "@asha", text: "Which course covers RAG?", published_at: "2026-12-22T10:00:00Z", brand: BRAND };

  it("sorts spam by rule without asking the model", async () => {
    const llm = hub();
    const r = await communityHandler({ llm, youtube: YT, instagram: null, fetchImpl: fetch })(task("community.sort", { ...comment, text: "Earn money at bit.ly/x" }), EMPTY);
    expect(llm.requests).toHaveLength(0);
    expect(r.output).toMatchObject({ label: "spam", reason: "rule:link", reply_draft: null });
    expect(r.handoffs).toBeUndefined();
  });

  it("sends a question's reply draft to the superadmin with the approval page's fields", async () => {
    const llm = hub({ label: "question", reply: "Hi! Shipping RAG to Production covers it, step by step. Ask us on the site any time." });
    const r = await communityHandler({ llm, youtube: YT, instagram: null, fetchImpl: fetch })(task("community.sort", comment), {
      chain: [], memory: [{ scope: "dept:marketing", key: "courses", value: { text: "Shipping RAG to Production teaches RAG." }, version: 1 }],
    });
    expect(llm.requests).toHaveLength(1);
    const body = llm.requests[0]!.body as { model: string; temperature: number; messages: { content: string }[] };
    expect(body.model).toBe("dynamic/hub-fast");
    expect(body.temperature).toBe(0);
    expect(JSON.parse(body.messages[1]!.content)).toMatchObject({ comment: { text: "Which course covers RAG?" }, notes: [{ key: "courses" }] });
    expect(r.output).toMatchObject({ label: "question", reason: "model", findings: [], _meta: { prompt: "community-sort@2", route: "hub-fast", model: "groq/llama-3.1-8b" } });
    expect(r.handoffs).toHaveLength(1);
    const h = r.handoffs![0]!;
    expect(h.type).toBe("community.reply");
    expect(h.key).toBe("youtube:UgxB0000002");
    const input = communityReplyInput.parse(h.input);
    expect(input.to).toBe("@asha on YouTube");
    expect(input.draft).toMatch(/^Hi!/);
    expect(input.owner_brief).toMatchObject({ title: "Reply to @asha on YouTube", risk: "low" });
    expect(input.sections.map((s) => s.label)).toEqual(["They wrote", "On", "Checks"]);
  });

  it("keeps praise without a reply and flags a reply that breaks the rules", async () => {
    const praise = await communityHandler({ llm: hub({ label: "praise", reply: null }), youtube: YT, instagram: null, fetchImpl: fetch })(
      task("community.sort", { ...comment, text: "Loved this one" }), EMPTY);
    expect(praise.output).toMatchObject({ label: "praise", reply_draft: null });
    expect(praise.handoffs).toBeUndefined();

    const risky = await communityHandler({ llm: hub({ label: "complaint", reply: "Sorry! We guarantee a refund, email help@x.com" }), youtube: YT, instagram: null, fetchImpl: fetch })(
      task("community.sort", { ...comment, text: "The audio is bad" }), EMPTY);
    const input = communityReplyInput.parse(risky.handoffs![0]!.input);
    expect(input.owner_brief.risk).toBe("high");
    expect(input.findings.join(" ")).toMatch(/refunds|guarantee|email address/);
    expect(replyChecks("Thanks, the team will look into it.", BRAND)).toEqual([]);
  });

  it("asks once more when a question comes back without a reply, then gives up", async () => {
    const llm = hub({ label: "question", reply: null });
    await expect(communityHandler({ llm, youtube: YT, instagram: null, fetchImpl: fetch })(task("community.sort", comment), EMPTY)).rejects.toThrow(/failed checks twice/);
    expect(llm.requests).toHaveLength(2);
  });

  it("rewrites a sent-back reply with the owner's note and keeps the label", async () => {
    const llm = hub({ reply: "Thanks Asha! Our RAG course covers this. Ask us any time on the site." });
    const r = await communityHandler({ llm, youtube: YT, instagram: null, fetchImpl: fetch })(task("community.sort", {
      ...comment, label: "question", draft: "Hi!", owner_note: "Use her name and keep it warm.",
    }), EMPTY);
    expect(JSON.parse((llm.requests[0]!.body as { messages: { content: string }[] }).messages[1]!.content)).toMatchObject({ owner_note: "Use her name and keep it warm.", previous_reply: "Hi!" });
    expect(r.output).toMatchObject({ label: "question", reason: "owner-note" });
    expect(communityReplyInput.parse(r.handoffs![0]!.input).sections.at(-1)).toEqual({ label: "Your note", text: "Use her name and keep it warm." });
  });

  it("posts an approved reply on YouTube under the comment", async () => {
    const net = social({
      "oauth2.googleapis.com/token": () => json({ access_token: "yt-access" }),
      "youtube/v3/comments?part=snippet": () => json({ id: "UgxB0000002.reply1" }),
    });
    const r = await communityHandler({ llm: hub(), youtube: YT, instagram: null, fetchImpl: net.fetchImpl })(task("community.post", {
      platform: "youtube", external_id: "UgxB0000002", media_id: "r4mVideo001", reply: "Thanks Asha!",
    }), EMPTY);
    expect(r.output).toEqual({ platform: "youtube", reply_id: "UgxB0000002.reply1" });
    const post = net.calls.find((c) => c.method === "POST" && c.url.includes("/youtube/v3/comments"))!;
    expect(JSON.parse(post.body)).toEqual({ snippet: { parentId: "UgxB0000002", textOriginal: "Thanks Asha!" } });
  });

  it("posts an approved reply on Instagram, and never retries a post with no answer", async () => {
    const net = social({ "/replies": () => json({ id: "17999999999999999" }) });
    const r = await communityHandler({ llm: hub(), youtube: null, instagram: IG, fetchImpl: net.fetchImpl })(task("community.post", {
      platform: "instagram", external_id: "17900000000000001", reply: "Thank you!",
    }), EMPTY);
    expect(r.output).toEqual({ platform: "instagram", reply_id: "17999999999999999" });
    const post = net.calls[0]!;
    expect(post.method).toBe("POST");
    expect(post.url).toBe("https://graph.instagram.com/v24.0/17900000000000001/replies");
    expect(new URLSearchParams(post.body).get("message")).toBe("Thank you!");

    const down = (async () => { throw new Error("socket hang up"); }) as unknown as typeof fetch;
    await expect(communityHandler({ llm: hub(), youtube: null, instagram: IG, fetchImpl: down })(task("community.post", {
      platform: "instagram", external_id: "17900000000000001", reply: "Thank you!",
    }), EMPTY)).rejects.toThrow(/check the account/);
  });
});

// ---------------------------------------------------------------------------
describe("Email marketer", () => {
  const draftInput = {
    week: "2026-W52", subscribers: 120, brand: BRAND,
    stories: [{ title: "A model got twice as fast", summary: "It now answers in half the time." }],
    posts: [{ headline: "Evals first", text: "Run small evals before you scale." }],
  };
  const good = {
    subject: "This week in AI: faster models",
    body: `Hi there,\n\nA popular model got twice as fast this week. ${"For learners this means quicker experiments and cheaper practice runs. ".repeat(4)}\n\nOne habit to keep: run small evals before you scale.\n\nThe AI Academy team`,
  };

  it("checks prices, promises, outside links, length and banned words", () => {
    expect(newsletterChecks(good.subject, good.body, BRAND)).toEqual([]);
    const bad = newsletterChecks("50% off this week", `Get rich fast. Fees from ₹999. We guarantee a job. See https://other.example/x ${"word ".repeat(400)}`, BRAND);
    expect(bad.join(" ")).toMatch(/keep it to 400/);
    expect(bad.join(" ")).toMatch(/prices/);
    expect(bad.join(" ")).toMatch(/promise/);
    expect(bad.join(" ")).toMatch(/outside/);
    expect(bad.join(" ")).toMatch(/get rich/);
    expect(daysFor(90)).toBe(1);
    expect(daysFor(91)).toBe(2);
  });

  it("writes the newsletter on hub-json and hands it to the superadmin", async () => {
    const llm = { ...hub({ ...good, body: `${good.body} Prices start at ₹4,999.` }, good), model: "hub-json" };
    const r = await emailMarketerHandler(llm)(task("email.draft", draftInput), EMPTY);
    expect(llm.requests).toHaveLength(2); // the first answer named a price: one correction round
    expect(String((llm.requests[1]!.body as { messages: { content: string }[] }).messages[1]!.content)).toMatch(/failed these checks/);
    expect(r.output).toMatchObject({ subject: good.subject, stories: 1, _meta: { prompt: "email-draft@2", route: "hub-json" } });
    const h = r.handoffs![0]!;
    expect(h.type).toBe("email.campaign");
    const input = emailCampaignInput.parse(h.input);
    expect(input.to).toBe("120 confirmed subscribers");
    expect(input.draft).toBe(good.body.trim());
    expect(input.owner_brief.title).toBe("Newsletter for 2026-W52");
    expect(input.sections.find((s) => s.label === "Sending")?.text).toMatch(/2 days/);
    expect(JSON.stringify(input)).not.toMatch(/@/);
  });

  it("rewrites with the owner's note when sent back", async () => {
    const llm = { ...hub(good), model: "hub-json" };
    await emailMarketerHandler(llm)(task("email.draft", { ...draftInput, owner_note: "Shorter, please.", subject: "Old", draft: "Old text" }), EMPTY);
    expect(JSON.parse((llm.requests[0]!.body as { messages: { content: string }[] }).messages[1]!.content)).toMatchObject({ owner_note: "Shorter, please.", previous_draft: "Old text" });
  });
});

// ---------------------------------------------------------------------------
describe("marketing agents", () => {
  const deps = (over: Partial<R4Deps>): R4Deps => ({
    llm: null, siteUrl: null, images: null, youtube: null, instagram: null, fetchImpl: fetch, now: () => new Date(), log: () => {}, ...over,
  });

  it("are listed in hand-off order with their fixed job names", () => {
    expect(marketingAgents.map((a) => [a.agent, a.job])).toEqual([
      ["designer", "design-card"], ["community", "community"], ["email-marketer", "email-draft"],
      ["campaign-manager", "campaign-plan"],
    ]);
  });

  it("wait (with a reason) until their model route or accounts are set", () => {
    const [designer, community, email] = marketingAgents;
    expect(typeof designer!.make(deps({}))).toBe("function");
    expect(community!.make(deps({}))).toMatch(/hub-fast/);
    expect(community!.make(deps({ llm: hub() }))).toMatch(/YouTube/);
    expect(typeof community!.make(deps({ llm: hub(), instagram: IG }))).toBe("function");
    expect(email!.make(deps({}))).toMatch(/hub-json/);
    expect(typeof email!.make(deps({ llm: hub() }))).toBe("function");
  });
});
