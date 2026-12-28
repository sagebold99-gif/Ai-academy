import Link from "next/link";
import { HAND_OVERS } from "@academy/shared/agents";
import { persona } from "@academy/shared/personas";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { MetaCard } from "@/components/ui/meta-card";
import type { HandOvers } from "@/lib/database.types";
import { awayNote, HAND_OVER_TEXT } from "@/lib/ops/hand-overs";
import { formatDateTime, formatNumber } from "@/lib/utils";
import { MarkForm, SwitchForm } from "./forms";

export function HandedOverHeading() {
  return (
    <div>
      <h1 className="text-2xl font-semibold tracking-tight">Handed over</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Work from <Link href="/admin/approvals" className="underline underline-offset-4">Approvals</Link> that the agents may finish by themselves. Each has its own switch, and
        everything they finish is listed below for you to mark.
      </p>
    </div>
  );
}

/** The whole page from its one answer, so it can be drawn from made-up work in a test. */
export function HandedOverView({ h, canDecide }: { h: HandOvers; canDecide: boolean }) {
  return (
    <>
      <HandedOverHeading />
      {h.stopped && <p className="text-sm text-destructive">The stop switch is on, so nothing is handed over until you release it on Agent team.</p>}
      {!canDecide && <p className="text-sm text-muted-foreground">Only the superadmin can change these. You can look.</p>}
      <p className="text-sm">
        Always yours: money, coupons, social posts, videos, newsletters, marks, certificates, accounts, news and publishing.
      </p>

      <div className="grid gap-4 lg:grid-cols-2">
        {HAND_OVERS.map((key) => {
          const x = HAND_OVER_TEXT[key];
          const on = h.on.includes(key);
          const n = h.counts[key];
          const away = awayNote(key, h.away);
          return (
            <MetaCard key={key} title={x.title} badge={<Badge variant={on ? "default" : "secondary"}>{on ? "handed over" : "waits for you"}</Badge>}
              meta={[
                { label: "Who", value: x.agents.map((a) => persona(a)?.name ?? a).join(", ") },
                ...(n ? [{ label: "Finished in 30 days", value: `${formatNumber(n.done)}${n.wrong ? `, ${formatNumber(n.wrong)} wrong` : ""}` }] : []),
              ]}
              actions={canDecide ? <SwitchForm key={String(on)} action={key} on={on} title={x.title} /> : undefined}>
              <p className="text-sm">{x.does}</p>
              <p className="text-sm text-muted-foreground">Still comes to you: {x.stays}</p>
              {away && <p className="text-sm text-destructive">{away}</p>}
            </MetaCard>
          );
        })}
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Finished without you</h2>
        <p className="text-sm text-muted-foreground">
          The latest 30. Wrong turns that kind off and takes back what can be taken back: a note, a suggestion, an answer in a discussion, or a closed help request.
        </p>
        {h.recent.length === 0 && <Card><CardContent className="py-6 text-sm text-muted-foreground">Nothing yet.</CardContent></Card>}
        <div className="grid gap-4 lg:grid-cols-2">
          {h.recent.map((r) => (
            <MetaCard key={r.id} title={r.title} badge={r.verdict ? <Badge variant={r.verdict === "right" ? "secondary" : "destructive"}>{r.verdict}</Badge> : undefined}
              meta={[{ label: "Kind", value: HAND_OVER_TEXT[r.action]?.title ?? r.action }, { label: "When", value: formatDateTime(r.done_at) }]}
              actions={canDecide && !r.verdict ? <MarkForm id={r.id} /> : undefined}>
              <p className="max-h-60 overflow-y-auto whitespace-pre-wrap text-sm">{r.text}</p>
              {r.sections.length > 0 && (
                <details className="text-sm">
                  <summary className="cursor-pointer text-muted-foreground">Read the report</summary>
                  {r.sections.map((s) => (
                    <div key={s.label} className="mt-2 rounded-md border p-3">
                      <p className="text-xs font-medium text-muted-foreground">{s.label}</p>
                      <p className="mt-1 whitespace-pre-wrap break-words">{s.text}</p>
                    </div>
                  ))}
                </details>
              )}
              {r.href && /^\/[a-z0-9/_-]+$/i.test(r.href) && <Link href={r.href} className="w-fit text-sm underline underline-offset-4">Open it</Link>}
            </MetaCard>
          ))}
        </div>
      </section>
    </>
  );
}
