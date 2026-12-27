import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { ActionButton } from "@/components/action-form";
import { Field, FormShell } from "@/components/form-shell";
import { NotesEditor } from "@/components/builder/notes-editor";
import { ResourcesEditor } from "@/components/builder/resources-editor";
import { QuizEditor, type EditorQuestion } from "@/components/builder/quiz-editor";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, NativeSelect } from "@/components/ui/input";
import { requireUser } from "@/lib/auth/dal";
import { getEditableCourse, isUuid } from "@/lib/lms/builder";
import { KIND_LABEL } from "@/lib/lms/format";
import { createClient } from "@/lib/supabase/server";
import { LESSON_KINDS } from "@/lib/validation/builder";
import { deleteLesson, saveQuiz, updateLesson } from "../../../../actions";

export const metadata: Metadata = { title: "Edit lesson · Instructor" };

export default async function LessonEditor({ params }: PageProps<"/instructor/courses/[id]/lessons/[lessonId]">) {
  const { id, lessonId } = await params;
  const [course, user] = await Promise.all([getEditableCourse(id), requireUser()]);
  if (!isUuid(lessonId)) notFound();
  const supabase = await createClient();
  const [{ data: lesson }, { data: content }] = await Promise.all([
    supabase.from("lessons").select("*").eq("id", lessonId).eq("course_id", course.id).maybeSingle(),
    supabase.from("lesson_content").select("*").eq("lesson_id", lessonId).maybeSingle(),
  ]);
  if (!lesson) notFound();
  const quiz = lesson.kind === "quiz" ? (await supabase.rpc("staff_get_quiz", { _lesson_id: lesson.id })).data : null;
  const resources = Array.isArray(content?.resources) ? (content.resources as { label?: string; url?: string }[]) : [];
  const published = course.status === "published";

  return (
    <div className="flex flex-col gap-6">
      <Link href={`/instructor/courses/${course.id}`} className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Curriculum
      </Link>

      <Card>
        <CardHeader>
          <CardTitle>{lesson.title}</CardTitle>
          <CardDescription>{KIND_LABEL[lesson.kind]} lesson</CardDescription>
        </CardHeader>
        <CardContent>
          <FormShell action={updateLesson} submitLabel="Save lesson" className="grid gap-5 sm:grid-cols-2">
            <input type="hidden" name="lessonId" value={lesson.id} />
            <Field name="title" label="Title"><Input id="title" name="title" defaultValue={lesson.title} required maxLength={160} /></Field>
            <Field name="slug" label="Web address"><Input id="slug" name="slug" defaultValue={lesson.slug} required pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={80} /></Field>
            <Field name="kind" label="Type">
              <NativeSelect id="kind" name="kind" defaultValue={lesson.kind}>
                {LESSON_KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
              </NativeSelect>
            </Field>
            <Field name="duration_minutes" label="Length in minutes"><Input id="duration_minutes" name="duration_minutes" type="number" min={1} max={600} defaultValue={lesson.duration_minutes} /></Field>
            <Field name="pass_pct" label="Pass mark for quizzes (%)"><Input id="pass_pct" name="pass_pct" type="number" min={1} max={100} defaultValue={lesson.pass_pct} /></Field>
            <label className="flex items-center gap-2 self-end pb-2 text-sm">
              <input type="checkbox" name="is_preview" defaultChecked={lesson.is_preview} /> Free preview (anyone can watch)
            </label>

            <div className="sm:col-span-2 grid gap-5 rounded-lg border border-border p-4 sm:grid-cols-3">
              <Field name="video_provider" label="Video">
                <NativeSelect id="video_provider" name="video_provider" defaultValue={content?.video_provider ?? ""}>
                  <option value="">No video</option>
                  <option value="youtube">YouTube (unlisted works)</option>
                  <option value="url">Direct link to a video file</option>
                  {content?.video_provider && !["youtube", "url"].includes(content.video_provider) && (
                    <option value={content.video_provider} disabled>{content.video_provider} (paid host, not set up)</option>
                  )}
                </NativeSelect>
              </Field>
              <Field name="video_ref" label="YouTube link or video URL" className="sm:col-span-2"
                hint="Upload to YouTube as Unlisted and paste the link. It plays without YouTube cookies.">
                <Input id="video_ref" name="video_ref" defaultValue={content?.video_ref ?? ""} maxLength={500} placeholder="https://youtu.be/…" />
              </Field>
            </div>

            <Field name="body_md" label="Lesson notes" hint="Markdown: headings, lists, code blocks and links" className="sm:col-span-2">
              <NotesEditor id="body_md" name="body_md" defaultValue={content?.body_md ?? ""} maxLength={100000} className="min-h-64 font-mono text-xs"
                draft={{ userId: user.id, page: `/instructor/lessons/${lesson.id}`, field: "body_md" }} />
            </Field>
            <Field name="resources" label="Resources" className="sm:col-span-2"
              hint="Links and files under the lesson. Files can be PDF, PowerPoint, Word, notebooks, images or CSV, up to 25 MB, and only people who can open the lesson get them. YouTube links play on the page.">
              <ResourcesEditor lessonId={lesson.id} initial={resources.filter((r) => r.url).map((r) => ({ label: r.label ?? r.url!, url: r.url! }))} />
            </Field>
          </FormShell>
        </CardContent>
      </Card>

      {lesson.kind === "quiz" && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Quiz questions</CardTitle>
            <CardDescription>Answers are kept on the server. Learners only see them after they submit.</CardDescription>
          </CardHeader>
          <CardContent>
            <QuizEditor lessonId={lesson.id} initial={((quiz ?? []) as unknown as (Omit<EditorQuestion, "explanation"> & { explanation: string | null })[]).map((q) => ({ ...q, explanation: q.explanation ?? "" }))} action={saveQuiz} />
          </CardContent>
        </Card>
      )}

      {!published && (
        <ActionButton action={deleteLesson} fields={{ lessonId: lesson.id }} variant="outline" size="sm" pendingText="Deleting…" className="items-start"
          confirm={`Delete the lesson "${lesson.title}"? Its notes, quiz and learners' progress on it are removed.`}>
          Delete this lesson
        </ActionButton>
      )}
    </div>
  );
}
