import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({ publicEnv: { NEXT_PUBLIC_SITE_URL: "https://academy.test" } }));
const { botToken, deskTurn, handleTelegram, prepareBot, SECRET_HEADER, webhookSecret } = await import("@/lib/ops/telegram");

const TOKEN = `1234567890:${"A".repeat(35)}`;
const CODE = "ab".repeat(20);
const ME = 777;
const rpc = vi.fn();
const db = { rpc } as unknown as Parameters<typeof deskTurn>[0];
const tg = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
/** What was sent to Telegram: [method, body]. */
const said = () => tg.mock.calls.map(([url, init]) => [url.split("/").pop()!, JSON.parse(String(init.body))] as const);
const only = (method: string) => said().filter(([m]) => m === method).map(([, b]) => b);

const post = (body: unknown, header: string | null = webhookSecret(TOKEN)) =>
  handleTelegram(new Request("https://academy.test/api/ops/telegram", {
    method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), headers: header ? { [SECRET_HEADER]: header } : {},
  }), db);
const press = (data: string, from = ME, chat = { id: from, type: "private" }) =>
  post({ update_id: 1, callback_query: { id: "q1", from: { id: from }, data, message: { chat, message_id: 55 } } });
const write = (text: string, chat: { id: number; type: string } = { id: ME, type: "private" }) => post({ update_id: 2, message: { chat, text } });

beforeEach(() => {
  rpc.mockReset().mockResolvedValue({ data: null, error: null });
  tg.mockReset().mockImplementation(async () => Response.json({ ok: true, result: { message_id: 9 } }));
  vi.stubGlobal("fetch", tg);
  vi.stubEnv("TELEGRAM_BOT_TOKEN", TOKEN);
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("who may call the webhook", () => {
  it("is not there without a real bot token", async () => {
    for (const bad of ["", "hello", "123:short"]) {
      vi.stubEnv("TELEGRAM_BOT_TOKEN", bad);
      expect(botToken()).toBeNull();
      expect((await press(`a:${CODE}`)).status).toBe(404);
    }
  });
  it("refuses a missing or forged secret header before touching the database", async () => {
    for (const bad of [null, "x", "0".repeat(64), `${webhookSecret(TOKEN)}0`]) expect((await post({}, bad)).status).toBe(401);
    expect((await post("not json")).status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
    expect(tg).not.toHaveBeenCalled();
  });
  it("the secret is not the token and changes with it", () => {
    expect(webhookSecret(TOKEN)).toMatch(/^[0-9a-f]{64}$/);
    expect(webhookSecret(TOKEN)).not.toBe(webhookSecret(`${TOKEN}B`));
  });
});

describe("buttons", () => {
  it("passes the chat, the code and the decision to the database, then takes the buttons off", async () => {
    rpc.mockResolvedValue({ data: { ok: true, verdict: "yes", label: "Instagram post", message_id: 55 }, error: null });
    expect((await press(`a:${CODE}`)).status).toBe(200);
    expect(rpc.mock.calls).toEqual([["ops_svc_desk_tap", { _chat: ME, _code: CODE, _decision: "approve" }]]);
    expect(only("editMessageText")[0]).toMatchObject({ chat_id: ME, message_id: 55, text: "Instagram post\nApproved by you, here." });
    await press(`r:${CODE}`);
    expect(rpc.mock.calls[1]![1]).toMatchObject({ _decision: "reject" });
  });
  it("says why when the database refuses, and leaves the message alone", async () => {
    rpc.mockResolvedValue({ data: { ok: false, say: "The draft changed after you saw it. Look at the new one first." }, error: null });
    await press(`a:${CODE}`);
    expect(only("answerCallbackQuery")[0]).toMatchObject({ show_alert: true, text: expect.stringContaining("changed") });
    expect(only("editMessageText")).toEqual([]);
  });
  it("ignores malformed codes, groups, and a button pressed by someone else", async () => {
    await press("a:123");
    await press(`x:${CODE}`);
    await press(`a:${CODE}`, ME, { id: -100, type: "group" });
    await press(`a:${CODE}`, 666, { id: ME, type: "private" });
    expect(rpc).not.toHaveBeenCalled();
  });
  it("asks Telegram to try again when the database is away, and stands by a decision Telegram could not show", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "57P01" } });
    expect((await press(`a:${CODE}`)).status).toBe(500);
    rpc.mockResolvedValue({ data: { ok: true, verdict: "yes" }, error: null });
    tg.mockRejectedValue(new Error("down"));
    expect((await press(`a:${CODE}`)).status).toBe(200);
  });
});

describe("commands", () => {
  it("/start links with a well-formed code only", async () => {
    rpc.mockResolvedValue({ data: true, error: null });
    await write("/start guess");
    expect(rpc).not.toHaveBeenCalled();
    await write(`/start ${CODE}`);
    expect(rpc).toHaveBeenCalledWith("ops_svc_desk_link", { _chat: ME, _code: CODE });
    expect(only("sendMessage").at(-1)!.text).toContain("Connected");
  });
  it("/stop stops, and says nothing to a stranger", async () => {
    rpc.mockResolvedValue({ data: true, error: null });
    await write("/stop");
    expect(rpc).toHaveBeenCalledWith("ops_svc_desk_stop", { _chat: ME });
    expect(only("sendMessage")).toHaveLength(1);
    rpc.mockResolvedValue({ data: false, error: null });
    await write("/stop", { id: 666, type: "private" });
    expect(only("sendMessage")).toHaveLength(1);
  });
  it("lists what waits for the linked chat; a stranger or a group gets silence", async () => {
    rpc.mockResolvedValue({ data: { stopped: true, items: [{ label: "Instagram post", count: 2 }] }, error: null });
    await write("/list");
    expect(only("sendMessage")[0].text).toMatch(/stopped[\s\S]*2 × Instagram post/);
    rpc.mockResolvedValue({ data: null, error: null });
    await write("hello", { id: 666, type: "private" });
    await write("/list", { id: -100, type: "group" });
    expect(only("sendMessage")).toHaveLength(1);
  });
});

describe("the desk's turn", () => {
  const draft = { id: 1, label: "Instagram post", critical: false, due_at: "2026-12-26T04:30:00Z", title: "Instagram post", body: "A tip <b>x</b>", code: CODE, can_reject: true, href: "/admin/content/brand" };
  const locked = { id: 2, label: "Affiliate payout", critical: true, due_at: null, title: null, body: null, code: null, can_reject: false, href: "/admin/referrals" };
  const turn = (over: object) => rpc.mockImplementation(async (name: string) => ({
    data: name === "ops_svc_desk_turn" ? { chat: ME, quiet: false, send: [], remind: [], tidy: [], week: false, ...over } : null, error: null,
  }));
  const results = () => rpc.mock.calls.filter(([n]) => n === "ops_svc_desk_sent").map(([, a]) => a);

  it("sends a public draft whole with buttons, and a critical one as a link", async () => {
    turn({ send: [draft, locked] });
    await deskTurn(db, { alerts: [] });
    const [a, b] = only("sendMessage");
    expect(a.text).toContain("A tip <b>x</b>");
    expect(a.parse_mode).toBeUndefined();
    expect(a.reply_markup.inline_keyboard[0].map((x: { callback_data: string }) => x.callback_data)).toEqual([`a:${CODE}`, `r:${CODE}`]);
    expect(Buffer.byteLength(`a:${CODE}`)).toBeLessThanOrEqual(64);
    expect(b.reply_markup.inline_keyboard).toEqual([[{ text: "Open", url: "https://academy.test/admin/approvals" }]]);
    expect(results()).toEqual([{ _notice: 1, _message: 9, _error: null }, { _notice: 2, _message: 9, _error: null }]);
  });
  it("says that a planned help reply goes out, not that it expires", async () => {
    turn({ send: [{ ...locked, critical: false, label: "Help reply fully covered by a help note", due_at: "2026-12-26T04:30:00Z", href: "/admin/approvals" }, draft] });
    await deskTurn(db, null);
    const [help, post] = only("sendMessage");
    expect(help.text).toMatch(/goes out by itself at .* unless you reject or change it/);
    expect(help.text).not.toContain("expires");
    expect(post.text).toContain("It expires unposted");
  });
  it("gives a failed message back without the token in the reason, and never throws", async () => {
    turn({ send: [draft], week: true });
    tg.mockImplementation(async () => new Response("{}", { status: 502 }));
    await deskTurn(db, null);
    expect(results()).toEqual([
      { _notice: 1, _message: null, _error: "Telegram answered HTTP 502 to sendMessage" },
      { _notice: null, _message: null, _error: "Telegram answered HTTP 502 to sendMessage" },
    ]);
    tg.mockRejectedValue(new Error(`connect https://api.telegram.org/bot${TOKEN}`));
    await deskTurn(db, null);
    expect(JSON.stringify([results(), vi.mocked(console.log).mock.calls])).not.toContain(TOKEN);
    rpc.mockRejectedValue(new Error("network"));
    await expect(deskTurn(db, null)).resolves.toBeUndefined();
  });
  it("keeps the record but sends nothing without a bot or a linked phone", async () => {
    vi.stubEnv("TELEGRAM_BOT_TOKEN", "");
    turn({ send: [draft] });
    await deskTurn(db, null);
    vi.stubEnv("TELEGRAM_BOT_TOKEN", TOKEN);
    turn({ chat: null });
    await deskTurn(db, { alerts: [{ key: "help", label: "Help", ok: false, detail: null }] });
    expect(rpc.mock.calls.map(([n]) => n)).toEqual(["ops_svc_desk_turn", "ops_svc_desk_turn"]);
    expect(tg).not.toHaveBeenCalled();
  });
  it("at night only a fault that stops learners makes a sound", async () => {
    turn({ quiet: true });
    await deskTurn(db, { alerts: [{ key: "news", label: "New AI news arrives", ok: false, detail: null }] });
    await deskTurn(db, { alerts: [{ key: "help", label: "Help", ok: false, detail: "2 waiting" }] });
    expect(only("sendMessage").map((m) => m.disable_notification)).toEqual([true, false]);
  });
});

it("points the bot at this site with the secret, and reads its name", async () => {
  tg.mockImplementation(async (url) => Response.json({ ok: true, result: url.endsWith("getMe") ? { username: "academy_desk_bot" } : true }));
  expect(await prepareBot(TOKEN)).toBe("academy_desk_bot");
  expect(only("setWebhook")[0]).toMatchObject({ url: "https://academy.test/api/ops/telegram", secret_token: webhookSecret(TOKEN), allowed_updates: ["message", "callback_query"] });
});
