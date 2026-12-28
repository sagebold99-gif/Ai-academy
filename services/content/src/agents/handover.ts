import { handedOver } from "@academy/shared/ticket";
import type { Category } from "./contracts.js";
import { lessonFault } from "./handed/fault-check.js";
import { helpStep, type HelpStep } from "./office/route.js";
import type { TaskContext } from "./runtime.js";

/**
 * Who gets a screened help request. One raised after Ada tried goes to the Help desk, which passes it to the superadmin
 * with the look-ups beside it (support.ts); everything else goes by the front office's rules. The line it looks for is the
 * person's own text: written by hand, it only ever makes a request wait for a person. While lesson faults are handed over,
 * Ojas tests the lesson first, for both.
 */
export function nextStep(t: { subject: string; body: string; category: Category }, ctx: Pick<TaskContext, "on" | "office" | "handed">): HelpStep | "fault.check" {
  if (ctx.handed?.includes("fault.reply") && ctx.on?.includes("reliability") && lessonFault(t)) return "fault.check";
  return handedOver(t.body) ? "support.reply" : helpStep(t, ctx);
}
