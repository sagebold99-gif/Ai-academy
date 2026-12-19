import type { Metadata } from "next";
import Link from "next/link";
import { FormShell, LocalTime } from "@/components/form-shell";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getEditableCourse } from "@/lib/lms/builder";
import { createClient } from "@/lib/supabase/server";
import { createExam } from "../../../actions";
import { ExamSettingsFields } from "./exam-settings-fields";

export const metadata: Metadata = { title: "Exams · Instructor" };

export default async function Exams({ params }: PageProps<"/instructor/courses/[id]/exams">) {
  const { id } = await params;
  const course = await getEditableCourse(id);
  const supabase = await createClient();
  const { data: exams } = await supabase
    .from("exams")
    .select("id, title, status, duration_minutes, pass_pct, max_attempts, opens_at, closes_at, exam_questions(count)")
    .eq("course_id", course.id)
    .order("created_at");

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3">
        {(exams ?? []).length === 0 && <p className="text-sm text-muted-foreground">No exams yet. Create one below, add questions, then publish it.</p>}
        {(exams ?? []).map((e) => {
          const n = (e.exam_questions as unknown as { count: number }[] | null)?.[0]?.count ?? 0;
          return (
            <Link key={e.id} href={`/instructor/courses/${course.id}/exams/${e.id}`}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-4 transition-colors hover:bg-muted/50">
              <div className="min-w-0">
                <p className="font-medium">{e.title}</p>
                <p className="text-sm text-muted-foreground">
                  {n} question{n === 1 ? "" : "s"} · {e.duration_minutes} min · pass {e.pass_pct}% · {e.max_attempts} attempt{e.max_attempts === 1 ? "" : "s"}
                  {e.opens_at ? <> · opens <LocalTime iso={e.opens_at} /></> : null}
                  {e.closes_at ? <> · closes <LocalTime iso={e.closes_at} /></> : null}
                </p>
              </div>
              <Badge variant={e.status === "published" ? "default" : "secondary"}>{e.status}</Badge>
            </Link>
          );
        })}
      </section>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">New exam</CardTitle>
          <CardDescription>A timed test with a server-side clock. It starts as a draft; add questions, then publish.</CardDescription>
        </CardHeader>
        <CardContent>
          <FormShell action={createExam} submitLabel="Create exam" pendingText="Creating…" className="grid gap-5 sm:grid-cols-2">
            <input type="hidden" name="courseId" value={course.id} />
            <ExamSettingsFields prefix="new-" />
          </FormShell>
        </CardContent>
      </Card>
    </div>
  );
}
