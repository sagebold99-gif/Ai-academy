import type { OwnerBrief } from "../contracts.js";
import { askModel, DATA_RULE } from "../model.js";
import type { Handler } from "../runtime.js";
import { nextStep } from "../handover.js";
import type { LlmOptions } from "../../llm.js";
import { safetyAnswer, safetyScreenInput, type SafetyLabel, type SafetyScreenInput, type Section } from "./contracts.js";
import { withPersona } from "@academy/shared/personas";

export const SAFETY_PROMPT = "safety-screen@2";

/**
 * Trust and safety (platform operations): screens a help ticket between the Dispatcher and the Help desk.
 * Code rules first: personal data is hidden in the text passed on, and spam, abuse and self-harm are flagged. Then the
 * private model picks one label from a fixed list; the stricter of the two wins. A clean ticket goes on to the Help
 * desk with the hidden version; anything else is held for the superadmin (safety.hold).
 */

export type SafetyFlag =
  | "card" | "id_number" | "pan" | "email" | "phone" | "secret"
  | "links" | "spam_words" | "abuse" | "self_harm";

export const FLAG_WORDS: Record<SafetyFlag, string> = {
  card: "a card number",
  id_number: "an Aadhaar-like 12-digit number",
  pan: "a PAN",
  email: "an email address",
  phone: "a phone number",
  secret: "a password, OTP or PIN",
  links: "several links",
  spam_words: "spam words (crypto, loans, betting and the like)",
  abuse: "abusive words",
  self_harm: "words about self-harm",
};

/** Luhn check for card numbers. */
export function luhn(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return digits.length >= 13 && sum % 10 === 0;
}

const SECRET_WORD = /\b(otp|one[- ]time (?:pass(?:word|code)|code)|password|passcode|pin|cvv|upi pin)\b/i;
const SECRET_VALUE = /\b(otp|one[- ]time (?:pass(?:word|code)|code)|password|passcode|pin|cvv)\b(\s*(?:is|was|:|=|-)\s*)(?!(?:not|never|no|wrong|incorrect|invalid|expired|rejected|refused|always|still|being|too|correct|working|late)\b)(\S+)/gi;
const SECRET_DIGITS = /\b(otp|pin|cvv)\s+(\d{3,8})\b/gi;
const CARD = /\b(?:\d[ -]?){12,18}\d\b/g;
// Not part of a longer run of digit groups (a card number that failed Luhn, an order number), and not a UPI reference,
// which also has 12 digits and is what a person needs to find a payment.
const AADHAAR = /(?<!\d[ -]?)(?<!\b(?:utr|rrn|reference|ref)(?: ?(?:no|number|id))?\.?(?: is)?[ :#-]{0,3})\b[2-9]\d{3}[ -]?\d{4}[ -]?\d{4}\b(?![ -]?\d)/gi;
const PAN = /\b[A-Z]{5}\d{4}[A-Z]\b/gi;
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE_IN = /(?:\+91[\s-]?|\b0)?(?<!\d[ -]?)\b[6-9]\d{4}[\s-]?\d{5}\b(?![ -]?\d)/g;
const PHONE_INTL = /\+\d{1,3}[\s-]?\d[\d\s-]{6,13}\d\b/g;
const LINK = /\bhttps?:\/\/\S+|\bwww\.\S+/gi;
const SPAM_WORDS = /\b(crypto|bitcoin|btc|forex|loans?|betting|casino|lottery|jackpot|double your money|earn money|work from home|followers|click here|guaranteed returns?)\b/gi;
const ABUSE = /\b(fuck\w*|motherfucker\w*|bitch\w*|bastard|asshole|dickhead|chutiya|madarchod|bhenchod|behenchod|bhosdi\w*|randi|harami|gaand)\b|\b(?:i will|i'll|gonna) (?:kill|hurt|beat) (?:you|u)\b/i;
const SELF_HARM = /\b(kill(?:ing)? myself|end(?:ing)? my life|suicid\w*|want to die|wanna die|self[- ]?harm\w*|hurt(?:ing)? myself|cut(?:ting)? myself|no reason to live|better off dead)\b/i;

/** Hides personal data. Returns the new text and which kinds were found. */
export function redact(text: string): { text: string; found: SafetyFlag[] } {
  const found = new Set<SafetyFlag>();
  let t = text;
  if (SECRET_WORD.test(t)) found.add("secret");
  t = t.replace(SECRET_VALUE, (_m, w: string, sep: string) => `${w}${sep}[hidden]`);
  t = t.replace(SECRET_DIGITS, (_m, w: string) => `${w} [hidden]`);
  t = t.replace(EMAIL, () => (found.add("email"), "[email]"));
  t = t.replace(CARD, (m) => {
    const digits = m.replace(/\D/g, "");
    if (digits.length >= 13 && digits.length <= 19 && luhn(digits)) {
      found.add("card");
      return "[card number]";
    }
    return m;
  });
  t = t.replace(AADHAAR, () => (found.add("id_number"), "[ID number]"));
  t = t.replace(PAN, () => (found.add("pan"), "[PAN]"));
  t = t.replace(PHONE_INTL, () => (found.add("phone"), "[phone]"));
  t = t.replace(PHONE_IN, () => (found.add("phone"), "[phone]"));
  return { text: t, found: [...found] };
}

/** Spam, abuse and self-harm, by fixed rules. */
export function riskFlags(text: string): SafetyFlag[] {
  const flags: SafetyFlag[] = [];
  const links = (text.match(LINK) ?? []).length;
  const words = new Set((text.match(SPAM_WORDS) ?? []).map((w) => w.toLowerCase())).size;
  if (links >= 3) flags.push("links");
  if (words >= 2 || (words >= 1 && links >= 1)) flags.push("spam_words");
  if (ABUSE.test(text)) flags.push("abuse");
  if (SELF_HARM.test(text)) flags.push("self_harm");
  return flags;
}

export function codeLabel(flags: SafetyFlag[]): SafetyLabel {
  if (flags.includes("self_harm")) return "self_harm";
  if (flags.includes("abuse")) return "abuse";
  if (flags.includes("links") || flags.includes("spam_words")) return "spam";
  return "ok";
}

const RANK: Record<SafetyLabel, number> = { ok: 0, spam: 1, other_risk: 2, abuse: 3, self_harm: 4 };
export const stricter = (a: SafetyLabel, b: SafetyLabel): SafetyLabel => (RANK[b] > RANK[a] ? b : a);

export const SAFETY_SYSTEM = withPersona("trust-safety", [
  "You screen help requests sent to an online AI academy before a support agent answers them.",
  DATA_RULE,
  "Personal details in the text are already hidden as [card number], [phone] and the like; that is fine.",
  "Pick exactly one label:",
  "ok: an ordinary question or complaint, even an angry or rude one.",
  "spam: advertising, scams, offers or link lists that are not a real request for help.",
  "abuse: insults, harassment, threats or hate aimed at people.",
  "self_harm: the writer mentions hurting or killing themselves, or wanting to die.",
  "other_risk: anything else a person should read first (fraud, legal threats, someone else's private data, a child at risk).",
  'Reply with one JSON object and nothing else: {"label": one of ok, spam, abuse, self_harm, other_risk}.',
].join("\n"));

const HOLD_TITLE: Record<Exclude<SafetyLabel, "ok">, string> = {
  self_harm: "Mentions self-harm",
  abuse: "Abusive message",
  spam: "Looks like spam",
  other_risk: "Needs your eye first",
};

/** The brief and sections for a held ticket (Admin > Approvals). */
export function holdInput(t: SafetyScreenInput, label: Exclude<SafetyLabel, "ok">, flags: SafetyFlag[], redacted: boolean, modelLabel: SafetyLabel | null) {
  const risk: OwnerBrief["risk"] = label === "self_harm" || label === "abuse" ? "high" : "medium";
  const why = flags.filter((f) => !["card", "id_number", "pan", "email", "phone", "secret"].includes(f)).map((f) => FLAG_WORDS[f]);
  const summary = label === "self_harm"
    ? "This message mentions self-harm. Please read it and reply yourself from Admin > Help, kindly and soon; you could mention India's Tele-MANAS helpline (14416). Approve closes the ticket with no reply."
    : `Trust and safety held this help request (${HOLD_TITLE[label].toLowerCase()}). Approve closes it with no reply or email; Send back with a note lets the Help desk draft a reply.`;
  const sections: Section[] = [
    {
      label: "Why it is held",
      text: [
        why.length ? `The rules found ${why.join(", ")}.` : "The rules found nothing; the model's label decided.",
        modelLabel ? `The model's label: ${modelLabel}.` : "The model was not asked.",
      ].join(" "),
    },
    { label: "What they wrote (personal details hidden)", text: `${t.subject}\n\n${t.body}`.slice(0, 3000) },
  ];
  if (redacted) {
    const hidden = flags.filter((f) => ["card", "id_number", "pan", "email", "phone", "secret"].includes(f)).map((f) => FLAG_WORDS[f]);
    sections.push({ label: "Personal details hidden", text: `The text above and anything passed on hides ${hidden.join(", ")}. The original stays on the ticket in Admin > Help.` });
  }
  sections.push({
    label: "Your choices",
    text: "Approve: the ticket is closed with no reply and no email. Send back with a note: the Help desk drafts a reply using your note, and the draft comes back to you. Reject: nothing happens and the ticket stays open in Admin > Help, where you can answer it yourself.",
  });
  return {
    ...t,
    safety_flags: flags,
    safety_label: label,
    to: "The person who asked for help",
    owner_brief: { title: `${HOLD_TITLE[label]}: "${t.subject}"`.slice(0, 120), summary: summary.slice(0, 600), risk },
    sections,
  };
}

export function safetyHandler(llm: LlmOptions): Handler {
  return async (task, ctx) => {
    const t = safetyScreenInput.parse(task.input);
    const s = redact(t.subject);
    const b = redact(t.body);
    const piiFlags = [...new Set([...s.found, ...b.found])];
    const risk = riskFlags(`${t.subject}\n${t.body}`);
    const flags = [...piiFlags, ...risk];
    const redacted = s.text !== t.subject || b.text !== t.body;
    let body = b.text.slice(0, 2000);
    if (body.length < 10) body = `${body} (personal details hidden)`;
    const subject = (s.text.length >= 3 ? s.text : `${s.text} (hidden)`).slice(0, 120);
    const byCode = codeLabel(risk);
    let modelLabel: SafetyLabel | null = null;
    let model: string | null = null;
    // Nothing is stricter than self-harm, so the model is not asked then.
    if (byCode !== "self_harm") {
      const a = await askModel({ llm, system: SAFETY_SYSTEM, schema: safetyAnswer, user: JSON.stringify({ subject, message: body }) });
      modelLabel = a.value.label;
      model = a.model;
    }
    const label = modelLabel ? stricter(byCode, modelLabel) : byCode;
    const routed = { ticket_id: t.ticket_id, user_id: t.user_id, subject, body, category: t.category, urgent: t.urgent };
    const output = {
      label, code_label: byCode, model_label: modelLabel, flags, redacted, held: label !== "ok",
      _meta: { prompt: SAFETY_PROMPT, route: modelLabel ? llm.model : null, model },
    };
    if (label === "ok") {
      return { output, handoffs: [{ type: nextStep(routed, ctx), input: { ...routed, safety_flags: flags } }] };
    }
    return { output, handoffs: [{ type: "safety.hold", input: holdInput(routed, label, flags, redacted, modelLabel) }] };
  };
}
