import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CheckCircle2, XCircle } from "lucide-react";
import { LocalTime } from "@/components/form-shell";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";
import type { AttemptView } from "../types";
import { ExamRunner } from "./exam-runner";

export const metadata: Metadata = { title: "Exam" };

export default async function ExamAttempt({ params }: PageProps<"/dashboard/exams/[attemptId]">) {
  const { attemptId } = await params;
  await requireUser(`/dashboard/exams/${attemptId}`);
  if (!/^[0-9a-f-]{36}$/i.test(attemptId)) notFound();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_exam_attempt", { _attempt_id: attemptId });
  if (error || !data) notFound();
  const view = data as unknown as AttemptView;
  const { data: course } = await supabase.from("courses").select("slug, title").eq("id", view.course_id).maybeSingle();
  const back = view.mine && course ? `/dashboard/courses/${course.slug}` : `/instructor/courses/${view.course_id}/exams/${view.exam_id}`;

  const header = (
    <div className="flex flex-col gap-2">
      <Link href={back} className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> {view.mine ? course?.title ?? "Back" : "Exam results"}
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight">{view.exam_title}</h1>
      <p className="text-sm text-muted-foreground">Attempt {view.attempt_no} of {view.max_attempts} · pass mark {view.pass_pct}%</p>
    </div>
  );

  if (view.status === "in_progress") {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
        {header}
        {view.mine ? (
          <ExamRunner key={view.attempt_id} view={view} />
        ) : (
          <p className="text-sm text-muted-foreground">This attempt is still in progress. Results show here once it is handed in.</p>
        )}
      </div>
    );
  }

  const pct = view.max_score ? Math.round(((view.score ?? 0) * 100) / view.max_score) : 0;
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      {header}
      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle className="text-3xl tabular-nums">{pct}%</CardTitle>
            <CardDescription>
              {view.score} of {view.max_score} points ·{" "}
              {view.status === "timed_out" ? "handed in when time ran out" : "handed in"}
              {view.submitted_at ? <> · <LocalTime iso={view.submitted_at} /></> : null}
            </CardDescription>
          </div>
          <Badge variant={view.passed ? "default" : "secondary"} className="text-sm">{view.passed ? "Passed" : "Not passed"}</Badge>
        </CardHeader>
        {!view.reveal && (
          <CardContent>
            <p className="text-sm text-muted-foreground">Correct answers are not shown for this exam right now.</p>
          </CardContent>
        )}
      </Card>

      {view.mine && view.passed && course && (
        // Bug B29: after passing, point to the course page, where the certificate is claimed.
        <Card>
          <CardHeader className="flex-row flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base">Next: your certificate</CardTitle>
              <CardDescription>Your course page shows your overall score and the button to get your certificate once you qualify.</CardDescription>
            </div>
            <Link href={`/dashboard/courses/${course.slug}`} className={buttonVariants({ size: "sm" })}>Get my certificate</Link>
          </CardHeader>
        </Card>
      )}

      {view.reveal && (
        <ol className="flex flex-col gap-4">
          {view.questions.map((q, i) => (
            <li key={q.id} className="flex flex-col gap-3 rounded-lg border border-border p-4">
              <div className="flex items-start justify-between gap-3">
                <p className="whitespace-pre-wrap font-medium"><span className="text-muted-foreground">{i + 1}. </span>{q.prompt}</p>
                {q.correct ? <CheckCircle2 className="size-5 shrink-0 text-emerald-600" aria-label="Correct" />
                  : <XCircle className="size-5 shrink-0 text-destructive" aria-label="Incorrect" />}
              </div>
              <ul className="flex flex-col gap-1.5 text-sm">
                {q.options.map((o) => {
                  const right = q.correct_option_ids?.includes(o.id);
                  const picked = q.selected.includes(o.id);
                  return (
                    <li key={o.id} className={cn("rounded-md border border-border px-3 py-2", right && "border-emerald-600/60 bg-emerald-600/5", picked && !right && "border-destructive/60 bg-destructive/5")}>
                      {o.text}
                      {picked && <span className="ml-2 text-xs text-muted-foreground">(your answer)</span>}
                      {right && <span className="ml-2 text-xs text-emerald-700 dark:text-emerald-400">correct</span>}
                    </li>
                  );
                })}
              </ul>
              {q.explanation && <p className="whitespace-pre-wrap text-sm text-muted-foreground">{q.explanation}</p>}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
