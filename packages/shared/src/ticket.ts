// A help ticket raised from Ada or the Help page (docs/ticket-handover.md): what each kind needs, and the text that is
// sent. The website builds the ticket; the agents (services/content) read the hand-over line. Pure, with no imports, so the
// browser can use it too.

export const TICKET_KINDS = ["payment", "site", "account", "certificate", "course", "other"] as const;
export type TicketKind = (typeof TICKET_KINDS)[number];

export const KIND_LABEL: Record<TicketKind, string> = {
  payment: "A payment, refund or invoice",
  site: "Something on the site isn't working",
  account: "My account or sign-in",
  certificate: "A certificate, mark or result",
  course: "A course, lesson or live class",
  other: "Something else",
};

export const DETAIL_KEYS = ["course", "paid_on", "reference", "amount", "page", "seen", "device", "change", "lesson"] as const;
export type DetailKey = (typeof DETAIL_KEYS)[number];
export type TicketDetails = Partial<Record<DetailKey, string>>;

/** `line` names the detail in the ticket. The Dispatcher sorts by words, so a line never names another kind's subject. */
export const DETAIL: Record<DetailKey, { label: string; line: string; hint: string }> = {
  course: { label: "Which course?", line: "Course", hint: "The name on the course page" },
  paid_on: { label: "When did you pay?", line: "Paid on", hint: "For example 14 Dec, about 6 PM" },
  reference: { label: "UPI or bank reference, or order number", line: "Payment reference", hint: "12 digits in your UPI app. Not your card number" },
  amount: { label: "How much?", line: "Amount", hint: "For example ₹4,999" },
  page: { label: "Which page or lesson?", line: "Page", hint: "Its name or address" },
  seen: { label: "What did you see?", line: "Seen on the screen", hint: "The exact words of any message on the screen" },
  device: { label: "Phone or computer, and which browser?", line: "Device", hint: "For example Android phone, Chrome" },
  change: { label: "What should change?", line: "What should change", hint: "What it says now, and what it should say" },
  lesson: { label: "Which lesson or class?", line: "Lesson", hint: "Its name, if it's about one" },
};

/** What a person needs to act on each kind, in the order asked. The rest of `asks` may stay empty. */
export const KIND_DETAILS: Record<TicketKind, { needs: DetailKey[]; asks: DetailKey[] }> = {
  payment: { needs: ["course", "paid_on", "reference"], asks: ["course", "paid_on", "reference", "amount"] },
  site: { needs: ["page", "seen", "device"], asks: ["page", "seen", "device"] },
  account: { needs: ["change"], asks: ["change"] },
  certificate: { needs: ["course", "change"], asks: ["course", "change"] },
  course: { needs: ["course"], asks: ["course", "lesson"] },
  other: { needs: [], asks: [] },
};

/** help_submit's limits. */
export const TICKET_SUBJECT = { min: 3, max: 120 } as const;
export const TICKET_BODY_MAX = 2000;
/** The person's own summary on the form. The Help page's form sends nothing else, so it may use more. */
export const SUMMARY_MAX = 900;
export const DETAIL_MAX = 160;

const has = (v: string | undefined): v is string => Boolean(v?.trim());

/** Needed details that are neither filled in nor marked "I don't have this". */
export function missingDetails(kind: TicketKind, details: TicketDetails, unknown: readonly DetailKey[] = []): DetailKey[] {
  return KIND_DETAILS[kind].needs.filter((k) => !has(details[k]) && !unknown.includes(k));
}

/** The line the agents look for: Ada already tried, so the ticket goes to a person and no agent answers it again. */
export const HANDED_OVER = "(Ada couldn't settle this. It needs a person.)";
export const handedOver = (body: string): boolean => body.includes(HANDED_OVER);

function luhn(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) d = d * 2 > 9 ? d * 2 - 9 : d * 2;
    sum += d;
  }
  return sum % 10 === 0;
}

/** Takes out card numbers and the values of passwords, codes and PINs. A 12-digit UPI reference stays. */
export function hideSecrets(text: string): string {
  // "My password is not accepted" gives nothing away.
  return text
    .replace(/\b(otp|one[- ]time (?:password|passcode|code)|sign[- ]?in code|password|passcode|pin|cvv)\b(\s*(?:is|was|:|=|-)\s*)(?!(?:not|never|no|wrong|incorrect|invalid|expired|rejected|refused|always|still|being|too|correct|working|late)\b)(\S+)/gi, (_m, w: string, sep: string) => `${w}${sep}[hidden]`)
    .replace(/\b(otp|pin|cvv)\s+(\d{3,8})\b/gi, (_m, w: string) => `${w} [hidden]`)
    .replace(/\b(?:\d[ -]?){12,18}\d\b/g, (m) => (luhn(m.replace(/\D/g, "")) ? "[card number hidden]" : m));
}

const line = (s: string) => s.replace(/\s+/g, " ").trim();
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

export type TicketInput = {
  kind: TicketKind;
  subject: string;
  summary: string;
  details?: TicketDetails;
  unknown?: readonly DetailKey[];
  /** The person's last message as they wrote it, beside a summary a model drafted. */
  said?: string | null;
  /** What Ada looked at, in words ("orders"). */
  checked?: readonly string[];
  /** True when Ada answered and couldn't settle it. */
  tried?: boolean;
  page?: string | null;
};

/**
 * The ticket as it is sent, within help_submit's limits. Ends with the page line the database's rules already know
 * (ops.help_critical). The person's repeated words are shortened first. `over` says by how many characters the summary itself
 * is too long, so the form can say so instead of cutting it.
 */
export function composeTicket(t: TicketInput): { subject: string; body: string; over: number } {
  const clean = (s: string) => hideSecrets(line(s));
  const details = KIND_DETAILS[t.kind].asks.flatMap((k) => {
    const v = t.details?.[k];
    if (has(v)) return [`- ${DETAIL[k].line}: ${cut(clean(v), DETAIL_MAX)}`];
    return t.unknown?.includes(k) ? [`- ${DETAIL[k].line}: don't have it`] : [];
  });
  const lines = [
    ...(details.length ? ["", "Details:", ...details] : []),
    ...(t.checked?.length ? ["", `Ada looked at: ${t.checked.join(", ")}.`] : []),
    ...(t.tried ? ["", HANDED_OVER] : []),
  ];
  const tail = lines.length ? `\n${lines.join("\n")}` : "";
  const page = t.page && /^\/[^\s()]*$/.test(t.page) ? `\n\n(Sent from the AI assistant on ${t.page.slice(0, 200)})` : "";
  const full = hideSecrets(t.summary.replace(/\r\n?/g, "\n").trim());
  const fits = TICKET_BODY_MAX - tail.length - page.length;
  const summary = cut(full, fits);
  const said = t.said ? clean(t.said) : "";
  const room = TICKET_BODY_MAX - summary.length - tail.length - page.length - 20;
  const own = said && !line(summary).includes(said) && room > 60 ? `\n\nIn my words: "${cut(said, Math.min(room - 16, 500))}"` : "";
  return { subject: cut(clean(t.subject), TICKET_SUBJECT.max), body: `${summary}${own}${tail}${page}`, over: Math.max(0, full.length - fits) };
}
