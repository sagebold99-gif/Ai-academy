"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { ExternalLink } from "lucide-react";
import { setPracticeDone } from "@/app/(app)/dashboard/coding/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label, NativeSelect } from "@/components/ui/input";
import { idleState } from "@/lib/action-state";
import { COURSES, LEVELS, NO_FILTER, SITES, TOPICS, filterProblems, type Filter, type TopicId } from "@/lib/practice/problems";
import { cn } from "@/lib/utils";

const FILTERS: { key: keyof Filter; label: string; any: string; options: [string, string][] }[] = [
  { key: "course", label: "Course", any: "Every course", options: Object.entries(COURSES) },
  { key: "topic", label: "Topic", any: "Every topic", options: Object.entries(TOPICS).map(([k, t]) => [k, t.name]) },
  { key: "level", label: "Level", any: "Every level", options: Object.entries(LEVELS) },
  { key: "site", label: "Site", any: "Every site", options: Object.entries(SITES).map(([k, s]) => [k, s.name]) },
];

/** `initial` is null for visitors who aren't signed in: they see the list without tick boxes. */
export function PracticeList({ done: initial }: { done: string[] | null }) {
  const [filter, setFilter] = useState<Filter>(NO_FILTER);
  const [done, setDone] = useState(() => new Set(initial ?? []));
  const [error, setError] = useState<string | null>(null);
  const shown = useMemo(() => filterProblems(filter), [filter]);
  const topics = (Object.keys(TOPICS) as TopicId[]).map((t) => ({ id: t, list: shown.filter((p) => p.topic === t) })).filter((t) => t.list.length);

  const mark = (id: string, on: boolean) => setDone((s) => {
    const next = new Set(s);
    if (on) next.add(id); else next.delete(id);
    return next;
  });
  // Shows the tick at once and takes it back when the save fails.
  async function toggle(id: string, on: boolean) {
    mark(id, on);
    setError(null);
    const fd = new FormData();
    fd.set("problem", id);
    fd.set("done", String(on));
    const r = await setPracticeDone(idleState, fd).catch(() => ({ status: "error" as const, message: "Not saved. Check your connection and try again." }));
    if (r.status === "error") {
      mark(id, !on);
      setError(r.message);
    }
  }

  return (
    <div className="flex flex-col gap-8">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {FILTERS.map((f) => (
          <div key={f.key} className="flex flex-col gap-2">
            <Label htmlFor={`practice-${f.key}`}>{f.label}</Label>
            <NativeSelect id={`practice-${f.key}`} value={filter[f.key]} onChange={(e) => setFilter((v) => ({ ...v, [f.key]: e.target.value }))}>
              <option value="">{f.any}</option>
              {f.options.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
            </NativeSelect>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
        <p aria-live="polite">
          {shown.length} problem{shown.length === 1 ? "" : "s"}
          {initial && `, ${shown.filter((p) => done.has(p.id)).length} done`}
        </p>
        {initial
          ? <Link href="/dashboard/coding" className="text-primary hover:underline">My coding profile</Link>
          : <Link href="/login?next=%2Fpractice" className="text-primary hover:underline">Sign in to tick off what you finish</Link>}
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

      {topics.length === 0 && (
        <div className="flex flex-col items-start gap-3 rounded-xl border border-border p-6 text-sm text-muted-foreground">
          <p>No problem matches all of these.</p>
          <Button type="button" variant="outline" size="sm" onClick={() => setFilter(NO_FILTER)}>Show everything</Button>
        </div>
      )}
      {topics.map((t) => (
        <section key={t.id} className="flex flex-col gap-3" aria-labelledby={`topic-${t.id}`}>
          <div>
            <h2 id={`topic-${t.id}`} className="text-lg font-semibold tracking-tight">{TOPICS[t.id].name}</h2>
            <p className="text-sm text-muted-foreground">{TOPICS[t.id].why}</p>
          </div>
          <ul className="divide-y divide-border rounded-xl border border-border">
            {t.list.map((p) => {
              const on = done.has(p.id);
              return (
                <li key={p.id} className="flex items-center gap-3 px-4 py-3">
                  {initial && <input type="checkbox" className="size-4 shrink-0" checked={on} onChange={(e) => void toggle(p.id, e.target.checked)} aria-label={`${p.title} on ${SITES[p.site].name} is done`} />}
                  <a href={p.url} target="_blank" rel="noopener noreferrer" className={cn("flex min-w-0 flex-1 items-center gap-1.5 text-sm font-medium hover:underline", on && "text-muted-foreground")}>
                    <span className="truncate">{p.title}</span> <ExternalLink className="size-3.5 shrink-0 text-muted-foreground" aria-label="opens in a new tab" />
                  </a>
                  <span className="hidden text-xs text-muted-foreground sm:inline">{LEVELS[p.level]}</span>
                  <Badge variant="secondary">{SITES[p.site].name}</Badge>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
