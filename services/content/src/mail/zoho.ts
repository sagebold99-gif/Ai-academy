import { z } from "zod";

/**
 * Reads the academy's Zoho mailbox (docs/automation/operations.md, "The mailbox"). Read only: the key the superadmin makes
 * has two scopes, ZohoMail.accounts.READ and ZohoMail.messages.READ, so nothing here can send, change or delete a mail.
 * Only mail addressed to hello@, support@ or billing@ is opened. Errors name the step and the HTTP status, never a mail.
 */
export type ZohoConfig = { clientId: string; clientSecret: string; refreshToken: string; /** com, in, eu … */ dc: string; fetchImpl?: typeof fetch };
export const MAILBOXES = ["hello", "support", "billing"] as const;
export type Mailbox = (typeof MAILBOXES)[number];
const DOMAIN = "shipaiacademy.com";

/** What ops.mail_receive takes. */
export type IncomingMail = {
  message_id: string; mailbox: Mailbox; from_email: string; from_name: string; subject: string; body: string;
  received_at: string; verified: boolean; automatic: boolean;
};
export type MailSummary = { messageId: string; folderId: string; from: string; name: string; subject: string; receivedAt: Date; mailbox: Mailbox };

const id = z.union([z.string(), z.number()]).transform(String).pipe(z.string().regex(/^\d{1,30}$/));
const listed = z.looseObject({
  messageId: id, folderId: id, fromAddress: z.string().default(""), sender: z.string().default(""),
  toAddress: z.string().default(""), ccAddress: z.string().default(""), subject: z.string().default(""),
  receivedTime: z.coerce.number().int().positive(),
});

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'", rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"' };
export const unescape = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (m, e: string) => {
    if (ENTITIES[e.toLowerCase()] !== undefined) return ENTITIES[e.toLowerCase()]!;
    const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : e.startsWith("#") ? Number(e.slice(1)) : NaN;
    return Number.isInteger(n) && n > 31 && n < 0x110000 ? String.fromCodePoint(n) : m;
  });

/** Which of our addresses a mail was sent to; null = none of the three, so it is never opened. */
export function mailboxOf(to: string): Mailbox | null {
  const all: string[] = unescape(to).toLowerCase().match(/[a-z0-9._%+-]+@[a-z0-9.-]+/g) ?? [];
  return MAILBOXES.find((m) => all.includes(`${m}@${DOMAIN}`)) ?? null;
}

/** The plain words of an HTML mail, without hidden parts and without the older mail quoted under a reply. */
export function mailText(html: string): string {
  let t = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|head|title)\b[\s\S]*?<\/\1\s*>/gi, " ")
    // Text a reader can't see is not what the person asked.
    .replace(/<([a-z][a-z0-9]*)\b[^>]*style\s*=\s*("[^"]*(display\s*:\s*none|font-size\s*:\s*0|visibility\s*:\s*hidden)[^"]*"|'[^']*(display\s*:\s*none|font-size\s*:\s*0|visibility\s*:\s*hidden)[^']*')[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<blockquote\b[\s\S]*/i, " ")
    .replace(/<br\s*\/?>|<\/(p|div|li|tr|h[1-6])\s*>/gi, "\n")
    .replace(/<[^>]*>/g, " ");
  t = unescape(t).replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/g, "").replace(/\r/g, "");
  const lines = t.split("\n").map((l) => l.replace(/[ \t\u00a0]+/g, " ").trim());
  const cut = lines.findIndex((l) =>
    /^(on .{4,120}wrote:?|-{2,} ?(original|forwarded) message ?-{2,}|-{2,}\s*on .{4,160}wrote.*)$/i.test(l) || /^from: .+@.+/i.test(l) || l === "--" || l.startsWith(">"));
  return (cut >= 0 ? lines.slice(0, cut) : lines).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** Header fields in order, folded lines joined. */
export function headerFields(raw: string): { name: string; value: string }[] {
  const out: { name: string; value: string }[] = [];
  for (const line of raw.replace(/\r\n/g, "\n").split("\n")) {
    if (/^[ \t]/.test(line) && out.length) out[out.length - 1]!.value += ` ${line.trim()}`;
    else {
      const m = /^([!-9;-~]+):\s?(.*)$/.exec(line);
      if (m) out.push({ name: m[1]!.toLowerCase(), value: m[2]!.trim() });
    }
  }
  return out;
}

/**
 * True only when Zoho itself recorded that the sender's domain vouches for this mail (DMARC). Zoho writes its line above
 * the first "Received" line; everything from there down came with the mail, so a sender could have typed it. Zoho's line
 * must also name the same domain as the From address. Anything unclear is false, and then only the superadmin sees the mail.
 */
export function senderVerified(raw: string, from: string): boolean {
  const all = headerFields(raw);
  const first = all.findIndex((h) => h.name === "received");
  const results = all.slice(0, Math.max(0, first)).filter((h) => h.name === "authentication-results");
  if (results.length !== 1) return false;
  const v = results[0]!.value.toLowerCase();
  if (!/^mx\.zoho(mail)?\.[a-z.]{2,6}\s*;/.test(v)) return false;
  // Comments in brackets can quote the sender's own words.
  const plain = v.replace(/\([^()]*\)/g, " ");
  const dmarc = [...plain.matchAll(/(?:^|;)\s*dmarc=(\w+)([^;]*)/g)];
  if (dmarc.length !== 1 || dmarc[0]![1] !== "pass") return false;
  const domain = /\bheader\.from=<?(?:[^@\s>]+@)?([a-z0-9.-]+)>?/.exec(dmarc[0]![2]!)?.[1];
  const own = from.toLowerCase().split("@")[1];
  return Boolean(domain && own && domain === own);
}

/** Newsletters, bounces, out-of-office replies and other mail no person is waiting on. */
export function isAutomatic(raw: string): boolean {
  return headerFields(raw).some((h) =>
    (h.name === "auto-submitted" && !/^no\b/i.test(h.value)) || h.name === "list-id" || h.name === "list-unsubscribe" || h.name === "x-autoreply" ||
    h.name === "x-auto-response-suppress" || (h.name === "precedence" && /bulk|list|junk|auto/i.test(h.value)) || (h.name === "return-path" && /^<>\s*$/.test(h.value)));
}

export function zohoMail(cfg: ZohoConfig) {
  const doFetch = cfg.fetchImpl ?? fetch;
  if (!/^(com|in|eu|com\.au|jp|ca|sa)$/.test(cfg.dc)) throw new Error("ZOHO_DC must be the end of your Zoho address, such as in or com");
  const api = `https://mail.zoho.${cfg.dc}/api/accounts`;
  let token: string | null = null;
  const call = async (step: string, url: string, init: RequestInit = {}): Promise<unknown> => {
    let res: Response;
    try {
      res = await doFetch(url, { ...init, signal: AbortSignal.timeout(15_000), redirect: "error" });
    } catch {
      throw new Error(`the mailbox did not answer (${step})`);
    }
    if (!res.ok) throw new Error(`the mailbox refused (${step}, HTTP ${res.status})`);
    return res.json().catch(() => {
      throw new Error(`the mailbox answered something unreadable (${step})`);
    });
  };
  const signIn = async () => {
    const body = new URLSearchParams({ grant_type: "refresh_token", client_id: cfg.clientId, client_secret: cfg.clientSecret, refresh_token: cfg.refreshToken });
    const r = z.looseObject({ access_token: z.string().min(10).optional(), error: z.string().max(60).optional() })
      .parse(await call("sign-in", `https://accounts.zoho.${cfg.dc}/oauth/v2/token`, { method: "POST", body }));
    if (!r.access_token) throw new Error(`the mailbox key was refused (${(r.error ?? "no reason given").replace(/[^a-z_ ]/gi, "")})`);
    token = r.access_token;
  };
  const get = async (step: string, path: string) => {
    if (!token) await signIn();
    return call(step, `${api}${path}`, { headers: { Authorization: `Zoho-oauthtoken ${token}`, Accept: "application/json" } });
  };
  let account: Promise<string> | undefined;
  const accountId = () =>
    (account ??= get("account", "").then((r) => z.looseObject({ data: z.array(z.looseObject({ accountId: id })).min(1) }).parse(r).data[0]!.accountId));
  return {
    /** The newest mails to our three addresses that came in after `since`. */
    async recent(since: Date): Promise<MailSummary[]> {
      const q = "limit=50&start=1&sortBy=date&sortorder=false&includeto=true";
      const r = await get("list", `/${await accountId()}/messages/view?${q}`);
      const rows = z.looseObject({ data: z.array(z.unknown()).default([]) }).parse(r).data;
      const out: MailSummary[] = [];
      for (const row of rows) {
        const m = listed.safeParse(row);
        if (!m.success) continue;
        const mailbox = mailboxOf(`${m.data.toAddress},${m.data.ccAddress}`);
        const receivedAt = new Date(m.data.receivedTime);
        if (!mailbox || receivedAt <= since) continue;
        const from = /[^\s<>"',;:]+@[^\s<>"',;:]+/.exec(unescape(m.data.fromAddress))?.[0] ?? "";
        out.push({ messageId: m.data.messageId, folderId: m.data.folderId, from, name: unescape(m.data.sender).slice(0, 80), subject: unescape(m.data.subject), receivedAt, mailbox });
      }
      return out;
    },
    /** One mail, opened: its text and what Zoho recorded about its sender. */
    async open(m: MailSummary): Promise<IncomingMail> {
      const at = `/${await accountId()}/folders/${m.folderId}/messages/${m.messageId}`;
      const raw = z.looseObject({ data: z.looseObject({ headerContent: z.string() }) }).parse(await get("headers", `${at}/header?raw=true`)).data.headerContent;
      const automatic = isAutomatic(raw);
      const html = automatic ? "" : z.looseObject({ data: z.looseObject({ content: z.string() }) }).parse(await get("message", `${at}/content?includeBlockContent=false`)).data.content;
      const named = m.name.includes("@") ? "" : m.name;
      return {
        message_id: m.messageId, mailbox: m.mailbox, from_email: m.from.toLowerCase(), from_name: named, subject: m.subject.slice(0, 200),
        body: mailText(html).slice(0, 2000), received_at: m.receivedAt.toISOString(), verified: senderVerified(raw, m.from), automatic,
      };
    },
  };
}
