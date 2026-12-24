import type { Metadata } from "next";
import Link from "next/link";
import { ArrowDown, ArrowUp, Pencil, Trash2 } from "lucide-react";
import { ActionButton } from "@/components/action-form";
import { Field, FormShell } from "@/components/form-shell";
import { LessonIcon } from "@/components/lms/lesson-icon";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { getEditableCourse } from "@/lib/lms/builder";
import { KIND_LABEL } from "@/lib/lms/format";
import { addLesson, addModule, deleteModule, moveLesson, moveModule, updateModule } from "../../actions";

export const metadata: Metadata = { title: "Curriculum · Instructor" };

function MoveButtons({ id, first, last, kind }: { id: string; first: boolean; last: boolean; kind: "module" | "lesson" }) {
  const act = kind === "module" ? moveModule : moveLesson;
  return (
    <div className="flex gap-1">
      {!first && (
        <ActionButton action={act} fields={{ id, direction: "up" }} variant="ghost" size="icon" pendingText="…">
          <ArrowUp className="size-4" /><span className="sr-only">Move up</span>
        </ActionButton>
      )}
      {!last && (
        <ActionButton action={act} fields={{ id, direction: "down" }} variant="ghost" size="icon" pendingText="…">
          <ArrowDown className="size-4" /><span className="sr-only">Move down</span>
        </ActionButton>
      )}
    </div>
  );
}

export default async function Curriculum({ params }: PageProps<"/instructor/courses/[id]">) {
  const { id } = await params;
  const course = await getEditableCourse(id);
  const published = course.status === "published";
  const base = `/instructor/courses/${course.id}`;

  return (
    <div className="flex flex-col gap-4">
      {course.modules.length === 0 && (
        <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
          Start with a module, for example “Getting started”, then add lessons to it.
        </p>
      )}

      {course.modules.map((m, mi) => (
        <Card key={m.id}>
          <CardHeader className="flex-row items-start justify-between gap-3">
            <div className="min-w-0">
              <CardTitle className="text-base">{mi + 1}. {m.title}</CardTitle>
              {m.summary && <p className="mt-1 text-sm text-muted-foreground">{m.summary}</p>}
            </div>
            <div className="flex items-center gap-1">
              <MoveButtons id={m.id} first={mi === 0} last={mi === course.modules.length - 1} kind="module" />
              {!published && (
                <ActionButton action={deleteModule} fields={{ moduleId: m.id }} variant="ghost" size="icon" pendingText="…"
                  confirm={`Delete the module "${m.title}" and every lesson in it?`}>
                  <Trash2 className="size-4" /><span className="sr-only">Delete module and its lessons</span>
                </ActionButton>
              )}
            </div>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <ol className="flex flex-col divide-y divide-border rounded-lg border border-border">
              {m.lessons.length === 0 && <li className="px-3 py-3 text-sm text-muted-foreground">No lessons yet.</li>}
              {m.lessons.map((l, li) => (
                <li key={l.id} className="flex items-center gap-3 px-3 py-2">
                  <LessonIcon kind={l.kind} />
                  <Link href={`${base}/lessons/${l.id}`} className="min-w-0 flex-1 truncate text-sm font-medium hover:text-primary">
                    {l.title}
                  </Link>
                  <span className="hidden text-xs text-muted-foreground sm:inline">{KIND_LABEL[l.kind]} · {l.duration_minutes}m</span>
                  {l.is_preview && <Badge variant="outline">Preview</Badge>}
                  <MoveButtons id={l.id} first={li === 0} last={li === m.lessons.length - 1} kind="lesson" />
                  <Link href={`${base}/lessons/${l.id}`} className="text-muted-foreground hover:text-foreground" aria-label={`Edit ${l.title}`}>
                    <Pencil className="size-4" />
                  </Link>
                </li>
              ))}
            </ol>

            <div className="grid gap-4 lg:grid-cols-2">
              <FormShell action={addLesson} submitLabel="Add lesson" pendingText="Adding…" size="sm" resetOnOk>
                <input type="hidden" name="moduleId" value={m.id} />
                <div className="flex gap-2">
                  <Field id={`lt-${m.id}`} name="title" label="New lesson" className="flex-1"><Input id={`lt-${m.id}`} name="title" required maxLength={160} placeholder="Lesson title" /></Field>
                  <Field id={`lk-${m.id}`} name="kind" label="Type">
                    <NativeSelect id={`lk-${m.id}`} name="kind" defaultValue="video">
                      {(["video", "article", "quiz", "lab"] as const).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
                    </NativeSelect>
                  </Field>
                </div>
              </FormShell>
              <details className="rounded-lg border border-border p-3">
                <summary className="cursor-pointer text-sm font-medium">Rename module</summary>
                <FormShell action={updateModule} submitLabel="Save module" size="sm" className="mt-3">
                  <input type="hidden" name="moduleId" value={m.id} />
                  <Field id={`mt-${m.id}`} name="title" label="Title"><Input id={`mt-${m.id}`} name="title" defaultValue={m.title} required maxLength={160} /></Field>
                  <Field id={`ms-${m.id}`} name="summary" label="Summary"><Textarea id={`ms-${m.id}`} name="summary" defaultValue={m.summary ?? ""} maxLength={1000} className="min-h-16" /></Field>
                </FormShell>
              </details>
            </div>
          </CardContent>
        </Card>
      ))}

      <Card>
        <CardContent className="pt-5">
          <FormShell action={addModule} submitLabel="Add module" pendingText="Adding…" resetOnOk className="sm:flex-row sm:items-end">
            <input type="hidden" name="courseId" value={course.id} />
            <Field id="new-module" name="title" label="New module" className="flex-1"><Input id="new-module" name="title" required maxLength={160} placeholder="Module title" /></Field>
          </FormShell>
        </CardContent>
      </Card>
    </div>
  );
}
