import type { Metadata } from "next";
import Link from "next/link";
import { ExternalLink, MonitorPlay, NotebookPen, Pencil } from "lucide-react";
import { ActionButton } from "@/components/action-form";
import { Field, FormShell, LocalTime, TzField } from "@/components/form-shell";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { batchByClass } from "@/lib/lms/batch-view";
import { getBatches } from "@/lib/lms/batches";
import { getEditableCourse } from "@/lib/lms/builder";
import { getLiveLinks, LIVE_COLUMNS, nowMs, PROVIDER_LABEL, sessionEnds } from "@/lib/lms/live";
import { deleteClassQuestion } from "@/lib/lms/live-materials";
import { createClient } from "@/lib/supabase/server";
import { LIVE_PROVIDERS } from "@/lib/validation/builder";
import { createLiveSession, deleteLiveSession, setLiveRecording, setLiveStatus } from "../../../actions";

export const metadata: Metadata = { title: "Live sessions · Instructor" };

export default async function LiveSessions({ params }: PageProps<"/instructor/courses/[id]/live">) {
  const { id } = await params;
  const course = await getEditableCourse(id);
  const supabase = await createClient();
  const { data: sessions } = await supabase.from("live_sessions").select(LIVE_COLUMNS).eq("course_id", course.id).order("starts_at", { ascending: false });
  const links = new Map(await Promise.all((sessions ?? []).map(async (s) => [s.id, await getLiveLinks(s.id)] as const)));
  // Without the batches (an error, or the database update isn't applied) the page still works for the whole course.
  const batches = ((await getBatches().catch(() => null)) ?? []).filter((b) => b.course_id === course.id);
  const batchOf = batchByClass(batches);
  const now = nowMs();

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Schedule a live class</CardTitle>
          <CardDescription>
            Create the meeting in Google Meet, Zoom, Jitsi or YouTube Live, then paste its link here.
            Enrolled learners get the link 15 minutes before the start.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FormShell action={createLiveSession} submitLabel="Schedule" pendingText="Scheduling…" resetOnOk className="grid gap-5 sm:grid-cols-2">
            <input type="hidden" name="courseId" value={course.id} />
            <TzField />
            <Field name="title" label="Title" className="sm:col-span-2"><Input id="title" name="title" required minLength={3} maxLength={160} placeholder="Week 1 office hours" /></Field>
            <Field name="topic" label="Topic (optional)" className="sm:col-span-2"><Input id="topic" name="topic" maxLength={200} placeholder="Chunking strategies and their trade-offs" /></Field>
            <Field name="starts_at" label="Starts at (your local time)"><Input id="starts_at" name="starts_at" type="datetime-local" required /></Field>
            <Field name="duration_minutes" label="Length in minutes"><Input id="duration_minutes" name="duration_minutes" type="number" min={5} max={600} defaultValue={60} /></Field>
            <Field name="provider" label="Meeting app">
              <NativeSelect id="provider" name="provider" defaultValue="google_meet">
                {LIVE_PROVIDERS.map((p) => <option key={p} value={p}>{PROVIDER_LABEL[p]}</option>)}
              </NativeSelect>
            </Field>
            <Field name="audience" label="Who can join" hint="Live cohort only needs the cohort tier on this course">
              <NativeSelect id="audience" name="audience" defaultValue="all">
                <option value="all">Everyone enrolled</option>
                <option value="cohort">Live cohort only</option>
                {batches.map((b) => <option key={b.id} value={`batch:${b.id}`}>Batch: {b.name}</option>)}
              </NativeSelect>
            </Field>
            <Field name="join_url" label="Meeting link"><Input id="join_url" name="join_url" type="url" required pattern="https://.*" maxLength={500} placeholder="https://meet.google.com/…" /></Field>
            <Field name="description" label="Agenda" className="sm:col-span-2"><Textarea id="description" name="description" maxLength={2000} className="min-h-16" /></Field>
          </FormShell>
        </CardContent>
      </Card>

      {(sessions ?? []).length === 0 && <p className="text-sm text-muted-foreground">No live sessions yet.</p>}
      <div className="flex flex-col gap-3">
        {(sessions ?? []).map((s) => {
          const l = links.get(s.id);
          const past = sessionEnds(s).getTime() < now;
          const cancelled = s.status === "cancelled";
          const batch = batchOf.get(s.id);
          return (
            <Card key={s.id}>
              <CardContent className="flex flex-col gap-3 pt-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium">{s.title}</p>
                    {s.topic && <p className="text-sm">{s.topic}</p>}
                    <p className="text-sm text-muted-foreground">
                      <LocalTime iso={s.starts_at} /> · {s.duration_minutes} min · {PROVIDER_LABEL[s.provider] ?? s.provider}
                    </p>
                    {s.description && <p className="mt-1 whitespace-pre-line text-sm">{s.description}</p>}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {batch && <Badge variant="outline">Only {batch.name}</Badge>}
                    {cancelled ? <Badge variant="secondary">Cancelled</Badge> : past ? <Badge variant="outline">Ended</Badge> : <Badge>Upcoming</Badge>}
                    {l?.join_url && !cancelled && (
                      <a href={l.join_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm text-primary hover:underline">
                        Meeting link <ExternalLink className="size-3.5" />
                      </a>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Link href={`/instructor/courses/${course.id}/live/${s.id}?edit=1`} className={buttonVariants({ size: "sm", variant: "outline" })}>
                    <Pencil /> Edit
                  </Link>
                  <Link href={`/instructor/courses/${course.id}/live/${s.id}`} className={buttonVariants({ size: "sm", variant: "outline" })}>
                    <NotebookPen /> Notes, deck and notebooks
                  </Link>
                  {!cancelled && (
                    <Link href={`/instructor/courses/${course.id}/live/${s.id}/teach`} className={buttonVariants({ size: "sm" })}>
                      <MonitorPlay /> Teach
                    </Link>
                  )}
                  {!past && (
                    <ActionButton action={setLiveStatus} fields={{ sessionId: s.id, status: cancelled ? "scheduled" : "cancelled" }} variant="outline" size="sm">
                      {cancelled ? "Restore" : "Cancel session"}
                    </ActionButton>
                  )}
                  <ActionButton action={deleteLiveSession} fields={{ sessionId: s.id }} variant="ghost" size="sm" className="ml-auto" pendingText="Deleting…"
                    confirm={deleteClassQuestion(s.title)}>
                    Delete
                  </ActionButton>
                </div>
                <FormShell action={setLiveRecording} submitLabel="Save recording" size="sm" className="sm:flex-row sm:items-end">
                  <input type="hidden" name="sessionId" value={s.id} />
                  <Field id={`rec-${s.id}`} name="recording_url" label="Recording link (shown to enrolled learners)" className="flex-1">
                    <Input id={`rec-${s.id}`} name="recording_url" type="url" defaultValue={l?.recording_url ?? ""} maxLength={500} placeholder="https://youtu.be/…" />
                  </Field>
                </FormShell>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
