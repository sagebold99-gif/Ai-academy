import { describe, expect, it } from "vitest";
import { supportOpenInput, supportSendInput } from "../src/agents/contracts.js";
import { factSections, finishReply, gather, lessonLinks, type Desk } from "../src/agents/desk.js";
import { codeChecks, qualityHandler } from "../src/agents/quality.js";
import { cleanQuery, findResources, openLink, pageText, resourcesHandler, siteFor } from "../src/agents/resources.js";
import { supportHandler } from "../src/agents/support.js";
import type { ChainLink, ClaimedTask, TaskContext } from "../src/agents/runtime.js";
import type { LlmOptions } from "../src/llm.js";

const TICKET = {
  ticket_id: "11111111-1111-4111-8111-111111111111",
  user_id: "22222222-2222-4222-8222-222222222222",
  subject: "Simple explanation of this lesson",
  body: "I don't understand this lesson. Please explain it simply.\n\n(Sent from the AI assistant on /learn/computer-vision/the-map-of-vision-tasks)",
};
const input = { ...TICKET, category: "course" as const, urgent: false };
const task = (type: string, i: Record<string, unknown> = input): ClaimedTask => ({ id: 7, type, input: i, attempts: 1, parent_id: 6, root_id: 1 });
const DESK: Desk = {
  critical: null, auto: true, style: "try",
  lesson: {
    id: "33333333-3333-4333-8333-333333333333", title: "The map of vision tasks", kind: "article", module: "Seeing with code", course: "Computer Vision",
    path: "/learn/computer-vision/the-map-of-vision-tasks", text: "Classification gives one label per picture. Detection draws a box around each object.",
    resources: [
      { kind: "read", title: "Computer vision", url: "https://en.wikipedia.org/wiki/Computer_vision", source: "Wikipedia", why: "" },
      { kind: "try", title: "opencv/opencv", url: "https://github.com/opencv/opencv", source: "GitHub", why: "" },
    ],
  },
  learning: [{ course: "Computer Vision", tier: "self-paced", lessons_done: 2, lessons_total: 40, finished: false, page: "/dashboard/courses/computer-vision" }],
  certificates: [], orders: [{ course: "Computer Vision", total_rupees: 47199, status: "paid", placed_on: "1 Dec 2026", paid_on: "1 Dec 2026" }],
  catalogue: [{ course: "Computer Vision", price: "see the course page", page: "/courses/computer-vision" }], site: [],
};
const ctx = (desk: Desk = DESK, chain: ChainLink[] = []): TaskContext => ({ chain, memory: [{ scope: "team", key: "help.test-video", value: { text: "[TEST] note" }, version: 1 }], desk });

function hub(...replies: unknown[]): LlmOptions & { sent: { system: string; user: string }[] } {
  const sent: { system: string; user: string }[] = [];
  let i = 0;
  return {
    baseUrl: "https://hub.test/v1", model: "hub-private", apiKey: "k", timeoutMs: 1000, sent,
    fetchImpl: (async (_u: string, init: { body: string }) => {
      const m = (JSON.parse(init.body) as { messages: { content: string }[] }).messages;
      sent.push({ system: m[0]!.content, user: m[1]!.content });
      return Response.json({ model: "gpt-oss-120b", choices: [{ message: { content: JSON.stringify(replies[Math.min(i++, replies.length - 1)]) } }] });
    }) as unknown as typeof fetch,
  };
}
const GOOD = { reply: "Hi there, a camera can answer different questions about a picture. Classification says what it is.", used_notes: ["lesson", "made-up"], confident: true };
const PASS = { rules: ["answers", "tone", "promises", "facts"].map((id) => ({ id, pass: true, note: "" })) };
const FAIL = { rules: PASS.rules.map((r) => ({ ...r, pass: r.id !== "answers" })) };

describe("what the specialists look up", () => {
  it("a lesson question gets the lesson and never the orders", () => {
    const keys = gather(input, DESK, ctx().memory).sources.map((s) => s.key);
    expect(keys[0]).toBe("lesson");
    expect(keys).not.toContain("orders");
    expect(keys).not.toContain("help.test-video");
    expect(gather(input, DESK, [], true).sources.map((s) => s.key)).not.toContain("orders");
  });
  it("a payment question gets the orders, and says so when there are none", () => {
    const t = { subject: "My payment", body: "Did my payment for the course go through?", category: "billing" as const };
    expect(gather(t, DESK, []).sources.find((s) => s.key === "orders")!.data).toEqual(DESK.orders);
    expect(gather(t, { ...DESK, orders: [] }, []).sources.find((s) => s.key === "orders")!.data).toBe("Nothing on record.");
  });
  it("names only real problems with the site", () => {
    const t = { subject: "Email missing", body: "I did not get the email with my code.", category: "technical" as const };
    expect(gather(t, { ...DESK, site: ["email"] }, []).sources.find((s) => s.key === "site")!.data).toEqual(["Emails from the site are going out late right now."]);
  });
  it("facts for the superadmin read as plain lines", () => {
    const s = factSections(gather({ subject: "Refund", body: "I want a refund for my order", category: "billing" }, DESK, []).sources);
    expect(s.find((x) => x.label.includes("orders"))!.text).toContain("total rupees: 47199");
  });
});

describe("the finished reply", () => {
  it("adds the lesson's links, the kind they like first, and signs off", () => {
    expect(lessonLinks(DESK)[0]!.kind).toBe("try");
    const r = finishReply("Hi there, this is it.", DESK, ["lesson"]);
    expect(r).toContain("https://github.com/opencv/opencv");
    expect(r.endsWith("The AI Academy team")).toBe(true);
    expect(finishReply("Hi there.", DESK, ["page:checkout"])).toBe("Hi there.\n\nThe AI Academy team");
  });
  it("takes out Markdown marks and leaves sums and lists alone", () => {
    expect(finishReply("Hi. It tells you *where* things are, **not** what.\n\n* 2 * 3 * 4\n- a*b*c", DESK, ["page:checkout"]))
      .toBe("Hi. It tells you where things are, not what.\n\n* 2 * 3 * 4\n- a*b*c\n\nThe AI Academy team");
  });
  it("never goes over the limit", () => {
    expect(finishReply("a".repeat(1600), { ...DESK, lesson: { ...DESK.lesson!, resources: [{ ...DESK.lesson!.resources[0]!, title: "b".repeat(500) }] } }, ["lesson"]).length).toBeLessThanOrEqual(2000);
  });
});

describe("Help desk with tools", () => {
  it("answers a lesson question from the lesson and hands it to the quality gate", async () => {
    const llm = hub(GOOD);
    const r = await supportHandler(llm)(task("support.reply"), ctx());
    expect(llm.sent[0]!.user).toContain("Classification gives one label per picture");
    expect(r.handoffs![0]!.type).toBe("quality.check");
    expect(r.handoffs![0]!.input).toMatchObject({ used_notes: ["lesson"], confident: true });
    expect(r.output._meta).toMatchObject({ prompt: "support-desk@2" });
  });
  it("looks wider once, then asks the superadmin instead of sending a filler reply", async () => {
    const llm = hub({ ...GOOD, confident: false });
    const r = await supportHandler(llm)(task("support.reply"), ctx());
    expect(llm.sent).toHaveLength(2);
    expect(r.handoffs![0]!.type).toBe("support.open");
    const open = supportOpenInput.parse(r.handoffs![0]!.input);
    expect(open.draft).toBe("");
    expect(open.owner_brief.title).toMatch(/^Needs your answer/);
  });
  it("passes a routine reply to the database's door", async () => {
    const r = await supportHandler(hub(GOOD))(task("support.answer", { ...input, reply: GOOD.reply, used_notes: ["lesson"], confident: true }), ctx());
    expect(r).toEqual({ output: { checked: true } });
  });
  it("works as before when the look-ups aren't there yet", async () => {
    const r = await supportHandler(hub(GOOD))(task("support.reply"), { chain: [], memory: [], desk: null });
    expect(r.output._meta).toMatchObject({ prompt: "support-reply@4" });
  });
});

describe("Quality gate with tools", () => {
  const draft = { ...input, reply: finishReply(GOOD.reply, DESK, ["lesson"]), used_notes: ["lesson"], confident: true };
  it("a routine reply that passes goes on without the superadmin", async () => {
    const llm = hub(PASS);
    const r = await qualityHandler(llm, "shipaiacademy.com")(task("quality.check", draft), ctx());
    expect(r.output).toMatchObject({ passed: true, model_review: true, findings: [] });
    expect(r.handoffs![0]!.type).toBe("support.answer");
    expect(llm.sent[0]!.user).toContain("Detection draws a box");
  });
  it("a critical one, or one with the superadmin's note, waits with the facts", async () => {
    const critical = await qualityHandler(hub(PASS), null)(task("quality.check", draft), ctx({ ...DESK, critical: "Money: it is about a payment." }));
    expect(critical.handoffs![0]!.type).toBe("support.send");
    expect(supportSendInput.parse(critical.handoffs![0]!.input).owner_brief).toMatchObject({ risk: "high" });
    const noted = await qualityHandler(hub(PASS), null)(task("quality.check", draft), ctx(DESK, [{ id: 1, type: "support.open", output: null, owner_note: "Say that boxes are for counting." }]));
    expect(noted.handoffs![0]!.type).toBe("support.send");
  });
  it("without a model it never goes on by itself", async () => {
    expect((await qualityHandler(null, null)(task("quality.check", draft), ctx())).handoffs![0]!.type).toBe("support.send");
  });
  it("a second fail becomes 'Needs your answer', never a holding line", async () => {
    const first = await qualityHandler(hub(FAIL), null)(task("quality.check", draft), ctx());
    expect(first.handoffs![0]!.type).toBe("support.reply");
    const second = await qualityHandler(hub(FAIL), null)(task("quality.check", draft), ctx(DESK, [{ id: 1, type: "quality.check", output: { passed: false }, owner_note: null }]));
    expect(second.handoffs![0]!.type).toBe("support.open");
    expect(supportOpenInput.parse(second.handoffs![0]!.input).findings[0]).toMatch(/must answer the question itself/);
  });
  it("only the lesson's own checked links are allowed", () => {
    expect(codeChecks(`${GOOD.reply} https://github.com/opencv/opencv`, null, ["https://github.com/opencv/opencv"])).toEqual([]);
    expect(codeChecks(`${GOOD.reply} https://github.com/opencv/opencv-x`, null, ["https://github.com/opencv/opencv"])).toHaveLength(1);
  });
});

describe("web resources", () => {
  const page = (html: string, url: string, status = 200) => {
    const r = new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8" } });
    Object.defineProperty(r, "url", { value: url });
    return r;
  };
  const wiki = (async (u: string) => {
    if (!String(u).startsWith("https://en.wikipedia.org/w/api.php")) throw new Error("not reachable");
    return Response.json({ query: { search: [{ title: "Object detection", snippet: "finding <b>objects</b>" }, { title: "Gone page", snippet: "x" }] } });
  }) as unknown as typeof fetch;
  const open = async (u: string | URL) => (String(u).includes("Gone") ? page("", String(u), 404) : page("<title>Object detection</title><body><script>bad()</script><p>Detects objects.</p>", String(u)));

  it("keeps only listed sites over https", () => {
    expect(siteFor("https://en.wikipedia.org/wiki/X", "read")).toBe("Wikipedia");
    expect(siteFor("http://en.wikipedia.org/wiki/X", "read")).toBeNull();
    expect(siteFor("https://en.wikipedia.org.evil.example/wiki/X", "read")).toBeNull();
    expect(siteFor("https://www.youtube.com/watch?v=dQw4w9WgXcQ", "watch")).toBe("YouTube");
    expect(siteFor("https://www.youtube.com/@someone", "watch")).toBeNull();
  });
  it("strips marks from search words, and scripts from pages", () => {
    expect(cleanQuery('object "detection"; site:evil.example <x>')).toBe("object detection site evil.example x");
    expect(pageText("<head>t</head><body><nav>menu</nav><p>Hello</p><script>x<y</script> world</body>")).toContain("Hello");
    expect(pageText("<body><p>Hello</p><script>secret</script>")).not.toContain("secret");
  });
  it("opens every link and drops the ones that don't answer", async () => {
    const llm = hub({ queries: ["object detection basics"] }, { picks: [{ id: 1, why: "It shows how boxes are drawn." }, { id: 9, why: "This one does not exist." }] });
    const r = await findResources(llm, { fetchImpl: wiki, open }, DESK.lesson!, "read");
    expect(r).toMatchObject({ searched: 2, opened: 1, resources: [{ kind: "read", url: "https://en.wikipedia.org/wiki/Object_detection", source: "Wikipedia", why: "It shows how boxes are drawn." }] });
    expect(llm.sent[1]!.user).not.toContain("bad()");
  });
  it("a page that moved off the list, or an unknown channel, is dropped", async () => {
    const moved = async () => page("x", "https://evil.example/");
    expect(await openLink({ url: "https://en.wikipedia.org/wiki/X", title: "X", source: "", note: "" }, "read", moved)).toBeNull();
    const video = { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1", title: "X", source: "", note: "" };
    const by = (handle: string) => async () => Response.json({ title: "Detection explained", author_name: "StatQuest", author_url: `https://www.youtube.com/@${handle}` });
    expect(await openLink(video, "watch", by("someone"))).toBeNull();
    expect(await openLink(video, "watch", by("statquest"))).toMatchObject({ url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", source: "StatQuest on YouTube" });
  });
  it("leaves out practice projects that aren't in English", async () => {
    const gh = (async () => Response.json({ items: [
      { full_name: "a/chinese", html_url: "https://github.com/a/chinese", description: "Computer vision \u8ba1\u7b97\u673a\u89c6\u89c9" },
      { full_name: "b/english", html_url: "https://github.com/b/english", description: "Computer vision tutorial" },
    ] })) as unknown as typeof fetch;
    const r = await findResources(hub({ queries: ["computer vision"] }, { picks: [{ id: 1, why: "It lets you practise the basics." }] }), { fetchImpl: gh, open: async (u) => page("<p>Hi</p>", String(u)) }, DESK.lesson!, "try");
    expect(r).toMatchObject({ searched: 1, resources: [{ url: "https://github.com/b/english" }] });
  });
  it("an outage gives no results, not an error, and videos need the key", async () => {
    const down = (async () => { throw new Error("down"); }) as unknown as typeof fetch;
    const handler = resourcesHandler(hub({ queries: ["object detection"] }), { fetchImpl: down, open });
    const r = await handler(task("resources.find", { lesson_id: DESK.lesson!.id, kind: "read" }), ctx());
    expect(r.output).toMatchObject({ resources: [], searched: 0 });
    const llm = hub({ queries: ["x"] });
    expect((await findResources(llm, { fetchImpl: down, open }, DESK.lesson!, "watch")).resources).toEqual([]);
    expect(llm.sent).toHaveLength(0);
  });
});
