import type { Metadata } from "next";
import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireRole } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime, formatDay } from "@/lib/utils";
import type { Superadmin } from "@/lib/database.types";
import { weekSchema } from "@/lib/validation/ops";
import { SampleMarks } from "./forms";

export const metadata: Metadata = { title: "Week review" };

const COLUMNS = [["yes", "Approved"], ["no", "Rejected"], ["changed", "Redrafted"], ["expired", "Expired"], ["phone", "From the phone"]] as const;

export default async function WeekPage() {
  await requireRole(["admin"], "/admin/week");
  const supabase = await createClient();
  const [{ data, error }, owner] = await Promise.all([supabase.rpc("ops_admin_week"), supabase.rpc("ops_superadmin")]);
  if (error) throw new Error("Failed to load the week review");
  const w = weekSchema.parse(data);
  const canMark = ((owner.data ?? []) as Superadmin[])[0]?.is_me === true;
  const decided = w.decided.reduce((n, d) => n + d.yes + d.no, 0);

  return (
    <>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Week review</h1>
        <p className="text-sm text-muted-foreground">
          The last 7 days: {decided} decided{w.median_hours !== null ? `, half of them within ${w.median_hours} hours` : ""}.{" "}
          <Link href="/admin/approvals" className="underline">{w.waiting} waiting now</Link>.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Decisions</CardTitle>
          <CardDescription>By kind. &ldquo;Redrafted&rdquo; counts drafts that were edited or sent back.</CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {w.decided.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing was decided this week.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th className="py-2 pr-3 font-medium">Kind</th>
                  {COLUMNS.map(([k, label]) => <th key={k} className="px-3 py-2 text-right font-medium">{label}</th>)}
                </tr>
              </thead>
              <tbody className="divide-y">
                {w.decided.map((d) => (
                  <tr key={d.label}>
                    <td className="py-2 pr-3">{d.label}</td>
                    {COLUMNS.map(([k]) => <td key={k} className="px-3 py-2 text-right tabular-nums">{d[k]}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Answers to spot-check</CardTitle>
          <CardDescription>
            Went to learners this week without you: 1 in 10 of each kind, at least 5. One serious mistake, or 2 wrong among the last 40,
            and that kind asks you more again at once. A wrong help reply opens the request again on{" "}
            <Link href="/admin/help" className="underline">Help requests</Link>, so you can send the right one.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col divide-y text-sm">
          {w.samples.length === 0 && <p className="text-muted-foreground">None this week.</p>}
          {w.samples.map((s) => (
            <div key={`${s.kind}-${s.id}`} className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0">
              <p className="text-xs text-muted-foreground">{s.course} · {formatDateTime(s.answered_at)}{s.reopened ? " · the learner said this didn't help" : ""}</p>
              <p className="whitespace-pre-wrap font-medium">{s.question}</p>
              <p className="whitespace-pre-wrap">{s.answer}</p>
              {canMark && s.kind && <SampleMarks kind={s.kind} id={s.id} verdict={s.verdict ?? null} />}
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Next week and faults</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2 text-sm">
          <p>
            Content plan:{" "}
            <Link href="/admin/plan" className="underline">
              {w.next_plan ? `week of ${formatDay(w.next_plan.week_start)}, ${w.next_plan.status === "approved" ? "approved" : "waiting for you"}` : "not made yet"}
            </Link>
          </p>
          {w.faults.length === 0 ? <p>No health check is failing.</p> : (
            <ul className="list-disc pl-5 text-destructive">
              {w.faults.map((f) => <li key={f.label}>{f.label}{f.detail ? `: ${f.detail}` : ""}</li>)}
            </ul>
          )}
        </CardContent>
      </Card>
    </>
  );
}
