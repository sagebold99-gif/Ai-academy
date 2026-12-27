import type { Metadata } from "next";
import { ActionButton } from "@/components/action-form";
import { LocalTime } from "@/components/form-shell";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireRole } from "@/lib/auth/dal";
import { language } from "@/lib/code/languages";
import type { CodingTestStatus } from "@/lib/database.types";
import { createClient } from "@/lib/supabase/server";
import { setCodingMarking, setCodingTestStatus } from "./actions";

export const metadata: Metadata = { title: "Coding tests" };

const STATUS: Record<CodingTestStatus, { label: string; does: string }> = {
  draft: { label: "Hidden", does: "Hide" },
  trial: { label: "Trial, staff only", does: "Open to staff" },
  open: { label: "Open to learners", does: "Open to learners" },
};

/** Coding tests and their marking (docs/coding-tests.md). Learners' code isn't shown here. */
export default async function AdminCodingPage() {
  await requireRole(["admin"], "/admin/coding");
  const { data, error } = await (await createClient()).rpc("coding_admin_overview");
  if (error || !data) {
    return (
      <>
        <h1 className="text-2xl font-semibold tracking-tight">Coding tests</h1>
        <p className="text-sm text-muted-foreground">The database update for coding tests hasn&apos;t run yet.</p>
      </>
    );
  }
  const { marking, tests, questions } = data;
  return (
    <>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Coding tests</h1>
        <p className="text-sm text-muted-foreground">Timed tests marked by hidden tests. They are practice and never count toward a certificate.</p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Marking is {!marking.enabled ? "off" : marking.paused ? "paused" : "on"}</CardTitle>
          <CardDescription>
            {marking.runs} of {marking.monthly_cap} runs used this month · {data.waiting} waiting · {data.failed} we couldn&apos;t mark
            {marking.paused_until && <> · paused until <LocalTime iso={marking.paused_until} />: {marking.paused_why}</>}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <p className="text-sm text-muted-foreground">Each answer uses one run of Vercel&apos;s free sandbox allowance. While marking is off, paused or out of runs, answers are kept and marked later.</p>
          <div className="flex flex-wrap gap-2">
            {marking.paused_until && <ActionButton action={setCodingMarking} fields={{ enabled: "true" }} size="sm" pendingText="…">Try again now</ActionButton>}
            <ActionButton action={setCodingMarking} fields={{ enabled: String(!marking.enabled) }} variant="outline" size="sm" pendingText="…">
              {marking.enabled ? "Turn marking off" : "Turn marking on"}
            </ActionButton>
          </div>
        </CardContent>
      </Card>
      {tests.length === 0 && <p className="text-sm text-muted-foreground">No tests yet. Load the private question file first (docs/coding-tests.md).</p>}
      {tests.map((t) => (
        <Card key={t.id}>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-base">{t.title}</CardTitle>
              <Badge variant={t.status === "open" ? "default" : "secondary"}>{STATUS[t.status].label}</Badge>
            </div>
            <CardDescription>
              {t.questions} questions · {t.minutes} minutes · pass mark {t.pass_pct}% · {t.max_attempts} attempts each · taken by {t.learners} ({t.attempts} attempts)
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {(["trial", "open", "draft"] as const).filter((s) => s !== t.status).map((s) => (
              <ActionButton key={s} action={setCodingTestStatus} fields={{ testId: t.id, status: s }} size="sm" variant="outline" pendingText="…"
                confirm={s === "open" ? `Open "${t.title}" to every learner?` : undefined}>
                {STATUS[s].does}
              </ActionButton>
            ))}
          </CardContent>
        </Card>
      ))}
      {questions.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Questions</CardTitle>
            <CardDescription>Many answers with few full marks can mean a question or one of its tests is unfair.</CardDescription>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-muted-foreground"><th className="py-1 pr-4 font-medium">Question</th><th className="py-1 pr-4 font-medium">Language</th><th className="py-1 pr-4 font-medium">Answers</th><th className="py-1 pr-4 font-medium">Full marks</th><th className="py-1 font-medium">Too slow</th></tr></thead>
              <tbody className="tabular-nums">
                {questions.map((q) => (
                  <tr key={q.title} className="border-t border-border"><td className="py-1.5 pr-4">{q.title}</td><td className="py-1.5 pr-4">{language(q.language).label}</td><td className="py-1.5 pr-4">{q.answers}</td><td className="py-1.5 pr-4">{q.full_marks}</td><td className="py-1.5">{q.slow}</td></tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}
    </>
  );
}
