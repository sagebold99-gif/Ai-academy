import type { Metadata } from "next";
import { ExternalLink } from "lucide-react";
import { ActionButton } from "@/components/action-form";
import { Field, FormShell, LocalTime, TzField } from "@/components/form-shell";
import { Markdown } from "@/components/markdown";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { getEditableCourse } from "@/lib/lms/builder";
import type { GradingSuggestion } from "@/lib/database.types";
import { createClient } from "@/lib/supabase/server";
import { createAssignment, deleteAssignment, gradeSubmission, setAssignmentStatus } from "../../../actions";

export const metadata: Metadata = { title: "Assignments · Instructor" };

const KIND_LABEL = { text: "Written answer", link: "Link (GitHub, Colab, doc)", text_or_link: "Written answer or link" } as const;
const SUB_BADGE = { submitted: "Needs grading", graded: "Graded", returned: "Returned for revision" } as const;

export default async function Assignments({ params }: PageProps<"/instructor/courses/[id]/assignments">) {
  const { id } = await params;
  const course = await getEditableCourse(id);
  const supabase = await createClient();
  const [{ data: assignments }, { data: subs }, { data: roster }] = await Promise.all([
    supabase.from("assignments").select("*").eq("course_id", course.id).order("created_at"),
    supabase.from("assignment_submissions").select("*").eq("course_id", course.id).order("submitted_at", { ascending: false }),
    supabase.rpc("staff_course_roster", { _course_id: course.id }),
  ]);
  const who = new Map((roster ?? []).map((r) => [r.user_id, r.full_name || r.email]));
  // The grading assistant's suggestions the superadmin approved (only for submissions waiting for a grade).
  const waitingSubs = (subs ?? []).filter((s) => s.status === "submitted").slice(0, 50);
  const suggestions = new Map(
    (await Promise.all(waitingSubs.map(async (s) => {
      const { data } = await supabase.rpc("grading_suggestion", { _submission: s.id });
      return [s.id, data?.[0] ?? null] as const;
    }))).filter((e): e is readonly [string, GradingSuggestion] => e[1] !== null),
  );
  const lessons = course.modules.flatMap((m) => m.lessons);

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">New assignment</CardTitle>
          <CardDescription>Starts as a draft. Publish it when learners should see it.</CardDescription>
        </CardHeader>
        <CardContent>
          <FormShell action={createAssignment} submitLabel="Create assignment" pendingText="Creating…" resetOnOk className="grid gap-5 sm:grid-cols-2">
            <input type="hidden" name="courseId" value={course.id} />
            <TzField />
            <Field name="title" label="Title" className="sm:col-span-2"><Input id="title" name="title" required minLength={3} maxLength={160} placeholder="Build a RAG chatbot over your notes" /></Field>
            <Field name="instructions_md" label="Instructions" hint="Markdown is supported" className="sm:col-span-2">
              <Textarea id="instructions_md" name="instructions_md" maxLength={20000} className="min-h-32" />
            </Field>
            <Field name="lesson_id" label="Linked lesson (optional)">
              <NativeSelect id="lesson_id" name="lesson_id" defaultValue="">
                <option value="">None</option>
                {lessons.map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}
              </NativeSelect>
            </Field>
            <Field name="due_at" label="Due (your local time, optional)"><Input id="due_at" name="due_at" type="datetime-local" /></Field>
            <Field name="max_points" label="Points"><Input id="max_points" name="max_points" type="number" min={1} max={1000} defaultValue={100} /></Field>
            <Field name="submission_kind" label="Learners submit">
              <NativeSelect id="submission_kind" name="submission_kind" defaultValue="text_or_link">
                {(Object.keys(KIND_LABEL) as (keyof typeof KIND_LABEL)[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
              </NativeSelect>
            </Field>
          </FormShell>
        </CardContent>
      </Card>

      {(assignments ?? []).length === 0 && <p className="text-sm text-muted-foreground">No assignments yet.</p>}
      {(assignments ?? []).map((a) => {
        const mine = (subs ?? []).filter((s) => s.assignment_id === a.id);
        const waiting = mine.filter((s) => s.status === "submitted").length;
        return (
          <Card key={a.id}>
            <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <CardTitle className="text-base">{a.title}</CardTitle>
                <CardDescription>
                  {a.max_points} points · {KIND_LABEL[a.submission_kind as keyof typeof KIND_LABEL] ?? a.submission_kind}
                  {a.due_at ? <> · due <LocalTime iso={a.due_at} /></> : null}
                  {" · "}{mine.length} submitted{waiting ? `, ${waiting} to grade` : ""}
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={a.status === "published" ? "default" : "secondary"}>{a.status}</Badge>
                {a.status !== "published" && <ActionButton action={setAssignmentStatus} fields={{ assignmentId: a.id, status: "published" }} size="sm">Publish</ActionButton>}
                {a.status === "published" && <ActionButton action={setAssignmentStatus} fields={{ assignmentId: a.id, status: "archived" }} variant="outline" size="sm">Archive</ActionButton>}
                {mine.length === 0 && <ActionButton action={deleteAssignment} fields={{ assignmentId: a.id }} variant="ghost" size="sm" pendingText="Deleting…">Delete</ActionButton>}
              </div>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              {a.instructions_md && (
                <details>
                  <summary className="cursor-pointer text-sm text-muted-foreground">Instructions</summary>
                  <div className="mt-2"><Markdown>{a.instructions_md}</Markdown></div>
                </details>
              )}
              {mine.map((s) => (
                <div key={s.id} className="flex flex-col gap-3 rounded-lg border border-border p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-medium">{who.get(s.user_id) ?? "Learner"}</p>
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <LocalTime iso={s.submitted_at} />
                      {s.is_late && <Badge variant="outline">Late</Badge>}
                      {s.revision > 1 && <Badge variant="outline">Revision {s.revision}</Badge>}
                      <Badge variant={s.status === "submitted" ? "default" : "secondary"}>{SUB_BADGE[s.status as keyof typeof SUB_BADGE] ?? s.status}</Badge>
                    </div>
                  </div>
                  {s.body_text && <p className="whitespace-pre-wrap text-sm">{s.body_text}</p>}
                  {s.link_url && (
                    <a href={s.link_url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex w-fit items-center gap-1 break-all text-sm text-primary hover:underline">
                      {s.link_url} <ExternalLink className="size-3.5 shrink-0" />
                    </a>
                  )}
                  {suggestions.has(s.id) && (
                    <div className="rounded-md bg-muted/50 p-3 text-sm">
                      <p className="text-xs font-medium text-muted-foreground">
                        Suggested by the grading assistant · {suggestions.get(s.id)!.points} of {a.max_points} points
                      </p>
                      <p className="mt-1 whitespace-pre-wrap">{suggestions.get(s.id)!.feedback}</p>
                      <p className="mt-1 text-xs text-muted-foreground">A suggestion only: your grade and feedback below are what the learner sees.</p>
                    </div>
                  )}
                  <FormShell action={gradeSubmission} submitLabel={s.status === "graded" ? "Update grade" : "Save grade"} size="sm" className="grid gap-3 sm:grid-cols-[8rem_1fr]">
                    <input type="hidden" name="submissionId" value={s.id} />
                    <Field id={`pts-${s.id}`} name="points" label={`Points out of ${a.max_points}`}>
                      <Input id={`pts-${s.id}`} name="points" type="number" min={0} max={a.max_points} defaultValue={s.points ?? ""} required />
                    </Field>
                    <Field id={`fb-${s.id}`} name="feedback" label="Feedback">
                      <Textarea id={`fb-${s.id}`} name="feedback" defaultValue={s.feedback ?? ""} maxLength={5000} className="min-h-16" />
                    </Field>
                    <label className="flex items-center gap-2 text-sm sm:col-span-2">
                      <input type="checkbox" name="return_for_revision" /> Return for revision (learner can resubmit)
                    </label>
                  </FormShell>
                </div>
              ))}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
