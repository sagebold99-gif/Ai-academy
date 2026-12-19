import type { Metadata } from "next";
import Link from "next/link";
import { ActionButton } from "@/components/action-form";
import { Field, FormShell } from "@/components/form-shell";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { getSessionUser } from "@/lib/auth/dal";
import { getEditableCourse } from "@/lib/lms/builder";
import { createClient } from "@/lib/supabase/server";
import { saveGrading, setCertificateRevoked, setLeaderboard } from "../../../actions";

export const metadata: Metadata = { title: "Grading · Instructor" };

const DEFAULTS = {
  weight_quizzes: 20,
  weight_assignments: 30,
  weight_exams: 50,
  pass_pct: 60,
  require_all_lessons: true,
  require_exams_passed: true,
  certificates_enabled: true,
  leaderboard_enabled: true,
};

const pct = (n: number | null) => (n == null ? "—" : `${n}%`);

export default async function Grading({ params }: PageProps<"/instructor/courses/[id]/grading">) {
  const { id } = await params;
  const course = await getEditableCourse(id);
  const supabase = await createClient();
  const [{ data: rules }, { data: scores }, user] = await Promise.all([
    supabase.from("course_grading").select("*").eq("course_id", course.id).maybeSingle(),
    supabase.rpc("staff_course_scores", { _course_id: course.id }),
    getSessionUser(),
  ]);
  const g = rules ?? DEFAULTS;
  const isAdmin = !!user?.roles.includes("admin");
  const rows = scores ?? [];

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Grading rules</CardTitle>
          <CardDescription>
            How the overall score is worked out and when a learner can claim a certificate. Parts with nothing to grade
            (for example no published exams) are left out and the other weights are scaled up. A course with nothing graded
            gives a certificate on completion.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FormShell action={saveGrading} submitLabel="Save rules" className="grid gap-5 sm:grid-cols-4">
            <input type="hidden" name="courseId" value={course.id} />
            <Field name="weight_quizzes" label="Quizzes weight (%)">
              <Input id="weight_quizzes" name="weight_quizzes" type="number" min={0} max={100} required defaultValue={g.weight_quizzes} />
            </Field>
            <Field name="weight_assignments" label="Assignments weight (%)">
              <Input id="weight_assignments" name="weight_assignments" type="number" min={0} max={100} required defaultValue={g.weight_assignments} />
            </Field>
            <Field name="weight_exams" label="Exams weight (%)" hint="The three add up to 100">
              <Input id="weight_exams" name="weight_exams" type="number" min={0} max={100} required defaultValue={g.weight_exams} />
            </Field>
            <Field name="pass_pct" label="Overall pass mark (%)">
              <Input id="pass_pct" name="pass_pct" type="number" min={0} max={100} required defaultValue={g.pass_pct} />
            </Field>
            <div className="flex flex-col gap-2 text-sm sm:col-span-4">
              {([
                ["require_all_lessons", "Learners must finish every lesson", g.require_all_lessons],
                ["require_exams_passed", "Learners must pass every published exam", g.require_exams_passed],
                ["certificates_enabled", "Learners can claim a certificate", g.certificates_enabled],
              ] as const).map(([name, label, on]) => (
                <label key={name} className="flex items-center gap-2">
                  <input type="hidden" name={name} value="false" />
                  <input type="checkbox" name={name} value="true" defaultChecked={on} /> {label}
                </label>
              ))}
            </div>
          </FormShell>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="text-base">Leaderboard</CardTitle>
            <CardDescription>
              {g.leaderboard_enabled
                ? "Learners see the top 10 by overall score. Only those who choose to be shown are listed, by first name and last initial."
                : "Off. Learners don't see a leaderboard for this course."}
            </CardDescription>
          </div>
          <ActionButton action={setLeaderboard} fields={{ courseId: course.id, enabled: g.leaderboard_enabled ? "false" : "true" }} size="sm" variant="outline">
            {g.leaderboard_enabled ? "Turn off" : "Turn on"}
          </ActionButton>
        </CardHeader>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Learner scores</CardTitle>
          <CardDescription>
            {rows.length === 0
              ? "No learners yet."
              : `${rows.length} learner${rows.length === 1 ? "" : "s"}, ${rows.filter((r) => r.certificate_code && !r.certificate_revoked).length} with a certificate.`}
          </CardDescription>
        </CardHeader>
        {rows.length > 0 && (
          <CardContent className="overflow-x-auto">
            <Table>
              <THead>
                <TR>
                  <TH>Learner</TH>
                  <TH>Lessons</TH>
                  <TH>Quizzes</TH>
                  <TH>Assignments</TH>
                  <TH>Exams</TH>
                  <TH>Overall</TH>
                  <TH>Certificate</TH>
                </TR>
              </THead>
              <TBody>
                {rows.map((r) => (
                  <TR key={r.user_id}>
                    <TD>{r.full_name || r.email}</TD>
                    <TD>{r.lessons_done}/{r.lessons_total}</TD>
                    <TD>{pct(r.quiz_pct)}</TD>
                    <TD>{pct(r.assignment_pct)}</TD>
                    <TD>{pct(r.exam_pct)}</TD>
                    <TD className="font-medium">{r.overall_pct}%</TD>
                    <TD>
                      {r.certificate_code ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <Link href={`/certificates/${r.certificate_code}`} className="font-mono text-xs hover:underline">{r.certificate_code}</Link>
                          {r.certificate_revoked && <Badge variant="outline">Revoked</Badge>}
                          {isAdmin && r.certificate_id && (r.certificate_revoked ? (
                            <ActionButton action={setCertificateRevoked} fields={{ certificateId: r.certificate_id, revoked: "false" }} size="sm" variant="outline">Restore</ActionButton>
                          ) : (
                            <details>
                              <summary className="cursor-pointer text-xs text-muted-foreground">Revoke</summary>
                              <FormShell action={setCertificateRevoked} submitLabel="Revoke" size="sm" className="mt-2 w-64">
                                <input type="hidden" name="certificateId" value={r.certificate_id} />
                                <input type="hidden" name="revoked" value="true" />
                                <Field id={`why-${r.certificate_id}`} name="reason" label="Reason (kept in the audit log)">
                                  <Input id={`why-${r.certificate_id}`} name="reason" required maxLength={500} />
                                </Field>
                              </FormShell>
                            </details>
                          ))}
                        </div>
                      ) : r.eligible ? <Badge variant="secondary">Can claim</Badge> : <span className="text-muted-foreground">—</span>}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </CardContent>
        )}
      </Card>
    </div>
  );
}
