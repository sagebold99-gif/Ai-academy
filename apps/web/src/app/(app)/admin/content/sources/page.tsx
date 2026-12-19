import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireRole } from "@/lib/auth/dal";
import type { ContentSource } from "@/lib/database.types";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/utils";
import { SourceForm } from "./source-form";

export const metadata: Metadata = { title: "News sources" };

export default async function SourcesPage() {
  await requireRole(["admin"], "/admin/content/sources");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("content_admin_sources");
  if (error) throw new Error("Failed to load sources");
  const sources = (data ?? []) as ContentSource[];

  return (
    <>
      <div>
        <Link href="/admin/content" className="text-sm text-muted-foreground hover:underline">← Content</Link>
        <h1 className="text-2xl font-semibold tracking-tight">News sources</h1>
        <p className="text-sm text-muted-foreground">
          Weight 1 to 10 sets how much a source counts in the ranking. A feed that fails shows its error here after the next run.
        </p>
      </div>

      <div className="grid gap-4">
        {sources.map((s) => (
          <Card key={s.id}>
            <CardHeader className="pb-2">
              <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                {s.name}
                {!s.enabled && <Badge variant="outline">Off</Badge>}
                {s.last_error && <Badge variant="destructive">Last run failed: {s.last_error}</Badge>}
              </CardTitle>
              <CardDescription>
                {s.item_count} articles collected · {s.last_fetched_at ? `last read ${formatDateTime(s.last_fetched_at)}` : "not read yet"}
              </CardDescription>
            </CardHeader>
            <CardContent><SourceForm source={s} /></CardContent>
          </Card>
        ))}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Add a source</CardTitle>
            <CardDescription>An RSS or Atom feed link, or a Hacker News search API link.</CardDescription>
          </CardHeader>
          <CardContent><SourceForm /></CardContent>
        </Card>
      </div>
    </>
  );
}
