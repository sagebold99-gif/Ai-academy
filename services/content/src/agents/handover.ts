import { handedOver } from "@academy/shared/ticket";
import type { Category } from "./contracts.js";
import { helpStep, type HelpStep } from "./office/route.js";
import type { TaskContext } from "./runtime.js";

/**
 * Who gets a screened help request. One raised after Ada tried goes to the Help desk, which passes it to the superadmin
 * with the look-ups beside it (support.ts); everything else goes by the front office's rules. The line it looks for is the
 * person's own text: written by hand, it only ever makes a request wait for a person.
 */
export function nextStep(t: { subject: string; body: string; category: Category }, ctx: Pick<TaskContext, "on" | "office">): HelpStep {
  return handedOver(t.body) ? "support.reply" : helpStep(t, ctx);
}
