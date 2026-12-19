import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { ActionButton } from "@/components/action-form";
import { QuizEditor, type EditorQuestion } from "@/components/builder/quiz-editor";
import { FormShell, LocalTime } from "@/components/form-shell";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { getEditableCourse } from "@/lib/lms/builder";
import { createClient } from "@/lib/supabase/server";
import { deleteExam, saveExamQuestions, setExamStatus, updateExam } from "../../../../actions";
import { ExamSettingsFields } from "../exam-settings-fields";

export const metadata: Metadata = { title: "Exam · Instructor" };

type StaffQuestion = Omit<EditorQuestion, "explanation"> & { explanation: string | null; points: number };

export default async function ExamDetail({ params }: PageProps<"/instructor/courses/[id]/exams/[examId]">) {
  const { id, examId } = await params;
  const course = await getEditableCourse(id);
  const supabase = await createClient();
  const { data: exam } = await supabase.from("exams").select("*").eq("id", examId).eq("course_id", course.id).maybeSingle();
  if (!exam) notFound();
  const [{ data: questions }, { data: locked }, { data: results }] = await Promise.all([
    supabase.rpc("staff_get_exam", { _exam_id: exam.id }),
    supabase.rpc("exam_has_attempts", { _exam_id: exam.id }),
    supabase.rpc("staff_exam_results", { _exam_id: exam.id }),
  ]);
  const qs = ((questions ?? []) as unknown as StaffQuestion[]).map((q) => ({ ...q, explanation: q.explanation ?? "" }));
  const totalPoints = qs.reduce((s, q) => s + q.points, 0);
  const rows = results ?? [];
  const passed = rows.filter((r) => r.passed).length;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link href={`/instructor/courses/${course.id}/exams`} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-4" /> All exams
          </Link>
          <h2 className="mt-1 text-lg font-semibold">{exam.title}</h2>
          <p className="text-sm text-muted-foreground">
            {qs.length} question{qs.length === 1 ? "" : "s"} · {totalPoints} point{totalPoints === 1 ? "" : "s"} · {exam.duration_minutes} min · pass {exam.pass_pct}%
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={exam.status === "published" ? "default" : "secondary"}>{exam.status}</Badge>
          {exam.status !== "published" && <ActionButton action={setExamStatus} fields={{ examId: exam.id, status: "published" }} size="sm">Publish</ActionButton>}
          {exam.status === "published" && <ActionButton action={setExamStatus} fields={{ examId: exam.id, status: "archived" }} variant="outline" size="sm">Archive</ActionButton>}
          {!locked && <ActionButton action={deleteExam} fields={{ examId: exam.id, courseId: course.id }} variant="ghost" size="sm" pendingText="Deleting…">Delete</ActionButton>}
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Results</CardTitle>
          <CardDescription>
            {rows.length === 0 ? "Nobody has taken this exam yet." : `${rows.length} learner${rows.length === 1 ? "" : "s"} took it, ${passed} passed.`}
          </CardDescription>
        </CardHeader>
        {rows.length > 0 && (
          <CardContent>
            <Table>
              <THead>
                <TR>
                  <TH>Learner</TH>
                  <TH>Attempts</TH>
                  <TH>Best</TH>
                  <TH>Result</TH>
                  <TH>Last submitted</TH>
                </TR>
              </THead>
              <TBody>
                {rows.map((r) => (
                  <TR key={r.user_id}>
                    <TD>
                      <Link href={`/dashboard/exams/${r.last_attempt_id}`} className="hover:underline">{r.full_name || r.email}</Link>
                    </TD>
                    <TD>{r.attempts}{r.in_progress ? " (one in progress)" : ""}</TD>
                    <TD>{r.best_pct == null ? "—" : `${r.best_pct}% (${r.best_score}/${r.max_score})`}</TD>
                    <TD>{r.best_pct == null ? <Badge variant="outline">In progress</Badge> : <Badge variant={r.passed ? "default" : "secondary"}>{r.passed ? "Passed" : "Not passed"}</Badge>}</TD>
                    <TD>{r.last_submitted_at ? <LocalTime iso={r.last_submitted_at} /> : "—"}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </CardContent>
        )}
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Questions</CardTitle>
          <CardDescription>
            {locked
              ? "Learners have taken this exam, so its questions are locked to keep scores fair. Create a new exam to change them."
              : "Saving replaces the whole set. You can publish once there is at least one question."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {locked ? (
            <ol className="flex list-decimal flex-col gap-3 pl-5 text-sm">
              {qs.map((q, i) => (
                <li key={i}>
                  <p className="font-medium">{q.prompt} <span className="font-normal text-muted-foreground">({q.points} pt{q.points === 1 ? "" : "s"})</span></p>
                  <ul className="mt-1 flex flex-col gap-0.5 text-muted-foreground">
                    {q.options.map((o) => <li key={o.id}>{q.correct_option_ids.includes(o.id) ? "✓ " : "· "}{o.text}</li>)}
                  </ul>
                </li>
              ))}
            </ol>
          ) : (
            <QuizEditor lessonId={exam.id} idField="examId" withPoints maxQuestions={200} saveLabel="Save questions" initial={qs} action={saveExamQuestions} />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Settings</CardTitle>
          {locked && <CardDescription>Changes apply to new attempts. Scores already given stay as they are.</CardDescription>}
        </CardHeader>
        <CardContent>
          <FormShell action={updateExam} submitLabel="Save settings" className="grid gap-5 sm:grid-cols-2">
            <input type="hidden" name="examId" value={exam.id} />
            <ExamSettingsFields prefix="edit-" d={exam} />
          </FormShell>
        </CardContent>
      </Card>
    </div>
  );
}
