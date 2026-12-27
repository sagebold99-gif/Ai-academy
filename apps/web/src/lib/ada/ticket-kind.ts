import type { TicketKind } from "@academy/shared/ticket";

/** A ticket's kind by fixed words, for when no model can say. The person can change it on the form. */
const KIND_RULES: [TicketKind, RegExp][] = [
  ["payment", /\b(refund\w*|money|paid|pay|payments?|charged|deducted|debited|upi|invoices?|gst|receipt|coupons?|order)\b/i],
  ["certificate", /\b(certificates?|marks?|grades?|scores?|results?)\b/i],
  ["account", /\b(accounts?|sign[ -]?in|log[ -]?in|password|email address|my (name|data|profile))\b/i],
  ["site", /\b(error|bug|broken|crash\w*|blank|load\w*|stuck|work(s|ing)?|video|button|page)\b/i],
  ["course", /\b(courses?|lessons?|class(es)?|cohort|quiz\w*|assignments?)\b/i],
];
export const kindOf = (text: string): TicketKind => KIND_RULES.find(([, re]) => re.test(text))?.[0] ?? "other";
