import type { Category } from "../contracts.js";
import type { TaskContext } from "../runtime.js";

/**
 * Who gets a screened help request: the Finance clerk for money, Learner success for signing in, starting, progress,
 * certificates and live classes, and the Help desk for everything else (lessons, faults, anything unclear). Fixed rules, so
 * the same words always go the same way. A wrong turn costs one step: both agents pass on what isn't theirs.
 */
const ONBOARDING = /\b(sign(ing)?[ -]?(in|up)|log(ging)?[ -]?in|register|get(ting)? started|how (do|can|should) i (start|begin|join|continue|resume)|where (are|is|can i (find|see)) my (courses?|class(es)?|certificates?|lessons?)|my (progress|courses)|(find|see|open|reach) my courses?|(last|next) lesson|lessons? (are )?left|office hours?|how (far|many lessons)|certificates?|live class(es)?|next class|class (time|timing|schedule)|enrol\w*)\b/i;
const PRESALE = /\b(price|cost|fees?|how much|buy|purchase|free course|(which|what) (other |more )?courses|course list|beginners?|too (advanced|hard|difficult) for me|okay for me|cohort|placement|(get|give|find|guarantee) (me |us )?(a |any )?jobs?|job (guarantee|after|assistance))\b/i;
/** Asked on a lesson page, or about what a lesson says: the Help desk has the lesson. */
const LESSON = /\/learn\/|\b(explain|understand|meaning of|what (is|does|are) (a|an|the)?\s*\w+ (mean|do)|example of)\b/i;

export type HelpStep = "payment.answer" | "onboarding.answer" | "support.reply";

export function helpStep(t: { subject: string; body: string; category: Category }, ctx: Pick<TaskContext, "on" | "office">): HelpStep {
  if (!ctx.office) return "support.reply";
  const on = (a: string) => ctx.on?.includes(a) ?? false;
  const text = `${t.subject}\n${t.body}`;
  if (t.category === "billing") return on("finance-clerk") ? "payment.answer" : "support.reply";
  if (LESSON.test(text) || !on("learner-success")) return "support.reply";
  if (t.category === "account" || ONBOARDING.test(text) || PRESALE.test(text)) return "onboarding.answer";
  return "support.reply";
}
