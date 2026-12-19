import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { Field, FormShell } from "@/components/form-shell";
import { requireRole } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { formatINR } from "@/lib/utils";
import { createCourse } from "./actions";

export const metadata: Metadata = { title: "My courses · Instructor" };

export default async function InstructorHome() {
  const user = await requireRole(["instructor", "admin"], "/instructor");
  const isAdmin = user.roles.includes("admin");
  const supabase = await createClient();
  let q = supabase.from("courses").select("id, slug, title, status, price_paise, instructor_id, updated_at").order("updated_at", { ascending: false });
  if (!isAdmin) q = q.eq("instructor_id", user.id);
  const [{ data: courses }, { data: stats }] = await Promise.all([q, supabase.from("course_stats").select("*")]);
  const st = new Map((stats ?? []).map((s) => [s.course_id, s]));

  return (
    <>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{isAdmin ? "All courses" : "My courses"}</h1>
        <p className="text-sm text-muted-foreground">
          Build the curriculum, schedule live classes, set assignments and follow your learners.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>New course</CardTitle>
          <CardDescription>It starts as a draft. Nobody sees it until you publish.</CardDescription>
        </CardHeader>
        <CardContent>
          <FormShell action={createCourse} submitLabel="Create course" pendingText="Creating…" className="sm:flex-row sm:items-end">
            <Field name="title" label="Title" className="flex-1"><Input id="title" name="title" required minLength={3} maxLength={120} placeholder="Prompt engineering for developers" /></Field>
            <Field name="slug" label="Web address" className="flex-1" hint="/courses/your-slug"><Input id="slug" name="slug" required pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={80} placeholder="prompt-engineering" /></Field>
          </FormShell>
        </CardContent>
      </Card>

      {(courses ?? []).length === 0 ? (
        <p className="text-sm text-muted-foreground">No courses yet.</p>
      ) : (
        <Table>
          <THead>
            <TR><TH>Course</TH><TH>Status</TH><TH className="text-right">Price</TH><TH className="text-right">Modules</TH><TH className="text-right">Lessons</TH></TR>
          </THead>
          <TBody>
            {(courses ?? []).map((c) => (
              <TR key={c.id}>
                <TD>
                  <Link href={`/instructor/courses/${c.id}`} className="font-medium hover:text-primary">{c.title}</Link>
                  <p className="text-xs text-muted-foreground">/{c.slug}{isAdmin && c.instructor_id !== user.id ? " · another instructor" : ""}</p>
                </TD>
                <TD><Badge variant={c.status === "published" ? "default" : "secondary"}>{c.status}</Badge></TD>
                <TD className="text-right tabular-nums">{c.price_paise ? formatINR(c.price_paise) : "Free"}</TD>
                <TD className="text-right tabular-nums">{st.get(c.id)?.module_count ?? 0}</TD>
                <TD className="text-right tabular-nums">{st.get(c.id)?.lesson_count ?? 0}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </>
  );
}
