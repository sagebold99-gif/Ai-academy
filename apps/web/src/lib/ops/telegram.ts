import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { publicEnv } from "@/lib/env";
import type { serviceDb } from "@/lib/supabase/service";
import { formatDateTime } from "@/lib/utils";

/**
 * The approval desk on the superadmin's phone (docs/automation/approval-desk.md). The database decides what may be
 * said and who may press a button (public.ops_svc_desk_*); this file only talks to Telegram.
 * Messages are plain text, so nothing in a draft can become formatting or a hidden link.
 */
type Db = NonNullable<ReturnType<typeof serviceDb>>;
type Button = { text: string; callback_data: string } | { text: string; url: string };

export const TELEGRAM_PATH = "/api/ops/telegram";
export const SECRET_HEADER = "x-telegram-bot-api-secret-token";

const TIMEOUT_MS = 5_000;
/** The clock waits 30 seconds for a tick, so messages get part of that and the rest go with the next tick. */
const BUDGET_MS = 10_000;

export function botToken(): string | null {
  const token = process.env.TELEGRAM_BOT_TOKEN ?? "";
  return /^\d{5,20}:[A-Za-z0-9_-]{30,100}$/.test(token) ? token : null;
}

/** Telegram repeats this with every update. Derived from the token, so there is one secret to set and one to replace. */
export const webhookSecret = (token: string) => createHmac("sha256", token).update("ai-academy-desk-webhook").digest("hex");

const page = (path: string) => new URL(path, publicEnv.NEXT_PUBLIC_SITE_URL).toString();
const log = (m: string) => console.log(`[desk] ${m}`);

/** One Bot API call. Errors carry the status only: the address holds the token and the answer can quote the message. */
async function telegram<T>(token: string, method: string, body: unknown, schema: z.ZodType<T>): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new Error(`Telegram did not answer ${method}`);
  }
  if (!res.ok) {
    await res.body?.cancel();
    throw new Error(`Telegram answered HTTP ${res.status} to ${method}`);
  }
  const parsed = z.object({ ok: z.literal(true), result: schema }).safeParse(await res.json().catch(() => null));
  if (!parsed.success) throw new Error(`Telegram sent an unexpected answer to ${method}`);
  return parsed.data.result as T;
}

const sent = z.object({ message_id: z.number().int() });
const say = (token: string, chat: number, text: string, buttons: Button[][] = [], silent = false) =>
  telegram(token, "sendMessage", {
    chat_id: chat, text: text.slice(0, 4096), link_preview_options: { is_disabled: true }, disable_notification: silent,
    ...(buttons.length ? { reply_markup: { inline_keyboard: buttons } } : {}),
  }, sent);
/** Replaces a message and takes its buttons off. */
const rewrite = (token: string, chat: number, message: number, text: string) =>
  telegram(token, "editMessageText", { chat_id: chat, message_id: message, text }, z.unknown());

const VERDICT: Record<string, string> = {
  yes: "Approved", no: "Rejected", changed: "Replaced by a newer draft", expired: "Expired without a decision", gone: "No longer needed",
};

const count = z.object({ label: z.string(), count: z.number() });
const turnSchema = z.object({
  chat: z.number().int(),
  quiet: z.boolean(),
  send: z.array(z.object({
    id: z.number().int(), label: z.string(), critical: z.boolean(), due_at: z.string().nullable(), title: z.string().nullable(),
    body: z.string().nullable(), code: z.string().regex(/^[0-9a-f]{40}$/).nullable(), can_reject: z.boolean(), href: z.string(),
  })),
  remind: z.array(count),
  tidy: z.array(z.object({ message_id: z.number().int(), verdict: z.string(), label: z.string() })),
  week: z.boolean(),
});
type Waiting = z.infer<typeof turnSchema>["send"][number];

function draftMessage(d: Waiting): { text: string; buttons: Button[][] } {
  // Only help replies on "delayed" are agent work with a time: they go out unless stopped. Everything else expires.
  const goes = d.href === "/admin/approvals";
  const due = !d.due_at ? "" : goes
    ? `\n\nIt goes out by itself at ${formatDateTime(d.due_at)} unless you reject or change it.`
    : `\n\nPlanned for ${formatDateTime(d.due_at)}. It expires unposted if you don't answer.`;
  if (!d.code) {
    const why = d.critical ? "This one is decided on the signed-in page only." : "Open it to read the draft and decide.";
    return { text: `${d.label} waits for you.\n${why}${due}`, buttons: [[{ text: "Open", url: page("/admin/approvals") }]] };
  }
  const decide: Button[] = [{ text: "Approve", callback_data: `a:${d.code}` }];
  if (d.can_reject) decide.push({ text: "Reject", callback_data: `r:${d.code}` });
  const title = d.title && d.title !== d.label ? `\n${d.title}` : "";
  return { text: `${d.label}${title}\n\n${d.body}${due}`, buttons: [decide, [{ text: "Open to edit", url: page(d.href) }]] };
}

/** Checks whose failure learners feel. Only these make a sound between 22:00 and 08:00. */
const LEARNERS_STOPPED = new Set(["clock", "private-model", "help", "tutor", "email"]);
const alertsSchema = z.array(z.object({ key: z.string(), label: z.string(), ok: z.boolean(), detail: z.string().nullable() }));

/**
 * One turn of the desk, inside the clock's tick: new drafts, reminders, faults, the Sunday review, and buttons to take
 * off messages that were decided on the website. Never throws: a Telegram outage must not stop the clock.
 */
export async function deskTurn(db: Db, tick: unknown): Promise<void> {
  const stopAt = Date.now() + BUDGET_MS;
  try {
    // Without a bot the desk still keeps its record of what waited and how it ended.
    const { data, error } = await db.rpc("ops_svc_desk_turn");
    if (error) return log(`turn failed (${error.code || "no answer"})`);
    const token = botToken();
    const turn = turnSchema.safeParse(data);
    if (!token || !turn.success) return;
    const { chat, quiet, send, remind, tidy, week } = turn.data;
    const report = async (notice: number | null, message: number | null, problem: string | null) => {
      const saved = await db.rpc("ops_svc_desk_sent", { _notice: notice, _message: message, _error: problem });
      if (saved.error) log(`result not saved (${saved.error.code || "no answer"})`);
    };
    const attempt = async (what: string, run: () => Promise<unknown>) => {
      try {
        await run();
      } catch (e) {
        log(`${what}: ${e instanceof Error ? e.message : "failed"}`);
      }
    };

    const alerts = alertsSchema.safeParse((tick as { alerts?: unknown } | null)?.alerts);
    const failing = alerts.success ? alerts.data.filter((a) => !a.ok) : [];
    const fine = alerts.success ? alerts.data.filter((a) => a.ok) : [];
    if (failing.length) {
      const lines = failing.map((a) => (a.detail ? `${a.label}: ${a.detail}` : a.label)).join("\n");
      await attempt("fault", () => say(token, chat, `Needs a look:\n${lines}\n\nSend /stop to hold everything that goes out by itself.`,
        [[{ text: "Open", url: page("/admin/team") }]], quiet && !failing.some((a) => LEARNERS_STOPPED.has(a.key))));
    }
    if (fine.length) await attempt("recovered", () => say(token, chat, `Working again:\n${fine.map((a) => a.label).join("\n")}`, [], true));

    for (const d of send) {
      if (Date.now() > stopAt) {
        await report(d.id, null, "held for the next tick");
        continue;
      }
      const m = draftMessage(d);
      try {
        await report(d.id, (await say(token, chat, m.text, m.buttons)).message_id, null);
      } catch (e) {
        await report(d.id, null, e instanceof Error ? e.message : "failed");
      }
    }
    if (remind.length) {
      await attempt("reminder", () => say(token, chat, `Still waiting for you:\n${remind.map((r) => `${r.count} × ${r.label}`).join("\n")}`,
        [[{ text: "Open", url: page("/admin/approvals") }]]));
    }
    if (week) {
      try {
        await say(token, chat, "Your week at the academy is ready: what was decided, what still waits, and a few answers to spot-check.",
          [[{ text: "Open the review", url: page("/admin/week") }], [{ text: "Next week's plan", url: page("/admin/plan") }]]);
      } catch (e) {
        await report(null, null, e instanceof Error ? e.message : "failed");
      }
    }
    for (const t of tidy) {
      if (Date.now() > stopAt) break;
      await attempt("tidy", () => rewrite(token, chat, t.message_id, `${t.label}\n${VERDICT[t.verdict] ?? "Decided"}.`));
    }
  } catch (e) {
    log(e instanceof Error ? e.message : "failed");
  }
}

const chat = z.object({ id: z.number().int(), type: z.string() });
const update = z.object({
  message: z.object({ chat, text: z.string().max(5000).optional() }).optional(),
  callback_query: z.object({
    id: z.string().max(100),
    from: z.object({ id: z.number().int() }),
    data: z.string().max(64).optional(),
    message: z.object({ chat, message_id: z.number().int() }).optional(),
  }).optional(),
});
const tapResult = z.object({ ok: z.boolean(), say: z.string().optional(), verdict: z.string().optional(), label: z.string().optional() });
const listResult = z.object({ stopped: z.boolean(), items: z.array(count) });

function fromTelegram(token: string, header: string | null): boolean {
  const want = Buffer.from(webhookSecret(token));
  const got = Buffer.from(header ?? "");
  return got.length === want.length && timingSafeEqual(got, want);
}

/**
 * What Telegram sends us: button presses and the commands /start, /stop and /list. Answers 200 to everything genuine,
 * and 500 when the database can't be reached, so Telegram tries again; every effect is safe to repeat.
 */
export async function handleTelegram(req: Request, db: Db | null): Promise<Response> {
  const token = botToken();
  if (!token || !db) return Response.json({ error: "not configured" }, { status: 404 });
  if (!fromTelegram(token, req.headers.get(SECRET_HEADER))) return Response.json({ error: "not allowed" }, { status: 401 });
  const raw = await req.text();
  if (raw.length > 100_000) return Response.json({ error: "too large" }, { status: 413 });
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return Response.json({ error: "bad request" }, { status: 400 });
  }
  const done = Response.json({ ok: true });
  const failed = (code?: string) => Response.json({ error: `database call failed (${code || "no answer"})` }, { status: 500 });
  const parsed = update.safeParse(body);
  // Some other kind of update: nothing to do, and no reason for Telegram to send it again.
  if (!parsed.success) return done;
  /** An answer in the chat is a courtesy: the decision already stands in the database. */
  const tell = (p: Promise<unknown>) => p.catch((e) => log(e instanceof Error ? e.message : "answer failed"));

  const tap = parsed.data.callback_query;
  if (tap) {
    const m = /^([ar]):([0-9a-f]{40})$/.exec(tap.data ?? "");
    const where = tap.message;
    if (!m || !where || where.chat.type !== "private" || where.chat.id !== tap.from.id) return done;
    const { data, error } = await db.rpc("ops_svc_desk_tap", { _chat: tap.from.id, _code: m[2]!, _decision: m[1] === "a" ? "approve" : "reject" });
    if (error) return failed(error.code);
    const r = tapResult.parse(data);
    const verdict = VERDICT[r.verdict ?? ""] ?? "Done";
    await tell(telegram(token, "answerCallbackQuery",
      { callback_query_id: tap.id, text: r.ok ? verdict : (r.say ?? "That did not work."), show_alert: !r.ok }, z.unknown()));
    if (r.ok) await tell(rewrite(token, where.chat.id, where.message_id, `${r.label ?? "Draft"}\n${verdict} by you, here.`));
    return done;
  }

  const msg = parsed.data.message;
  if (!msg || msg.chat.type !== "private") return done;
  const [command, arg] = (msg.text ?? "").trim().split(/\s+/, 2);
  if (command === "/start" && arg) {
    const { data, error } = /^[0-9a-f]{40}$/.test(arg)
      ? await db.rpc("ops_svc_desk_link", { _chat: msg.chat.id, _code: arg })
      : { data: false, error: null };
    if (error) return failed(error.code);
    await tell(say(token, msg.chat.id, data === true
      ? "Connected. Whatever waits for your approval comes here, from 08:00 to 22:00.\n\n/list shows what waits now.\n/stop holds everything that goes out by itself."
      : "This link has expired. Make a new one on the Agent team page."));
    return done;
  }
  if (command === "/stop") {
    const { data, error } = await db.rpc("ops_svc_desk_stop", { _chat: msg.chat.id });
    if (error) return failed(error.code);
    if (data === true) {
      await tell(say(token, msg.chat.id,
        "Stopped. No post, video or tutor answer goes out by itself; tutor answers wait for you.\nTo start again, use the Agent team page.",
        [[{ text: "Open", url: page("/admin/team") }]]));
    }
    return done;
  }
  // Anything else from the linked chat gets the list. Everyone else gets no answer at all.
  const { data, error } = await db.rpc("ops_svc_desk_list", { _chat: msg.chat.id });
  if (error) return failed(error.code);
  const list = listResult.safeParse(data);
  if (list.success) {
    const { items, stopped } = list.data;
    const lines = items.length ? `Waiting for you:\n${items.map((i) => `${i.count} × ${i.label}`).join("\n")}` : "Nothing waits for you.";
    await tell(say(token, msg.chat.id, `${stopped ? "Everything is stopped.\n\n" : ""}${lines}\n\n/list what waits, /stop hold everything`,
      items.length ? [[{ text: "Open", url: page("/admin/approvals") }]] : []));
  }
  return done;
}

/** Points the bot at this website and returns its name. Safe to repeat; it is how a new token or address takes effect. */
export async function prepareBot(token: string): Promise<string> {
  const me = await telegram(token, "getMe", {}, z.object({ username: z.string().regex(/^[A-Za-z0-9_]{3,64}$/) }));
  await telegram(token, "setWebhook", {
    url: page(TELEGRAM_PATH), secret_token: webhookSecret(token), allowed_updates: ["message", "callback_query"], drop_pending_updates: true,
  }, z.unknown());
  await telegram(token, "setMyCommands", {
    commands: [{ command: "list", description: "What waits for you" }, { command: "stop", description: "Hold everything that goes out by itself" }],
  }, z.unknown());
  return me.username;
}
