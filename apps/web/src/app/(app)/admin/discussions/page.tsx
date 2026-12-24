import type { Metadata } from "next";
import Link from "next/link";
import { LocalTime } from "@/components/form-shell";
import { Card, CardContent } from "@/components/ui/card";
import { requireRole } from "@/lib/auth/dal";
import type { OpenQuestion } from "@/lib/database.types";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Course questions" };

export default async function OpenQuestionsPage() {
  await requireRole(["admin"], "/admin/discussions");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("discussion_admin_open", { _limit: 200 });
  const missing = error?.code === "PGRST202";
  if (error && !missing) throw new Error("Failed to load course questions");
  const rows = (data ?? []) as OpenQuestion[];

  return (
    <>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Course questions</h1>
        <p className="text-sm text-muted-foreground">
          Questions in course discussions that no instructor has answered yet, oldest first. Your reply marks the question
          answered and emails the person who asked.
        </p>
      </div>
      {missing && (
        <Card><CardContent className="py-6 text-sm text-muted-foreground">
          This needs the database update 20261224700000_learner_support.sql. Run the db-migrate-prod workflow to add it.
        </CardContent></Card>
      )}
      {!missing && rows.length === 0 && <Card><CardContent className="py-6 text-sm text-muted-foreground">No questions are waiting.</CardContent></Card>}
      {rows.length > 0 && (
        <ul className="flex flex-col divide-y divide-border rounded-xl border border-border">
          {rows.map((q) => (
            <li key={q.id}>
              <Link href={`/dashboard/courses/${q.course_slug}/discussion/${q.id}`} className="flex flex-col gap-1 p-4 hover:bg-accent/40">
                <span className="font-medium">{q.title}</span>
                <span className="text-xs text-muted-foreground">
                  {q.course_title} · {q.author} · <LocalTime iso={q.created_at} /> · {q.reply_count} {q.reply_count === 1 ? "reply" : "replies"}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
