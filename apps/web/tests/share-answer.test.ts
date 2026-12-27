import { beforeEach, describe, expect, it, vi } from "vitest";

// The share actions with the database and the session faked: what they send, and what they hand back.
const rpc = vi.fn();
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc }) }));
vi.mock("@/lib/auth/dal", () => ({
  getSessionUser: async () => ({ id: "u1", email: "a@b.c", roles: ["student"], profile: { is_suspended: false } }),
}));
vi.mock("@/lib/env", () => ({ publicEnv: { NEXT_PUBLIC_SITE_URL: "https://shipaiacademy.com/" } }));
vi.mock("next/cache", () => ({ refresh: vi.fn(), updateTag: vi.fn(), cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("@/lib/lms/catalog", () => ({ CATALOG_TAG: "catalog" }));
vi.mock("@/lib/tutor-instant", () => ({ answerNow: vi.fn() }));

const { shareTutorAnswer, stopSharingAnswer } = await import("@/app/learn/actions");

const Q = "11111111-1111-4111-8111-111111111111";
const TOKEN = "a".repeat(64);
const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };

beforeEach(() => {
  rpc.mockReset();
  rpc.mockImplementation(async (fn: string) => {
    if (fn === "check_rate_limit") return { data: true, error: null };
    if (fn === "learn_share_answer") return { data: TOKEN, error: null };
    if (fn === "learn_revoke_shared_answer") return { data: true, error: null };
    return { data: null, error: { message: "unexpected" } };
  });
});

describe("share a tutor answer", () => {
  it("asks the database for the link and returns it on the site's own domain", async () => {
    const r = await shareTutorAnswer({ status: "idle" }, form({ questionId: Q }));
    expect(r).toMatchObject({ status: "ok", data: { url: `https://shipaiacademy.com/share/answer/${TOKEN}`, token: TOKEN } });
    expect(rpc).toHaveBeenCalledWith("learn_share_answer", { _question: Q });
  });

  it("is rate limited in its own bucket", async () => {
    await shareTutorAnswer({ status: "idle" }, form({ questionId: Q }));
    expect(rpc).toHaveBeenCalledWith("check_rate_limit", expect.objectContaining({ _bucket: "share" }));
    rpc.mockClear();
    rpc.mockImplementation(async (fn: string) => (fn === "check_rate_limit" ? { data: false, error: null } : { data: TOKEN, error: null }));
    const r = await shareTutorAnswer({ status: "idle" }, form({ questionId: Q }));
    expect(r.status).toBe("error");
    expect(rpc).not.toHaveBeenCalledWith("learn_share_answer", expect.anything());
  });

  it("refuses someone else's question with a plain message", async () => {
    rpc.mockImplementation(async (fn: string) =>
      fn === "check_rate_limit" ? { data: true, error: null } : { data: null, error: { code: "P0002", message: "not found" } });
    const r = await shareTutorAnswer({ status: "idle" }, form({ questionId: Q }));
    expect(r).toEqual({ status: "error", message: "Only your own answered questions can be shared." });
  });

  it("never hands back a token that isn't 64 hex characters", async () => {
    rpc.mockImplementation(async (fn: string) => (fn === "check_rate_limit" ? { data: true, error: null } : { data: "../../x", error: null }));
    expect((await shareTutorAnswer({ status: "idle" }, form({ questionId: Q }))).status).toBe("error");
  });

  it("turns a link off, and checks the token's shape first", async () => {
    expect(await stopSharingAnswer({ status: "idle" }, form({ token: TOKEN }))).toMatchObject({ status: "ok" });
    expect(rpc).toHaveBeenCalledWith("learn_revoke_shared_answer", { _token: TOKEN });
    rpc.mockClear();
    expect((await stopSharingAnswer({ status: "idle" }, form({ token: "nope" }))).status).toBe("error");
    expect(rpc).not.toHaveBeenCalledWith("learn_revoke_shared_answer", expect.anything());
  });
});
