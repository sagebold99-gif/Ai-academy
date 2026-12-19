import type { Metadata } from "next";
import { LocalTime } from "@/components/form-shell";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { getEditableCourse } from "@/lib/lms/builder";
import { pct } from "@/lib/lms/format";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Learners · Instructor" };

const SOURCE = { free: "Free", purchase: "Paid", admin: "Added by admin", path: "Learning path" } as const;

export default async function Learners({ params }: PageProps<"/instructor/courses/[id]/learners">) {
  const { id } = await params;
  const course = await getEditableCourse(id);
  const supabase = await createClient();
  const { data: roster, error } = await supabase.rpc("staff_course_roster", { _course_id: course.id });
  const rows = roster ?? [];
  const done = rows.filter((r) => r.completed_at).length;

  if (error) return <p className="text-sm text-destructive">Could not load learners.</p>;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        {rows.length} enrolled · {done} completed{rows.length ? ` (${pct(done, rows.length)}%)` : ""}
      </p>
      {rows.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">Nobody has enrolled yet.</p>
      ) : (
        <Table>
          <THead>
            <TR><TH>Learner</TH><TH>Joined</TH><TH>Progress</TH><TH className="text-right">Quizzes passed</TH><TH className="text-right">To grade</TH><TH>Last seen</TH></TR>
          </THead>
          <TBody>
            {rows.map((r) => {
              const p = pct(r.lessons_done, r.lessons_total);
              return (
                <TR key={r.user_id}>
                  <TD>
                    <p className="font-medium">{r.full_name || r.email}</p>
                    {r.full_name && <p className="text-xs text-muted-foreground">{r.email}</p>}
                  </TD>
                  <TD className="text-sm">
                    <LocalTime iso={r.enrolled_at} />
                    <p className="text-xs text-muted-foreground">{SOURCE[r.source]}</p>
                  </TD>
                  <TD className="min-w-40">
                    <div className="flex items-center gap-2">
                      <Progress value={p} />
                      <span className="text-xs tabular-nums text-muted-foreground">{r.lessons_done}/{r.lessons_total}</span>
                    </div>
                    {r.completed_at && <Badge className="mt-1 bg-success/15 text-success">Completed</Badge>}
                  </TD>
                  <TD className="text-right tabular-nums">{r.quizzes_passed}</TD>
                  <TD className="text-right tabular-nums">{r.submissions_pending || ""}</TD>
                  <TD className="text-sm text-muted-foreground">{r.last_viewed_at ? <LocalTime iso={r.last_viewed_at} /> : "Not started"}</TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      )}
    </div>
  );
}
