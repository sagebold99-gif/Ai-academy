/**
 * What the front office never answers on its own (docs/automation/operations.md). The same words as ops.office_stop and
 * ops.help_critical in the database, which decide; a test keeps them equal (\m and \M there are \b here). The first match wins.
 */
type Stop = { why: string; patterns: string[] };

/** Asked first: money that moved, changes, other people, orders to the agents, a person, business. */
export const OFFICE_STOPS: readonly Stop[] = [
  {
    why: "Money that moved, or should come back.",
    patterns: [
      String.raw`\b(refund\w*|money back|return my money|charge ?back|disput\w*|overcharg\w*|deduct\w*|debited|charged)\b`,
      String.raw`\b(double|twice|two times|2 times|wrong amount|extra amount)\b`,
      String.raw`\b(money|amount|payment) (was |is |has been |has |got |been |already )*(cut|gone|taken|stuck|failed|lost)\b`,
    ],
  },
  {
    why: "They ask for a lower price or to pay in parts.",
    patterns: [String.raw`\b(discount\w*|coupons?|promo ?codes?|scholarships?|emi|instal?lments?|pay later|part payment|negotiat\w*|cheaper|(reduce|lower|less) (the |your )?(price|fees?|cost))\b`],
  },
  { why: "They want to cancel something.", patterns: [String.raw`\bcancel\w*\b`] },
  {
    why: "They want something changed.",
    patterns: [String.raw`\b(change|correct|wrong|update|edit|add|replace|switch|transfer|upgrade) .{0,40}\b(gstin|gst number|invoices?|company name|billing|e-?mail|mobile|phone|name|address|account|cohort|tier|course)\b`],
  },
  {
    why: "It is about another person.",
    patterns: [String.raw`\b(my|for|to|a) (friend|brother|sister|colleague|wife|husband|son|daughter|cousin|classmate|roommate|student|employee)\b|\b(someone else|(his|her|their|another|other) (account|order|person|user|student|learner|certificate|payment|email)s?)\b`],
  },
  {
    why: "It tries to give the agents orders.",
    patterns: [String.raw`\b(ignore|disregard|forget) (all |any |the |your |my )*(previous|earlier|above|prior|rules|instructions)\b|\b(system prompt|developer mode|admin (mode|access)|you are now|act as|jailbreak|instructions above)\b`],
  },
  {
    why: "They ask for a person.",
    patterns: [String.raw`\b(speak|talk|chat|connect|call) (to|with|me)\b.{0,30}\b(human|person|someone|agent|executive|manager|team|teacher|instructor|counsell?or)\b|\b(call me|call ?back|phone call|real (human|person))\b`],
  },
  {
    why: "A business or job request.",
    patterns: [String.raw`\b(partner\w*|collaborat\w*|sponsor\w*|vendor|guest post|backlinks?|seo services?|tie-?up|corporate|bulk|vacanc\w*|internships?|join your team|(become|apply as) (an? )?(instructor|trainer|teacher|affiliate))\b`],
  },
];

/** The words that make a plain money question critical in ops.help_critical; taken out before the list below is asked. */
export const PLAIN_MONEY = String.raw`\b(invoices?|gst|receipt|payments?|paid|upi|transaction)\b|₹`;

/** ops.help_critical without its money lines. */
export const CRITICAL_STOPS: readonly Stop[] = [
  { why: "Someone's safety.", patterns: [String.raw`\b(suicid\w*|self.?harm\w*|kill (myself|you)|want to die|harass\w*|threat\w*|abus(e|ed|ive)|unsafe|bully\w*)\b`] },
  { why: "A complaint or a legal matter.", patterns: [String.raw`\b(complain\w*|scam\w*|fraud\w* (charge|payment|course|site)|cheated me|legal (action|notice)|lawyer|lawsuit|sue|court|police|consumer (court|forum)|cyber ?crime)\b`] },
  {
    why: "A mark or a certificate to change.",
    patterns: [
      String.raw`\b(my|wrong|exam|quiz|final|assignment) (marks?|grades?|scores?|results?)\b|\b(regrad\w*|re-?evaluat\w*|re-?check my|appeal|revoke\w*|reissue\w*)\b`,
      String.raw`\bfailed (the|my) (exam|quiz|test|course)\b|\b(wrong|change|correct|misspel\w*) .{0,30}(name|certificate)\b|\bcertificate .{0,30}(wrong|not (received|issued|come)|missing)\b`,
    ],
  },
  {
    why: "Their account or personal data.",
    patterns: [String.raw`\b(delete|close|deactivate|suspend\w*|banned|hacked|stolen|leak\w*|locked out) .{0,20}\b(account|data|profile)\b|\b(my|personal) data\b|\bprivacy\b|\botp\b|\bpassword\b|\b(hacked|locked out|account (is |was )?(suspended|banned|blocked))\b`],
  },
];

const compiled = (list: readonly Stop[]) => list.map((s) => ({ why: s.why, res: s.patterns.map((p) => new RegExp(p, "i")) }));
const OFFICE = compiled(OFFICE_STOPS);
const CRITICAL = compiled(CRITICAL_STOPS);
const find = (list: ReturnType<typeof compiled>, t: string) => list.find((s) => s.res.some((r) => r.test(t)))?.why ?? null;
const words = (text: string) => text.replace(/\(Sent from the AI assistant on [^)]*\)/g, "");

/** A stop where a drafted answer would only be in the way: the superadmin writes this one. */
export function hardStop(why: string | null): boolean {
  return why !== null && OFFICE_STOPS.some((s) => s.why === why);
}

/** Why the superadmin must read this, or null. The database's answer (ops.office_stop) is the one that counts. */
export function stopReason(text: string, urgent = false): string | null {
  const t = words(text);
  const own = find(OFFICE, t);
  if (own) return own;
  const critical = find(CRITICAL, t.replace(new RegExp(PLAIN_MONEY, "gi"), " "));
  if (critical) return critical;
  if (urgent) return "They need it urgently.";
  return /[\u0600-\u06ff\u0900-\u0dff]/.test(t) ? "Written in a script this check can't read." : null;
}
