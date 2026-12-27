import { CATEGORIES, dispatchAnswer, intakeHelpInput, type Category } from "./contracts.js";
import { askModel, DATA_RULE } from "./model.js";
import type { Handler } from "./runtime.js";
import { helpStep } from "./office/route.js";
import type { LlmOptions } from "../llm.js";
import { withPersona } from "@academy/shared/personas";

export const DISPATCH_PROMPT = "dispatch@2";

/**
 * Fixed rules, checked in this order; the first match decides. Money comes first so a billing question is never
 * filed as something else. The model is asked only when no rule matches, and only picks a label from the list.
 */
export const CATEGORY_RULES: { category: Category; pattern: RegExp }[] = [
  { category: "billing", pattern: /\b(refund|invoice|gst|payment|paid|pay|charged|charge|upi|price|receipt|razorpay|money)\b/i },
  { category: "account", pattern: /\b(password|sign[ -]?in|log[ -]?in|otp|magic link|email address|delete my account|account)\b/i },
  { category: "instructor", pattern: /\b(instructor|teach|my students|publish my course|course builder)\b/i },
  { category: "technical", pattern: /\b(error|bug|crash|blank|not load(ing)?|doesn'?t load|does not load|broken|404|500|stuck|freez)/i },
  { category: "course", pattern: /\b(lesson|quiz|exam|certificate|module|course|assignment|tutor)\b/i },
];

export const URGENT_PATTERN = /\b(urgent|asap|immediately|exam (is )?today|charged twice|double charged|locked out|can'?t access)\b/i;

/** Someone asking to have a named lesson explained. */
const LESSON_HELP = /\b(understand|explain|confus(ed|ing)|simpl[ey]|simpler|example)\b/i;
const LESSON_PATH = /\/learn\/[a-z0-9-]+\/[a-z0-9-]+/;
/** Words that are about the person's own money, account or a fault, even next to a lesson question. */
const NOT_ABOUT_THE_LESSON =
  /\b(refund|invoice|gst|payments?|paid|charged|upi|razorpay|receipt|password|sign[ -]?in|log[ -]?in|otp|magic link|email address|my account|not load(ing)?|doesn'?t load|does not load|crash|blank|broken|stuck|404|500)\b/i;

/** "Explain this lesson" stays a lesson question when it only mentions a word like price or account. */
export const isLessonHelp = (text: string): boolean => LESSON_PATH.test(text) && LESSON_HELP.test(text) && !NOT_ABOUT_THE_LESSON.test(text);

export function ruleCategory(text: string): Category | null {
  if (isLessonHelp(text)) return "course";
  return CATEGORY_RULES.find((r) => r.pattern.test(text))?.category ?? null;
}

export const DISPATCH_SYSTEM = withPersona("dispatcher", [
  "You sort help requests for an online AI academy into one category.",
  DATA_RULE,
  `Categories: ${CATEGORIES.join(", ")}.`,
  "account: signing in, email, profile. course: lessons, quizzes, exams, certificates. billing: payments, invoices,",
  "refunds. technical: something on the site does not work. instructor: teaching or building a course. other: anything else.",
  'Reply with one JSON object and nothing else: {"category": one of the categories, "urgent": true or false}.',
  "urgent is true only when the person cannot use something they need today.",
].join("\n"));

/**
 * The Dispatcher (executive office): screens a new help ticket and routes it to the Help desk with its category.
 * With no model available it still routes, by rules alone (unmatched tickets become "other"). While Trust and safety
 * is on, the ticket goes to it first (safety.screen), and it passes clean tickets on to the Help desk.
 */
export function dispatchHandler(llm: LlmOptions | null): Handler {
  return async (task, ctx) => {
    const t = intakeHelpInput.parse(task.input);
    const text = `${t.subject}\n${t.body}`;
    let category = ruleCategory(text);
    let urgent = URGENT_PATTERN.test(text);
    let method: "rule" | "model" | "default" = category ? "rule" : "default";
    let model: string | null = null;
    if (!category && llm) {
      const a = await askModel({ llm, system: DISPATCH_SYSTEM, user: JSON.stringify({ subject: t.subject, message: t.body }), schema: dispatchAnswer });
      category = a.value.category;
      urgent = urgent || a.value.urgent;
      model = a.model;
      method = "model";
    }
    const final: Category = category ?? "other";
    return {
      output: { category: final, urgent, method, _meta: { prompt: DISPATCH_PROMPT, route: method === "model" ? llm?.model ?? null : null, model } },
      handoffs: [{ type: ctx.on?.includes("trust-safety") ? "safety.screen" : helpStep({ ...t, category: final }, ctx), input: { ...t, category: final, urgent } }],
    };
  };
}
