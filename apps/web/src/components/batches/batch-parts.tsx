import Link from "next/link";
import { ChevronDown, MonitorPlay, NotebookPen } from "lucide-react";
import { ActionButton } from "@/components/action-form";
import { Field, FormShell, LocalTime, TzField } from "@/components/form-shell";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { MetaCard, MetaList, type Meta } from "@/components/ui/meta-card";
import { Progress } from "@/components/ui/progress";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { createLiveSession, deleteLiveSession, setLiveRecording, setLiveStatus } from "@/app/(app)/instructor/actions";
import {
  batchDetails, batchGaps, batchPct, batchState, groupBatches, STATE_LABEL, TIER_LABEL,
  type Batch, type BatchDetail, type BatchState,
} from "@/lib/lms/batch-view";
import { pct } from "@/lib/lms/format";
import { PROVIDER_LABEL, sessionEnds } from "@/lib/lms/live";
import { formatShortDateTime } from "@/lib/utils";
import { LIVE_PROVIDERS } from "@/lib/validation/builder";

/** Shown until the database update for batches is applied. */
export function BatchesNotReady() {
  return (
    <Card>
      <CardContent className="py-6 text-sm text-muted-foreground">Batches need a database update that isn&apos;t applied yet.</CardContent>
    </Card>
  );
}

/** A closed panel that opens to a form. */
export function Panel({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <Card>
      <details className="group">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-lg p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-5 [&::-webkit-details-marker]:hidden">
          <span>
            <span className="block font-semibold">{title}</span>
            <span className="block text-sm text-muted-foreground">{hint}</span>
          </span>
          <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
        </summary>
        <CardContent className="pt-1">{children}</CardContent>
      </details>
    </Card>
  );
}

function StateBadge({ state }: { state: BatchState }) {
  return <Badge variant={state === "running" ? "default" : state === "upcoming" ? "secondary" : "outline"}>{STATE_LABEL[state]}</Badge>;
}

function BatchProgress({ batch }: { batch: Batch }) {
  const value = batchPct(batch);
  if (value === null) return null;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex justify-between gap-3 text-xs">
        <span className="text-muted-foreground">Lessons finished by the whole batch</span>
        <span className="tabular-nums">{value}%</span>
      </div>
      <Progress value={value} label={`Lessons finished by ${batch.name}`} />
    </div>
  );
}

function details(batch: Batch, state: BatchState): Meta[] {
  return [
    ...batchDetails(batch, state),
    ...(batch.next_class ? [{ label: "Next class", value: <time dateTime={batch.next_class.starts_at}>{formatShortDateTime(batch.next_class.starts_at)}</time> }] : []),
  ];
}

function BatchCard({ batch, state, href }: { batch: Batch; state: BatchState; href: string }) {
  const gaps = batchGaps(batch, state);
  return (
    <MetaCard
      title={<Link href={href} className="hover:text-primary">{batch.name}</Link>}
      badge={<StateBadge state={state} />}
      meta={details(batch, state)}
      actions={<Link href={href} className={buttonVariants({ variant: "outline", size: "sm" })}>Open<span className="sr-only"> {batch.name}</span></Link>}
    >
      <p className="-mt-2 text-sm text-muted-foreground">{batch.course_title}</p>
      <BatchProgress batch={batch} />
      {gaps && <p className="text-sm text-destructive">{gaps}</p>}
    </MetaCard>
  );
}

/** Every batch as a card, under Running, Starting soon and Finished. `base` is the page the cards open under. */
export function BatchOverview({ batches, today, base }: { batches: Batch[]; today: string; base: string }) {
  const groups = groupBatches(batches, today);
  return (
    <>
      {groups.length > 1 && (
        <nav aria-label="Jump to batches" className="flex flex-wrap gap-2 text-sm">
          {groups.map((g) => (
            <a key={g.state} href={`#${g.state}`} className="rounded-full border border-border bg-card px-3 py-1 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              {STATE_LABEL[g.state]} <span className="tabular-nums text-muted-foreground">{g.batches.length}</span>
            </a>
          ))}
        </nav>
      )}
      {groups.map((g) => (
        <section key={g.state} id={g.state} aria-labelledby={`${g.state}-title`} className="flex scroll-mt-20 flex-col gap-3">
          <h2 id={`${g.state}-title`} className="text-lg font-semibold tracking-tight">{STATE_LABEL[g.state]}</h2>
          <ul className="grid gap-4 lg:grid-cols-2">
            {g.batches.map((b) => (
              <li key={b.id} className="min-w-0"><BatchCard batch={b} state={g.state} href={`${base}/${b.id}`} /></li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

/** The top of one batch's page: its name, course, progress and details. */
export function BatchHeader({ batch, today }: { batch: Batch; today: string }) {
  const state = batchState(batch, today);
  return (
    <>
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="min-w-0 text-2xl font-semibold tracking-tight break-words">{batch.name}</h1>
          <StateBadge state={state} />
        </div>
        <p className="text-sm text-muted-foreground">{batch.course_title}</p>
      </div>
      <Card>
        <CardContent className="flex flex-col gap-5 pt-5">
          <BatchProgress batch={batch} />
          <MetaList items={details(batch, state)} />
        </CardContent>
      </Card>
    </>
  );
}

/** The batch's students. `remove` draws the button that takes one out; without it the list is read-only. */
export function BatchStudents({ batch, remove }: { batch: BatchDetail; remove?: (userId: string, name: string) => React.ReactNode }) {
  return (
    <section aria-labelledby="students-title" className="flex flex-col gap-3">
      <h2 id="students-title" className="text-lg font-semibold tracking-tight">Students</h2>
      {batch.members.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">Nobody is in this batch yet.</p>
      ) : (
        <Table>
          <THead>
            <TR><TH>Student</TH><TH>Lessons finished</TH><TH>Last opened a lesson</TH><TH>Access</TH>{remove && <TH><span className="sr-only">Actions</span></TH>}</TR>
          </THead>
          <TBody>
            {batch.members.map((m) => (
              <TR key={m.user_id}>
                <TD>
                  <p className="font-medium">{m.name || m.email}</p>
                  {m.name && <p className="text-xs text-muted-foreground">{m.email}</p>}
                  {m.suspended && <Badge variant="destructive" className="mt-1">Suspended</Badge>}
                </TD>
                <TD className="min-w-44">
                  <div className="flex items-center gap-2">
                    <Progress value={pct(m.lessons_done, batch.lessons_total)} label={`Lessons finished by ${m.name || m.email}`} />
                    <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">{m.lessons_done} of {batch.lessons_total}</span>
                  </div>
                  {m.finished_at && <Badge className="mt-1 bg-success/15 text-success">Finished</Badge>}
                </TD>
                <TD className="whitespace-nowrap text-muted-foreground">{m.last_active_at ? <LocalTime iso={m.last_active_at} /> : "Not started"}</TD>
                <TD className="whitespace-nowrap">{TIER_LABEL[m.tier]}</TD>
                {remove && <TD>{remove(m.user_id, m.name || m.email)}</TD>}
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </section>
  );
}

/** The batch's own live classes, for whoever runs the batch: plan, teach, recording, cancel, and scheduling another. */
export function BatchClasses({ batch, now }: { batch: BatchDetail; now: number }) {
  const base = `/instructor/batches/${batch.id}/classes`;
  const over = (c: BatchDetail["class_list"][number]) => sessionEnds(c).getTime() <= now;
  // What comes next first, then the past, newest first.
  const classes = [...batch.class_list.filter((c) => !over(c)), ...batch.class_list.filter(over).reverse()];
  return (
    <section aria-labelledby="classes-title" className="flex flex-col gap-3">
      <div>
        <h2 id="classes-title" className="text-lg font-semibold tracking-tight">Live classes</h2>
        <p className="text-sm text-muted-foreground">Only this batch sees these classes, gets their links and recordings, and is reminded of them.</p>
      </div>
      {classes.length > 0 && (
        <ul className="flex flex-col gap-3">
          {classes.map((c) => {
            const past = over(c);
            const cancelled = c.status === "cancelled";
            return (
              <li key={c.id}>
                <Card>
                  <CardContent className="flex flex-col gap-3 pt-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h3 className="font-medium break-words">{c.title}</h3>
                        <p className="text-sm text-muted-foreground"><LocalTime iso={c.starts_at} /> · {c.duration_minutes} min</p>
                      </div>
                      {cancelled ? <Badge variant="secondary">Cancelled</Badge> : past ? <Badge variant="outline">Ended</Badge> : <Badge>Upcoming</Badge>}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Link href={`${base}/${c.id}`} className={buttonVariants({ size: "sm", variant: "outline" })}><NotebookPen /> Notes, deck and notebooks</Link>
                      {!cancelled && <Link href={`${base}/${c.id}/teach`} className={buttonVariants({ size: "sm" })}><MonitorPlay /> Teach</Link>}
                      {!past && (
                        <ActionButton action={setLiveStatus} fields={{ sessionId: c.id, status: cancelled ? "scheduled" : "cancelled" }} variant="outline" size="sm">
                          {cancelled ? "Restore" : "Cancel class"}
                        </ActionButton>
                      )}
                      <ActionButton action={deleteLiveSession} fields={{ sessionId: c.id }} variant="ghost" size="sm" pendingText="Deleting…"
                        confirm={`Delete "${c.title}" with its notes and files?`}>
                        Delete
                      </ActionButton>
                    </div>
                    {past && !cancelled && (
                      <FormShell action={setLiveRecording} submitLabel="Save recording" size="sm">
                        <input type="hidden" name="sessionId" value={c.id} />
                        <Field id={`rec-${c.id}`} name="recording_url" label="Recording link (shown to this batch)">
                          <Input id={`rec-${c.id}`} name="recording_url" type="url" defaultValue={c.recording_url ?? ""} maxLength={500} placeholder="https://youtu.be/…" />
                        </Field>
                      </FormShell>
                    )}
                  </CardContent>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
      <Panel title="Schedule a class for this batch" hint="Create the meeting in Google Meet, Zoom or another app first, then paste its link here.">
        <FormShell action={createLiveSession} submitLabel="Schedule" pendingText="Scheduling…" resetOnOk className="grid gap-5 sm:grid-cols-2">
          <input type="hidden" name="courseId" value={batch.course_id} />
          <input type="hidden" name="audience" value={`batch:${batch.id}`} />
          <TzField />
          <Field name="title" label="Title" className="sm:col-span-2"><Input id="title" name="title" required minLength={3} maxLength={160} /></Field>
          <Field name="starts_at" label="Starts at (your local time)"><Input id="starts_at" name="starts_at" type="datetime-local" required /></Field>
          <Field name="duration_minutes" label="Length in minutes"><Input id="duration_minutes" name="duration_minutes" type="number" min={5} max={600} defaultValue={60} /></Field>
          <Field name="provider" label="Meeting app">
            <NativeSelect id="provider" name="provider" defaultValue="google_meet">
              {LIVE_PROVIDERS.map((p) => <option key={p} value={p}>{PROVIDER_LABEL[p]}</option>)}
            </NativeSelect>
          </Field>
          <Field name="join_url" label="Meeting link"><Input id="join_url" name="join_url" type="url" required pattern="https://.*" maxLength={500} placeholder="https://meet.google.com/…" /></Field>
          <Field name="description" label="Agenda (optional)" className="sm:col-span-2"><Textarea id="description" name="description" maxLength={2000} className="min-h-16" /></Field>
        </FormShell>
      </Panel>
    </section>
  );
}
