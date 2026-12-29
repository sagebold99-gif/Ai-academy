import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdaEvent } from "@/lib/ada/types";

// The /api/ada route with the session, the database and the hub replaced.

const user = vi.fn();
vi.mock("@/lib/auth/dal", () => ({ getSessionUser: () => user() }));

const rpc = vi.fn();
const from = vi.fn();
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc, from }) }));

const stream = vi.fn();
const config = vi.fn();
vi.mock("@/lib/ada/hub", async () => {
  class HubError extends Error {
    constructor(readonly kind: "busy" | "failed", m: string) { super(m); }
  }
  return { HubError, adaHubConfig: () => config(), streamAda: (...a: unknown[]) => stream(...a) };
});

vi.mock("@/lib/learn-more", () => ({ resourceKinds: () => ["read", "try"] }));

const examOn = vi.fn();
vi.mock("@/lib/ada/exam-lock", () => ({ EXAM_PAUSE_TEXT: "I'm switched off while your exam or coding test is in progress.", testInProgress: (id: string) => examOn(id) }));

const { GET, POST } = await import("@/app/api/ada/route");
const { HubError } = await import("@/lib/ada/hub");

const learner = { id: "u1", email: "l@example.com", roles: ["student"], profile: { full_name: "Asha Rao", is_suspended: false } };

function post(body: unknown) {
  return POST(new Request("http://localhost/api/ada", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }));
}

async function events(res: Response): Promise<AdaEvent[]> {
  return (await res.text()).trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as AdaEvent);
}

const text = (ev: AdaEvent[]) => ev.flatMap((e) => (e.type === "delta" ? [e.text] : [])).join("");

beforeEach(() => {
  vi.clearAllMocks();
  examOn.mockResolvedValue(false);
  config.mockReturnValue({ baseUrl: "https://hub.example/v1", key: "hubk_x" });
  // Switch on, within limits; orders lookups return nothing.
  rpc.mockImplementation(async (name: string) => {
    if (name === "learn_tutor_enabled") return { data: true, error: null };
    if (name === "check_rate_limit") return { data: true, error: null };
    return { data: [], error: null };
  });
});

describe("POST /api/ada", () => {
  it("is off during the learner's own exam or coding test, with no model call, and says when she is back", async () => {
    user.mockResolvedValue(learner);
    examOn.mockResolvedValue(true);
    const ev = await events(await post({ message: "What is the answer to question 4?", page: "/dashboard" }));
    expect(examOn).toHaveBeenCalledWith("u1");
    expect(text(ev)).toContain("switched off while your exam");
    expect(stream).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
    expect(ev.at(-1)?.type).toBe("done");
  });

  it("refuses a body that isn't a message", async () => {
    expect((await post({ message: "" })).status).toBe(400);
    expect((await post({ message: "hi", page: "https://evil.example" })).status).toBe(400);
  });

  it("answers visitors from the help articles, with no database or model call", async () => {
    user.mockResolvedValue(null);
    const ev = await events(await post({ message: "How do refunds work?" }));
    const found = ev.find((e) => e.type === "sources");
    expect(found?.type === "sources" && found.sources[0]?.id).toBe("refunds");
    expect(text(ev)).toMatch(/Sign in/);
    expect(ev.at(-1)).toEqual({ type: "done" });
    expect(rpc).not.toHaveBeenCalled();
    expect(stream).not.toHaveBeenCalled();
  });

  it("turns suspended people away", async () => {
    user.mockResolvedValue({ ...learner, profile: { ...learner.profile, is_suspended: true } });
    expect((await post({ message: "hello" })).status).toBe(403);
  });

  it("streams the model's answer, runs only the learner's own lookups, and hides the help-desk marker", async () => {
    user.mockResolvedValue(learner);
    stream.mockImplementation(async function* () {
      yield "Your order is waiting for payment. ";
      yield "The team can check it.\n[[help-";
      yield "desk]]";
    });
    const ev = await events(await post({ message: "Where is my order? I paid", page: "/dashboard/orders" }));
    expect(ev.find((e) => e.type === "tools")).toEqual({ type: "tools", used: ["my_orders"] });
    expect(rpc).toHaveBeenCalledWith("my_orders");
    expect(text(ev)).not.toContain("[[");
    expect(text(ev)).toContain("The team can check it.");
    expect(ev.find((e) => e.type === "handoff")).toMatchObject({ handoff: { subject: "Where is my order? I paid" } });
    expect(ev.at(-1)).toEqual({ type: "done" });
    const messages = stream.mock.calls[0][1] as { role: string; content: string }[];
    expect(JSON.parse(messages.at(-1)!.content).page).toBe("/dashboard/orders");
  });

  it("stops at the daily limit without calling the model, and still offers the help desk", async () => {
    user.mockResolvedValue(learner);
    rpc.mockImplementation(async (name: string, args?: { _bucket?: string }) => {
      if (name === "learn_tutor_enabled") return { data: true, error: null };
      if (name === "check_rate_limit") return { data: args?._bucket !== "ada.day", error: null };
      return { data: [], error: null };
    });
    const ev = await events(await post({ message: "What is a vector database?" }));
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ type: "error", message: expect.stringMatching(/today's limit/), handoff: { subject: "What is a vector database?" } });
    expect(stream).not.toHaveBeenCalled();
  });

  it("answers from the articles when the hub is out of calls", async () => {
    user.mockResolvedValue(learner);
    stream.mockImplementation(async function* () {
      yield* [];
      throw new HubError("busy", "hub answered HTTP 429");
    });
    const ev = await events(await post({ message: "How do refunds work?" }));
    expect(text(ev)).toMatch(/^I'm answering a lot of questions/);
    expect(ev.some((e) => e.type === "handoff")).toBe(true);
    expect(ev.at(-1)).toEqual({ type: "done" });
  });

  it("makes no model call while the owner's switch is off", async () => {
    user.mockResolvedValue(learner);
    rpc.mockImplementation(async (name: string) => ({ data: name === "learn_tutor_enabled" ? false : true, error: null }));
    const ev = await events(await post({ message: "How do I get my certificate?" }));
    expect(stream).not.toHaveBeenCalled();
    expect(text(ev)).toContain("certificate");
  });
});

describe("GET /api/ada", () => {
  it("tells the panel who is asking and whether the model is on", async () => {
    user.mockResolvedValue(learner);
    expect(await (await GET()).json()).toEqual({ audience: "learner", firstName: "Asha", llm: true });
    user.mockResolvedValue(null);
    expect(await (await GET()).json()).toEqual({ audience: "visitor", firstName: null, llm: false });
  });
});

describe("Ada hourly tutor limit", () => {
  it("stops at the hourly limit with a plain message and a help-request draft", async () => {
    user.mockResolvedValue(learner);
    rpc.mockImplementation(async (name: string, args?: { _bucket?: string }) => {
      if (name === "learn_tutor_enabled") return { data: true, error: null };
      if (name === "check_rate_limit") return { data: args?._bucket !== "tutor.hour", error: null };
      return { data: null, error: null };
    });
    const ev = await events(await post({ message: "How do I get my certificate?" }));
    const err = ev.find((e) => e.type === "error") as Extract<AdaEvent, { type: "error" }> | undefined;
    expect(err?.message).toMatch(/most questions for this hour/);
    expect(stream).not.toHaveBeenCalled();
  });
});

describe("Ada on a lesson page", () => {
  const page = "/learn/computer-vision/the-map-of-vision-tasks";
  const LESSON = "Classification gives one label per picture. Detection draws a box around each object.";
  /** courses, lessons and lesson_content rows as the person's own session returns them. */
  const rows = (body: string | null) =>
    from.mockImplementation((table: string) => {
      const data = { courses: { id: "c1", title: "Computer Vision" }, lessons: { id: "l1", title: "The map of vision tasks" }, lesson_content: body === null ? null : { body_md: body } }[table];
      const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data, error: null }) };
      return q;
    });
  const says = (...pieces: string[]) => stream.mockImplementation(async function* () { yield* pieces; });
  const payload = () => {
    const m = stream.mock.calls[0][1] as { role: string; content: string }[];
    return { system: m[0].content, data: JSON.parse(m.at(-1)!.content) as Record<string, unknown> };
  };
  beforeEach(() => user.mockResolvedValue(learner));

  it("explains from the open lesson, offers more ways to learn, and sends nobody to the help desk", async () => {
    rows(LESSON);
    says("A camera can answer different questions.\n[[help-desk]]");
    const ev = await events(await post({ message: "I don't understand this lesson, explain it simply", page }));
    expect(payload().data.lesson).toMatchObject({ title: "The map of vision tasks", text: LESSON });
    expect(payload().system).toMatch(/you are their teacher/);
    expect(stream.mock.calls[0][4]).toBe(1400);
    expect(ev.some((e) => e.type === "handoff")).toBe(false);
    expect(ev.find((e) => e.type === "sources")).toEqual({ type: "sources", sources: [] });
    expect(ev.find((e) => e.type === "learn")).toEqual({ type: "learn", learn: { lessonId: "l1", kinds: ["read", "try"] } });
  });

  it("offers the help desk once she has tried twice and still asks for it", async () => {
    rows(LESSON);
    says("Sorry.\n[[help-desk]]");
    const history = ["explain", "again please"].flatMap((q) => [{ role: "user", content: q }, { role: "assistant", content: "…" }]);
    expect((await events(await post({ message: "still not clear to me", page, history }))).some((e) => e.type === "handoff")).toBe(true);
  });

  it("a lesson they may not open, or before the database update, works as before", async () => {
    rows(null);
    says("Hello.");
    await events(await post({ message: "explain this lesson", page }));
    expect(payload().data.lesson).toBeUndefined();
    stream.mockClear();
    rows(LESSON);
    says("Hello.");
    rpc.mockImplementation(async (name: string) => (name === "learn_my_style" ? { data: null, error: { code: "PGRST202" } } : { data: true, error: null }));
    const ev = await events(await post({ message: "explain this lesson", page }));
    expect(payload().data.lesson).toMatchObject({ text: LESSON });
    expect(ev.some((e) => e.type === "learn")).toBe(false);
  });

  it("a problem with the site still goes to a person", async () => {
    rows(LESSON);
    says("The team can look.");
    const ev = await events(await post({ message: "The video is not loading on this lesson", page }));
    expect(ev.some((e) => e.type === "learn")).toBe(false);
    expect(ev.some((e) => e.type === "handoff")).toBe(true);
  });

  it("says so plainly when the hub is out of calls", async () => {
    rows(LESSON);
    stream.mockImplementation(async function* () { yield* []; throw new HubError("busy", "x"); });
    const ev = await events(await post({ message: "explain this lesson", page }));
    expect(text(ev)).toMatch(/ask me again in a few minutes/);
    expect(ev.some((e) => e.type === "handoff")).toBe(true);
  });
});
