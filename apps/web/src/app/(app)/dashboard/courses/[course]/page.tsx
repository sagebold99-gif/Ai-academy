import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight, Award, CalendarClock, ClipboardList, ExternalLink, Handshake, MessageSquareQuote, MessagesSquare, PlayCircle, Timer, Trophy } from "lucide-react";
import { ActionButton } from "@/components/action-form";
import { Field, FormShell, LocalTime } from "@/components/form-shell";
import { Markdown } from "@/components/markdown";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { MetaList } from "@/components/ui/meta-card";
import type { MyReview } from "@/lib/database.types";
import { requireUser } from "@/lib/auth/dal";
import { batchDates } from "@/lib/lms/batch-view";
import { getMyBatch } from "@/lib/lms/batches";
import { getCourse } from "@/lib/lms/catalog";
import { getCourseProgress } from "@/lib/lms/learner";
import { getLiveLinks, LIVE_COLUMNS, nowMs, PROVIDER_LABEL, sessionEnds } from "@/lib/lms/live";
import type { CourseScore, Leaderboard } from "@/lib/lms/scoring";
import { createClient } from "@/lib/supabase/server";
import { startExam } from "../../exams/actions";
import { claimCertificate, setLeaderboardOptIn, submitAssignment, submitReview } from "./actions";

export const metadata: Metadata = { title: "Course progress" };

function ScorePart({ label, pct, weight }: { label: string; pct: number | null; weight: number }) {
  return (
    <div className="rounded-lg border border-border p-3">
      <p className="text-xs text-muted-foreground">{label} · counts for {weight}% of the total</p>
      <p className="text-lg font-semibold tabular-nums">{pct == null ? "—" : `${pct}%`}</p>
    </div>
  );
}

const STATUS = { submitted: "Waiting for grading", graded: "Graded", returned: "Returned for revision" } as const;

const REVIEW_STATUS = { pending: "Waiting for approval", approved: "Showing on the course page", hidden: "Not shown" } as const;

export default async function CourseHub({ params }: PageProps<"/dashboard/courses/[course]">) {
  const { course: slug } = await params;
  const user = await requireUser(`/dashboard/courses/${slug}`);
  const course = await getCourse(slug);
  if (!course) notFound();
  const prog = await getCourseProgress(course.id);
  if (!prog.enrollment) {
    return (
      <div className="mx-auto flex max-w-xl flex-col items-center gap-4 py-16 text-center">
        <p className="font-medium">Enroll in {course.title} to see its live classes and assignments.</p>
        <Link href={`/courses/${course.slug}`} className={buttonVariants()}>Go to the course</Link>
      </div>
    );
  }

  const supabase = await createClient();
  const [{ data: sessions }, { data: assignments }, { data: subs }, { data: exams }, { data: scoreRaw }, { data: boardRaw }, { data: reviewRaw }, batch] = await Promise.all([
    supabase.from("live_sessions").select(LIVE_COLUMNS).eq("course_id", course.id).order("starts_at"),
    supabase.from("assignments").select("*").eq("course_id", course.id).order("due_at", { ascending: true, nullsFirst: false }),
    // Own rows only: course editors can read every learner's submissions (assignment_submissions_read).
    supabase.from("assignment_submissions").select("*").eq("course_id", course.id).eq("user_id", user.id),
    supabase.rpc("learner_course_exams", { _course_id: course.id }),
    supabase.rpc("my_course_score", { _course_id: course.id }),
    supabase.rpc("course_leaderboard", { _course_id: course.id }),
    supabase.rpc("review_mine", { _course_id: course.id }), // null until migration 20261224600000 is applied
    getMyBatch(course.id),
  ]);
  const myReview = reviewRaw as MyReview | null;
  const score = scoreRaw as unknown as CourseScore | null;
  const board = boardRaw as unknown as Leaderboard | null;
  const now = nowMs();
  const upcoming = (sessions ?? []).filter((s) => s.status === "scheduled" && sessionEnds(s).getTime() >= now);
  const past = (sessions ?? []).filter((s) => sessionEnds(s).getTime() < now && s.status === "scheduled").reverse();
  // Only fetch links for sessions that could have one: in progress / opening soon, or finished (recording).
  const linkIds = [...upcoming.filter((s) => new Date(s.starts_at).getTime() - now <= 15 * 60_000), ...past].map((s) => s.id);
  const links = new Map(await Promise.all(linkIds.map(async (sid) => [sid, await getLiveLinks(sid)] as const)));
  const mySub = new Map((subs ?? []).map((s) => [s.assignment_id, s]));

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-8">
      <div className="flex flex-col gap-2">
        <Link href="/dashboard" className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> My learning</Link>
        <h1 className="text-2xl font-semibold tracking-tight">{course.title}</h1>
        <div className="flex flex-wrap gap-2">
          <Link href={`/learn/${course.slug}`} className={buttonVariants({ size: "sm" })}>Continue lessons <ArrowRight /></Link>
          <Link href={`/dashboard/courses/${course.slug}/discussion`} className={buttonVariants({ size: "sm", variant: "outline" })}><MessagesSquare /> Discussion</Link>
          {prog.enrollment.tier === "cohort" && (
            <Link href="/dashboard/sessions" className={buttonVariants({ size: "sm", variant: "outline" })}><Handshake /> Book a 1:1 session</Link>
          )}
        </div>
      </div>

      {batch && (
        <Card>
          <CardHeader className="pb-3"><CardTitle className="text-base">Your batch: {batch.name}</CardTitle></CardHeader>
          <CardContent>
            <MetaList items={[
              { label: "Dates", value: batchDates(batch) },
              ...(batch.timing ? [{ label: "Timing", value: batch.timing }] : []),
              ...(batch.instructor_name ? [{ label: "Instructor", value: batch.instructor_name }] : []),
            ]} />
          </CardContent>
        </Card>
      )}

      {score && (
        <Card>
          <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-base"><Award className="size-5 text-primary" /> Your score: {score.overall_pct}%</CardTitle>
              <CardDescription>
                {score.lessons_done} of {score.lessons_total} lessons done · pass mark {score.pass_pct}%
                {!score.graded ? " · nothing graded yet, so finishing the lessons is what counts" : ""}
              </CardDescription>
            </div>
            {score.certificate && !score.certificate.revoked ? (
              <Link href={`/certificates/${score.certificate.code}`} className={buttonVariants({ size: "sm" })}>View certificate</Link>
            ) : score.eligible ? (
              <ActionButton action={claimCertificate} fields={{ courseId: course.id }} size="sm" pendingText="Issuing…">Get my certificate</ActionButton>
            ) : null}
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {score.graded && (
              <div className="grid gap-3 sm:grid-cols-3">
                <ScorePart label="Quizzes" pct={score.quizzes.pct} weight={score.weights.quizzes} />
                <ScorePart label="Assignments" pct={score.assignments.pct} weight={score.weights.assignments} />
                <ScorePart label="Exams" pct={score.exams.pct} weight={score.weights.exams} />
              </div>
            )}
            {score.certificate?.revoked && <p className="text-sm text-destructive">Your certificate for this course was revoked. Contact support if you think this is a mistake.</p>}
            {!score.certificate && score.reasons.length > 0 && (
              <div className="text-sm">
                <p className="font-medium">To get your certificate</p>
                <ul className="mt-1 list-disc pl-5 text-muted-foreground">
                  {score.reasons.map((r) => <li key={r}>{r}</li>)}
                </ul>
              </div>
            )}
            {score.eligible && !score.certificate && (
              <p className="text-xs text-muted-foreground">The certificate shows the full name on your <Link href="/profile" className="underline">profile</Link>. Check it first; it can&apos;t be changed later.</p>
            )}
          </CardContent>
        </Card>
      )}

      {board?.enabled && board.graded && (
        <Card>
          <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-base"><Trophy className="size-5 text-primary" /> Leaderboard</CardTitle>
              <CardDescription>
                {board.me?.rank
                  ? board.me.shown
                    ? `You're #${board.me.rank} of ${board.total}.`
                    : `You'd be #${board.me.rank} of ${board.total + 1} if shown.`
                  : "Score some points to get a place."}
                {" "}Only learners who choose to be shown are listed, by first name and last initial.
              </CardDescription>
            </div>
            <ActionButton action={setLeaderboardOptIn} fields={{ show: board.opted_in ? "false" : "true" }} size="sm" variant="outline">
              {board.opted_in ? "Hide me" : "Show me"}
            </ActionButton>
          </CardHeader>
          {board.rows.length > 0 && (
            <CardContent>
              <ol className="flex flex-col divide-y divide-border text-sm">
                {board.rows.map((r) => (
                  <li key={`${r.rank}-${r.name}-${r.me}`} className={`flex items-center justify-between gap-3 py-2 ${r.me ? "font-medium" : ""}`}>
                    <span className="flex items-center gap-3">
                      <span className="w-6 text-right tabular-nums text-muted-foreground">{r.rank}</span>
                      {r.name}{r.me ? " (you)" : ""}
                      {r.certified && <Award className="size-4 text-primary" aria-label="Has a certificate" />}
                    </span>
                    <span className="tabular-nums">{r.pct}%</span>
                  </li>
                ))}
              </ol>
            </CardContent>
          )}
        </Card>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold"><CalendarClock className="size-5 text-primary" /> Live classes</h2>
        {upcoming.length === 0 && <p className="text-sm text-muted-foreground">No live classes scheduled right now.</p>}
        {upcoming.map((s) => {
          const l = links.get(s.id);
          return (
            <Card key={s.id}>
              <CardContent className="flex flex-wrap items-center justify-between gap-3 pt-5">
                <div className="min-w-0">
                  <p className="font-medium">{s.title}</p>
                  {s.topic && <p className="text-sm">{s.topic}</p>}
                  <p className="text-sm text-muted-foreground"><LocalTime iso={s.starts_at} /> · {s.duration_minutes} min · {PROVIDER_LABEL[s.provider] ?? s.provider}</p>
                  {s.description && <p className="mt-1 whitespace-pre-line text-sm">{s.description}</p>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {l?.cohort_only ? (
                    <p className="text-sm text-muted-foreground">This class is for the live cohort.</p>
                  ) : l?.join_url ? (
                    <a href={l.join_url} target="_blank" rel="noopener noreferrer" className={buttonVariants()}>Join now <ExternalLink /></a>
                  ) : (
                    <p className="text-sm text-muted-foreground">The join link appears 15 minutes before the start. Refresh this page then.</p>
                  )}
                  {!l?.cohort_only && (
                    <Link href={`/dashboard/courses/${course.slug}/live/${s.id}`} className={buttonVariants({ variant: "outline" })}>
                      Class page <ArrowRight />
                    </Link>
                  )}
                </div>
              </CardContent>
            </Card>
          );
        })}
        {past.length > 0 && (
          <details className="rounded-lg border border-border p-4">
            <summary className="cursor-pointer text-sm font-medium">Past classes and recordings ({past.length})</summary>
            <ul className="mt-3 flex flex-col gap-2">
              {past.map((s) => {
                const rec = links.get(s.id)?.recording_url;
                return (
                  <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span>
                      <Link href={`/dashboard/courses/${course.slug}/live/${s.id}`} className="hover:underline">{s.title}</Link>
                      {" · "}<LocalTime iso={s.starts_at} className="text-muted-foreground" />
                    </span>
                    {rec ? (
                      <a href={rec} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline"><PlayCircle className="size-4" /> Recording</a>
                    ) : <span className="text-muted-foreground">No recording yet</span>}
                  </li>
                );
              })}
            </ul>
          </details>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold"><ClipboardList className="size-5 text-primary" /> Assignments</h2>
        {(assignments ?? []).length === 0 && <p className="text-sm text-muted-foreground">No assignments yet.</p>}
        {(assignments ?? []).map((a) => {
          const s = mySub.get(a.id);
          const canSubmit = a.status === "published" && (!s || s.status === "returned");
          const overdue = a.due_at && new Date(a.due_at).getTime() < now;
          return (
            <Card key={a.id}>
              <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
                <div>
                  <CardTitle className="text-base">{a.title}</CardTitle>
                  <CardDescription>
                    {a.max_points} points{a.due_at ? <> · due <LocalTime iso={a.due_at} /></> : null}
                    {overdue && !s ? " · past due, late submissions are marked late" : ""}
                  </CardDescription>
                </div>
                {s ? <Badge variant={s.status === "graded" ? "default" : "secondary"}>{STATUS[s.status as keyof typeof STATUS] ?? s.status}</Badge>
                  : a.status === "archived" ? <Badge variant="outline">Closed</Badge> : null}
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                {a.instructions_md && <Markdown>{a.instructions_md}</Markdown>}
                {s && (
                  <div className="rounded-lg bg-muted/40 p-3 text-sm">
                    <p className="font-medium">Your submission{s.revision > 1 ? ` (revision ${s.revision})` : ""}{s.is_late ? " · late" : ""}</p>
                    {s.body_text && <p className="mt-1 whitespace-pre-wrap">{s.body_text}</p>}
                    {s.link_url && <a href={s.link_url} target="_blank" rel="noopener noreferrer nofollow" className="mt-1 block break-all text-primary hover:underline">{s.link_url}</a>}
                    {(s.status === "graded" || s.status === "returned") && (
                      <div className="mt-3 border-t border-border pt-3">
                        {s.points !== null && <p className="font-medium">{s.points} / {a.max_points} points</p>}
                        {s.feedback && <p className="mt-1 whitespace-pre-wrap">{s.feedback}</p>}
                      </div>
                    )}
                  </div>
                )}
                {canSubmit && (
                  <FormShell action={submitAssignment} submitLabel={s ? "Resubmit" : "Submit"} pendingText="Submitting…">
                    <input type="hidden" name="assignmentId" value={a.id} />
                    {a.submission_kind !== "link" && (
                      <Field id={`body-${a.id}`} name="body_text" label="Your answer">
                        <Textarea id={`body-${a.id}`} name="body_text" maxLength={20000} defaultValue={s?.body_text ?? ""} className="min-h-32" />
                      </Field>
                    )}
                    {a.submission_kind !== "text" && (
                      <Field id={`link-${a.id}`} name="link_url" label="Link (GitHub, Colab, Google Doc…)" hint="Make sure your instructor can open it">
                        <Input id={`link-${a.id}`} name="link_url" type="url" maxLength={500} defaultValue={s?.link_url ?? ""} placeholder="https://github.com/…" />
                      </Field>
                    )}
                  </FormShell>
                )}
              </CardContent>
            </Card>
          );
        })}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold"><Timer className="size-5 text-primary" /> Exams</h2>
        {(exams ?? []).length === 0 && <p className="text-sm text-muted-foreground">No exams yet.</p>}
        {(exams ?? []).map((e) => {
          const notOpen = e.opens_at && new Date(e.opens_at).getTime() > now;
          const closed = e.closes_at && new Date(e.closes_at).getTime() <= now;
          const left = e.max_attempts - e.attempts_used;
          return (
            <Card key={e.id}>
              <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
                <div>
                  <CardTitle className="text-base">{e.title}</CardTitle>
                  <CardDescription>
                    {e.question_count} question{e.question_count === 1 ? "" : "s"} · {e.duration_minutes} min · pass {e.pass_pct}%
                    {" · "}{left > 0 ? `${left} of ${e.max_attempts} attempt${e.max_attempts === 1 ? "" : "s"} left` : "no attempts left"}
                    {e.opens_at && notOpen ? <> · opens <LocalTime iso={e.opens_at} /></> : null}
                    {e.closes_at && !closed ? <> · closes <LocalTime iso={e.closes_at} /></> : null}
                  </CardDescription>
                </div>
                {e.best_pct !== null
                  ? <Badge variant={e.passed ? "default" : "secondary"}>{e.passed ? "Passed" : "Not passed"} · best {e.best_pct}%</Badge>
                  : closed ? <Badge variant="outline">Closed</Badge> : null}
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                {e.instructions_md && !e.open_attempt_id && <Markdown>{e.instructions_md}</Markdown>}
                <div className="flex flex-wrap items-center gap-2">
                  {e.open_attempt_id ? (
                    <Link href={`/dashboard/exams/${e.open_attempt_id}`} className={buttonVariants({ size: "sm" })}>Resume exam <ArrowRight /></Link>
                  ) : !notOpen && !closed && left > 0 ? (
                    <ActionButton action={startExam} fields={{ examId: e.id }} size="sm" pendingText="Starting…">
                      {e.attempts_used ? "Try again" : "Start exam"}
                    </ActionButton>
                  ) : null}
                  {e.last_attempt_id && (
                    <Link href={`/dashboard/exams/${e.last_attempt_id}`} className={buttonVariants({ size: "sm", variant: "outline" })}>See last result</Link>
                  )}
                </div>
                {!e.open_attempt_id && !notOpen && !closed && left > 0 && (
                  <p className="text-xs text-muted-foreground">The timer starts when you press start and keeps running if you leave the page.</p>
                )}
              </CardContent>
            </Card>
          );
        })}
      </section>
      {myReview && (myReview.can_review || myReview.review) && (
        <section className="flex flex-col gap-3">
          <h2 className="flex items-center gap-2 text-lg font-semibold"><MessageSquareQuote className="size-5 text-primary" /> Your review</h2>
          <Card>
            <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
              <CardDescription>
                Help other engineers decide. Your first name and last initial show with it, after the team approves it.
              </CardDescription>
              {myReview.review && <Badge variant={myReview.review.status === "approved" ? "default" : "secondary"}>{REVIEW_STATUS[myReview.review.status]}</Badge>}
            </CardHeader>
            <CardContent>
              {myReview.can_review ? (
                <FormShell action={submitReview} submitLabel={myReview.review ? "Update review" : "Send review"} pendingText="Sending…">
                  <input type="hidden" name="courseId" value={course.id} />
                  <Field id="review-rating" name="rating" label="Rating">
                    <NativeSelect id="review-rating" name="rating" defaultValue={String(myReview.review?.rating ?? 5)} className="w-40">
                      {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} star{n === 1 ? "" : "s"}</option>)}
                    </NativeSelect>
                  </Field>
                  <Field id="review-body" name="body" label="What was it like?" hint="20 to 1,500 characters. Editing sends it back for approval.">
                    <Textarea id="review-body" name="body" minLength={20} maxLength={1500} defaultValue={myReview.review?.body ?? ""} className="min-h-28" />
                  </Field>
                </FormShell>
              ) : (
                <p className="text-sm text-muted-foreground">Finish at least one lesson to review this course.</p>
              )}
            </CardContent>
          </Card>
        </section>
      )}
    </div>
  );
}
