import type { HelpArticle } from "./knowledge";
import type { AdaAudience } from "./types";

// Ada's answer without a model: for signed-out visitors, when the owner's switch is off, and when the hub is out of
// calls. Built from the help articles alone, so it is always true and costs nothing. Pure: tests/ada-fallback.test.ts.

export type FallbackReason = "visitor" | "off" | "busy" | "failed";

const LEAD: Record<FallbackReason, string> = {
  visitor: "",
  off: "",
  busy: "I'm answering a lot of questions right now, so here is what our help pages say.\n\n",
  failed: "I couldn't write a full answer just now, so here is what our help pages say.\n\n",
};

export function fallbackAnswer(articles: readonly HelpArticle[], audience: AdaAudience, reason: FallbackReason): string {
  const tail =
    audience === "visitor"
      ? "\n\nSign in and I can also look at your own courses, orders and certificates. You can reach the team on the [Contact](/contact) page."
      : "";
  if (articles.length === 0) {
    const none = audience === "visitor"
      ? "I couldn't find that in our help pages."
      : "I couldn't find that in our help pages. You can send it to the team as a help request, and a person will reply.";
    return LEAD[reason] + none + tail;
  }
  const [top, ...rest] = articles;
  const more = rest.length ? `\n\nRelated: ${rest.map((a) => `[${a.title}](${a.href})`).join(", ")}.` : "";
  return `${LEAD[reason]}**${top.title}.** ${top.body}\n\n[Go to the page](${top.href})${more}${tail}`;
}

/** When the hub can't answer a question about the open lesson. Help articles would not help here. */
export const lessonBusy = (title: string): string =>
  `I can't write an explanation of "${title}" right now. Please ask me again in a few minutes. ` +
  "If you'd rather not wait, send your question to the help desk below: they answer from the lesson too.";
