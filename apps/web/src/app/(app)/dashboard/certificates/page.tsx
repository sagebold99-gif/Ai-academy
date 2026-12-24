import type { Metadata } from "next";
import Link from "next/link";
import { Award } from "lucide-react";
import { LocalTime } from "@/components/form-shell";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "My certificates" };

export default async function MyCertificates() {
  await requireUser("/dashboard/certificates");
  const supabase = await createClient();
  const { data } = await supabase.rpc("my_certificates");
  const certs = data ?? [];
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">My certificates</h1>
        <p className="text-sm text-muted-foreground">Each certificate has a public link anyone can use to check it.</p>
      </div>
      {certs.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">No certificates yet</CardTitle>
            <CardDescription>Finish a course and reach its pass mark, then claim your certificate from the course page.</CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {certs.map((c) => (
            <Card key={c.code}>
              <CardHeader className="gap-3">
                <div className="flex items-start justify-between gap-3">
                  <Award className="size-6 text-primary" />
                  {c.revoked ? <Badge variant="destructive">Revoked</Badge> : <Badge variant="secondary">{c.score_pct}%</Badge>}
                </div>
                <CardTitle className="text-base">{c.course_title}</CardTitle>
                <CardDescription>
                  Issued <LocalTime iso={c.issued_at} /> · <span className="font-mono">{c.code}</span>
                </CardDescription>
                <div className="flex flex-wrap gap-2">
                  <Link href={`/certificates/${c.code}`} className={buttonVariants({ size: "sm" })}>View and share</Link>
                  {!c.revoked && <a href={`/certificates/${c.code}/pdf`} className={buttonVariants({ size: "sm", variant: "outline" })}>Download PDF</a>}
                  {c.course_slug && <Link href={`/dashboard/courses/${c.course_slug}`} className={buttonVariants({ size: "sm", variant: "outline" })}>Course</Link>}
                </div>
              </CardHeader>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
