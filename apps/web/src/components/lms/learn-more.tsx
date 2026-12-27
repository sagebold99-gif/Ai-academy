"use client";
import { useState, useTransition } from "react";
import { BookOpen, ExternalLink, Hammer, PlayCircle, X } from "lucide-react";
import { findLessonResources, hideLessonResource } from "@/app/learn/actions";
import { idleState } from "@/lib/action-state";
import type { LearnKind } from "@/lib/ada/types";
import type { LessonResource } from "@/lib/database.types";
import { cn } from "@/lib/utils";

const KIND = {
  read: { label: "Read", Icon: BookOpen, looking: "Ada is looking for something good to read…", none: "Ada found nothing to read that fits this lesson yet." },
  watch: { label: "Watch", Icon: PlayCircle, looking: "Ada is looking for videos…", none: "Ada found no video that fits this lesson yet." },
  try: { label: "Try it", Icon: Hammer, looking: "Ada is looking for something to practise with…", none: "Ada found no practice that fits this lesson yet." },
} as const satisfies Record<LearnKind, unknown>;

const form = (fields: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
};

/**
 * Pick how you like to learn and Ada finds web resources of that kind for the lesson. She opens each link before it
 * shows (services/content/src/agents/resources.ts). `compact`: under one of her answers in the chat.
 */
export function LearnMore({ lessonId, kinds, found = [], canRemove = false, compact = false }: {
  lessonId: string; kinds: LearnKind[]; found?: LessonResource[]; canRemove?: boolean; compact?: boolean;
}) {
  const [items, setItems] = useState<LessonResource[]>(found);
  const [picked, setPicked] = useState<LearnKind | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (kinds.length === 0) return null;

  const pick = (kind: LearnKind) => {
    setPicked(kind);
    setNote(null);
    start(async () => {
      const r = await findLessonResources(idleState, form({ lessonId, kind })).catch(() => null);
      if (r?.status === "ok" && r.data) {
        const got = r.data;
        setItems((old) => [...old.filter((x) => x.kind !== kind), ...got.items]);
        if (got.items.length === 0) {
          setNote(got.state === "waiting" ? "Ada found some. A person checks them first, then they show here."
            : got.state === "looking" ? "Ada is still looking. Please check again in a few minutes." : KIND[kind].none);
        }
      } else {
        setNote(r?.status === "error" ? r.message : "That didn't work. Please try again.");
      }
    });
  };
  const remove = (id: string) =>
    start(async () => {
      const r = await hideLessonResource(idleState, form({ resourceId: id })).catch(() => null);
      if (r?.status === "ok") setItems((old) => old.filter((x) => x.id !== id));
      else setNote("It wasn't removed. Please try again.");
    });
  const shown = picked ? items.filter((r) => r.kind === picked) : items;

  return (
    <section aria-label="More ways to learn this" className={cn("flex flex-col gap-2.5 rounded-xl border border-border", compact ? "p-2.5" : "p-4")}>
      <div>
        <p className={cn("font-semibold", compact ? "text-xs" : "text-sm")}>More ways to learn this</p>
        {!compact && <p className="text-xs text-muted-foreground">Pick how you like to learn. Ada finds free pages from sites we trust and checks that each one opens.</p>}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {kinds.map((k) => {
          const { label, Icon } = KIND[k];
          return (
            <button key={k} type="button" disabled={pending} aria-pressed={picked === k} onClick={() => pick(k)}
              className={cn("inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60",
                picked === k ? "border-primary bg-primary/10 text-primary" : "border-border hover:border-primary/50 hover:bg-primary/5")}>
              <Icon className="size-3.5" aria-hidden /> {label}
            </button>
          );
        })}
      </div>
      <p role="status" className="text-xs text-muted-foreground empty:hidden">{pending && picked ? KIND[picked].looking : note}</p>
      {shown.length > 0 && (
        <ul className="flex flex-col gap-2">
          {shown.map((r) => (
            <li key={r.id} className="flex items-start gap-2 text-sm">
              <div className="min-w-0 flex-1">
                <a href={r.url} target="_blank" rel="noopener noreferrer" className="inline-flex max-w-full items-center gap-1.5 font-medium text-primary hover:underline">
                  <ExternalLink className="size-3.5 shrink-0" aria-hidden /><span className="truncate">{r.title}</span>
                </a>
                <p className="text-xs text-muted-foreground">{r.source}{r.why ? `. ${r.why}` : ""}</p>
              </div>
              {canRemove && (
                <button type="button" disabled={pending} onClick={() => remove(r.id)} aria-label={`Remove ${r.title}`} title="Remove for everyone"
                  className="grid size-6 shrink-0 place-items-center rounded text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <X className="size-3.5" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
