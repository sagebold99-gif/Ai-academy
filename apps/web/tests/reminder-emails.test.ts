import { beforeEach, describe, expect, it, vi } from "vitest";
import { saveFirstWeekSchema } from "@/lib/validation/ops";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc }) }));
import { GET, POST } from "@/app/api/email/unsubscribe/route";

const token = "ab".repeat(32);
const url = (t?: string) => `https://x.in/api/email/unsubscribe${t === undefined ? "" : `?token=${encodeURIComponent(t)}`}`;

describe("one-click unsubscribe", () => {
  beforeEach(() => rpc.mockReset());

  it("stops reminders for the token's owner, and never turns them on", async () => {
    rpc.mockResolvedValue({ data: true, error: null });
    const res = await POST(new Request(url(token), { method: "POST", body: "List-Unsubscribe=One-Click" }));
    expect(res.status).toBe(200);
    expect(rpc).toHaveBeenCalledExactlyOnceWith("learn_set_reminders", { _token: token, _on: false });
  });

  it("refuses a missing or malformed token before the database", async () => {
    for (const t of [undefined, "", "abc", `${token}'--`]) expect((await POST(new Request(url(t), { method: "POST" }))).status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("answers 404 for an unknown token and 503 when the database fails, so the mail app can retry", async () => {
    rpc.mockResolvedValue({ data: false, error: null });
    expect((await POST(new Request(url(token), { method: "POST" }))).status).toBe(404);
    rpc.mockResolvedValue({ data: null, error: { code: "XX000" } });
    expect((await POST(new Request(url(token), { method: "POST" }))).status).toBe(503);
  });

  it("changes nothing when the link is only opened", async () => {
    const res = GET(new Request(url(token)));
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(`/email/reminders?token=${token}`);
    expect(GET(new Request(url("https://evil.in"))).headers.get("location")).toBe("/email/reminders");
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("first-week email form", () => {
  const ok = { key: "first_start", subject: "Start {course}", body: "Open the first lesson.\r\n\r\nThen the next.", enabled: "on" };
  it("keeps the words and evens out line breaks", () => {
    expect(saveFirstWeekSchema.parse(ok)).toEqual({ ...ok, body: "Open the first lesson.\n\nThen the next.", enabled: true });
    expect(saveFirstWeekSchema.parse({ ...ok, enabled: undefined }).enabled).toBe(false);
  });
  it("refuses an unknown email or a text out of range", () => {
    expect(saveFirstWeekSchema.safeParse({ ...ok, key: "welcome" }).success).toBe(false);
    expect(saveFirstWeekSchema.safeParse({ ...ok, body: "Hi" }).success).toBe(false);
    expect(saveFirstWeekSchema.safeParse({ ...ok, body: "x".repeat(1501) }).success).toBe(false);
  });
});
