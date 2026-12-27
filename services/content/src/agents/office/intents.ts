import { z } from "zod";
import { withPersona, type PersonaKey } from "@academy/shared/personas";
import { DATA_RULE } from "../model.js";

/**
 * What a person asks for, as labels from a fixed list. This is all a model decides in the front office: the answer to each
 * label is a fixed text filled from the database (replies.ts).
 */
export const ASK_TEXT = {
  order_status: "whether their order or payment went through, or its state (paid, waiting, expired)",
  invoice: "where to find or download the invoice, bill or receipt of an order",
  access_missing: "they bought or joined a course but can't see it or open it",
  pay_again: "an order expired or was left unpaid, and they want to pay now",
  how_to_pay: "how buying a course works",
  price: "what a course costs, or the GST on it",
  course_list: "which courses the academy has",
  course_info: "a course's level, number of lessons, or whether it suits a beginner",
  free_course: "whether there is a free course",
  cohort: "the live cohort: its price or start date",
  sign_in: "how to sign up or sign in, or the sign-in code didn't come",
  how_to_start: "how to start or go on with a course, or where their courses are",
  progress: "how far they are in a course, or which lesson is next",
  certificate: "how to get, find or download their certificate, or what is still missing for it",
  certificate_check: "how to check that someone's certificate is real",
  live_class: "when their next live class is",
  jobs: "whether the academy gives a job, a placement or an interview",
  needs_person: "a change, a refund, a complaint, or anything only a person can do or decide",
  other: "anything else: a lesson's content, something broken on the site, a question no label above fits",
} as const;
export type Ask = keyof typeof ASK_TEXT;
export const ASKS = Object.keys(ASK_TEXT) as [Ask, ...Ask[]];

export const asksAnswer = z.object({ asks: z.array(z.enum(ASKS)).min(1).max(6) });
export const ASKS_PROMPT = "office-asks@1";

/** The same instructions for the three agents that answer; only the persona differs. */
export function asksSystem(agent: PersonaKey): string {
  return withPersona(agent, [
    "You read one message sent to an online AI academy and name what the person asks for. You don't answer it: fixed replies",
    "are filled from the records for each label you pick.",
    DATA_RULE,
    "Labels:",
    ...ASKS.map((k) => `- ${k}: ${ASK_TEXT[k]}`),
    "Pick every label that fits something they really ask for, in their order, and no others. Usually that is one label.",
    "Background they mention without asking about it gets no label.",
    "If any part fits no label, add other. If any part needs a person to act or decide, add needs_person.",
    'Reply with one JSON object and nothing else: {"asks": ["label", ...]}.',
  ].join("\n"));
}

export const secondLook = z.object({
  asks_for: z.array(z.string().max(200)).max(6).default([]),
  missing: z.array(z.string().max(200)).max(6).default([]),
  wants_action: z.boolean(),
});
export const SECOND_LOOK_PROMPT = "facts-check@2";
export const SECOND_LOOK_SYSTEM = withPersona("quality-gate", [
  "You check a reply an online AI academy is about to send. The facts in it come from the academy's records and are right.",
  "Your job is only to check that it answers what the person asked.",
  DATA_RULE,
  "First list in asks_for each thing the person asks, in a few words each. Then, for each one, look for its answer in the reply.",
  "A page or button that gives them what they asked for counts as an answer. So does a plain no.",
  "List in missing every asked thing the reply does not answer. Leave it empty when the reply answers them all.",
  "Don't list things the person didn't ask, and don't judge the style.",
  "wants_action is true only if they ask the academy to do something for them (give money back, change or delete something,",
  "call them), or if they are making a complaint. Asking a question is not an action. Asking us to send or share something",
  "is not one either when the reply says where they can open or download it themselves.",
  'Reply with one JSON object and nothing else: {"asks_for": ["..."], "missing": ["..."], "wants_action": true or false}.',
].join("\n"));
