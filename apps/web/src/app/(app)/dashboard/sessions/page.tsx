import type { Metadata } from "next";
import Link from "next/link";
import { CalendarClock, ExternalLink } from "lucide-react";
import { ActionButton } from "@/components/action-form";
import { Field, FormShell, LocalTime } from "@/components/form-shell";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { requireUser } from "@/lib/auth/dal";
import type { MySessions, SessionStatus } from "@/lib/database.types";
import { getMyLearning } from "@/lib/lms/learner";
import { createClient } from "@/lib/supabase/server";
import { SESSION_KINDS, SESSION_LABEL } from "@/lib/validation/support";
import { cancelSession, requestSession } from "./actions";

export const metadata: Metadata = { title: "1:1 sessions" };

const STATUS: Record<SessionStatus, string> = {
  requested: "Waiting for a time",
  scheduled: "Booked",
  done: "Done",
  declined: "Not taken",
  cancelled: "Cancelled",
};

const ABOUT: Record<(typeof SESSION_KINDS)[number], string> = {
  capstone_review: "Walk through your capstone design doc or code and get feedback before you submit.",
  mock_interview: "A practice interview for an AI or ML engineering role, with notes afterwards.",
  resume_review: "Go through your resume and project write-ups for AI engineering roles.",
  career_chat: "Talk through a role change, what to learn next, or an offer you are weighing.",
  doubt_session: "Work through a lesson or lab you are stuck on.",
};

export default async function SessionsPage() {
  await requireUser("/dashboard/sessions");
  const supabase = await createClient();
  const [{ data, error }, learning] = await Promise.all([supabase.rpc("session_request_mine"), getMyLearning()]);
  if (error) {
    return (
      <div className="mx-auto max-w-xl py-16 text-center text-sm text-muted-foreground">
        1:1 sessions aren&apos;t switched on yet. Please check back soon.
      </div>
    );
  }
  const mine = data as MySessions;
  const open = mine.requests.filter((r) => r.status === "requested" || r.status === "scheduled").length;

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">1:1 sessions</h1>
        <p className="text-sm text-muted-foreground">
          Book time with the instructor for a capstone review, a mock interview, a resume review, a career chat or a doubt
          session. Sessions come with the live cohort of a course. Tell us what you need and when suits you, and you&apos;ll get an email
          once a time is set.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {SESSION_KINDS.map((k) => (
          <div key={k} className="rounded-xl border border-border p-4">
            <p className="font-medium">{SESSION_LABEL[k]}</p>
            <p className="text-sm text-muted-foreground">{ABOUT[k]}</p>
          </div>
        ))}
      </div>

      {!mine.eligible ? (
        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-3 py-5 text-sm">
            <span>1:1 sessions come with the live cohort of a course. Self-paced and free-course learners can ask in the course discussion or on the Help page.</span>
            <Link href="/courses" className={buttonVariants({ size: "sm", variant: "outline" })}>See courses</Link>
          </CardContent>
        </Card>
      ) : open >= 2 ? (
        <Card><CardContent className="py-5 text-sm text-muted-foreground">You have two open requests. Cancel one, or wait for one to finish, to ask for another.</CardContent></Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Ask for a session</CardTitle>
            <CardDescription>Up to two open requests at a time.</CardDescription>
          </CardHeader>
          <CardContent>
            <FormShell action={requestSession} submitLabel="Send request" pendingText="Sending…" resetOnOk className="grid gap-5 sm:grid-cols-2">
              <Field name="kind" label="What you need">
                <NativeSelect id="kind" name="kind" defaultValue="capstone_review">
                  {SESSION_KINDS.map((k) => <option key={k} value={k}>{SESSION_LABEL[k]}</option>)}
                </NativeSelect>
              </Field>
              <Field name="courseId" label="Course (optional)">
                <NativeSelect id="courseId" name="courseId" defaultValue="">
                  <option value="">Not about one course</option>
                  {learning.courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
                </NativeSelect>
              </Field>
              <Field name="note" label="What would you like to cover?" className="sm:col-span-2">
                <Textarea id="note" name="note" minLength={10} maxLength={1500} required className="min-h-24" />
              </Field>
              <Field name="preferred_times" label="Times that suit you (optional)" hint="For example: weekday evenings after 7 pm IST" className="sm:col-span-2">
                <Input id="preferred_times" name="preferred_times" maxLength={300} />
              </Field>
            </FormShell>
          </CardContent>
        </Card>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold"><CalendarClock className="size-5 text-primary" /> Your requests</h2>
        {mine.requests.length === 0 && <p className="text-sm text-muted-foreground">No requests yet.</p>}
        {mine.requests.map((r) => (
          <Card key={r.id}>
            <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
              <div>
                <CardTitle className="text-base">{SESSION_LABEL[r.kind]}{r.course_title ? ` · ${r.course_title}` : ""}</CardTitle>
                <CardDescription>
                  Asked <LocalTime iso={r.created_at} />
                  {r.scheduled_at && r.status === "scheduled" ? <> · booked for <LocalTime iso={r.scheduled_at} /></> : null}
                </CardDescription>
              </div>
              <Badge variant={r.status === "scheduled" ? "default" : "secondary"}>{STATUS[r.status]}</Badge>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 text-sm">
              <p className="whitespace-pre-wrap">{r.note}</p>
              {r.preferred_times && <p className="text-muted-foreground">Times you suggested: {r.preferred_times}</p>}
              {r.staff_note && <p className="rounded-md bg-muted/40 p-3 whitespace-pre-wrap">{r.staff_note}</p>}
              <div className="flex flex-wrap gap-2">
                {r.status === "scheduled" && r.meeting_url && (
                  <a href={r.meeting_url} target="_blank" rel="noopener noreferrer" className={buttonVariants({ size: "sm" })}>Join link <ExternalLink /></a>
                )}
                {(r.status === "requested" || r.status === "scheduled") && (
                  <ActionButton action={cancelSession} fields={{ requestId: r.id }} size="sm" variant="outline" pendingText="Cancelling…">Cancel</ActionButton>
                )}
              </div>
            </CardContent>
          </Card>
        ))}
      </section>
    </div>
  );
}
