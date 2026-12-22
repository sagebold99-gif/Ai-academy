import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireRole } from "@/lib/auth/dal";
import type { ResearchAdminView } from "@/lib/database.types";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/utils";
import { ResearchSettingsForm, ResearchTopicForm } from "./forms";

export const metadata: Metadata = { title: "Research videos" };

const STATUS_LABEL = { found: "Found", queued: "Video queued", failed: "Plan failed" } as const;
const arxivHref = (u: string) => (/^https:\/\/arxiv\.org\/abs\/\d{4}\.\d{4,5}$/.test(u) ? u : undefined);

export default async function ResearchPage() {
  await requireRole(["admin"], "/admin/content/research");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("content_admin_research");
  if (error || !data) throw new Error("Failed to load research settings");
  const view = data as ResearchAdminView;
  const topicLabel = new Map(view.topics.map((t) => [t.id, t.label]));

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link href="/admin/content" className="text-sm text-muted-foreground hover:underline">← Content</Link>
          <h1 className="text-2xl font-semibold tracking-tight">Research videos</h1>
          <p className="text-sm text-muted-foreground">
            Recent AI papers from arXiv, one animated video each. Nothing posts until you approve it on the Videos page.
          </p>
        </div>
        <Link href="/admin/content/videos" className={buttonVariants({ variant: "outline", size: "sm" })}>Videos</Link>
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            Daily research videos {view.settings.enabled ? <Badge>On</Badge> : <Badge variant="outline">Off</Badge>}
          </CardTitle>
          <CardDescription>Runs at 05:50 IST; the video is made on the next video run and waits for review.</CardDescription>
        </CardHeader>
        <CardContent><ResearchSettingsForm settings={view.settings} /></CardContent>
      </Card>

      <section className="grid gap-3">
        <h2 className="text-lg font-semibold">Recent papers</h2>
        {view.papers.length === 0 && <p className="text-sm text-muted-foreground">No papers yet. They show here after the first daily run.</p>}
        <div className="grid gap-2">
          {view.papers.map((p) => (
            <Card key={p.id}>
              <CardContent className="grid gap-1 py-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={p.status === "failed" ? "destructive" : p.status === "queued" ? "default" : "outline"}>
                    {STATUS_LABEL[p.status]}
                  </Badge>
                  {p.video_status && <Badge variant="secondary">Video: {p.video_status}</Badge>}
                  <Badge variant="outline">{topicLabel.get(p.topic_id) ?? p.topic_id}</Badge>
                  <span className="text-muted-foreground">{p.published} · found {formatDateTime(p.created_at)}</span>
                </div>
                {arxivHref(p.url) ? (
                  <a href={arxivHref(p.url)} target="_blank" rel="noopener noreferrer nofollow" className="font-medium hover:underline">{p.title}</a>
                ) : <span className="font-medium">{p.title}</span>}
                {p.last_error && <p className="text-xs text-destructive">{p.last_error}</p>}
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      <section className="grid gap-3">
        <h2 className="text-lg font-semibold">Topics</h2>
        <p className="text-sm text-muted-foreground">
          Topics take turns: each day the one used longest ago goes first. A paper counts for a topic when it is in one of
          its arXiv categories and its abstract has one of its keywords.
        </p>
        <div className="grid gap-4 md:grid-cols-2">
          {view.topics.map((t) => (
            <Card key={t.id}>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  {t.label} {!t.enabled && <Badge variant="outline">Off</Badge>}
                </CardTitle>
                <CardDescription>{t.last_used_at ? `Last video queued ${formatDateTime(t.last_used_at)}` : "No video yet"}</CardDescription>
              </CardHeader>
              <CardContent><ResearchTopicForm topic={t} /></CardContent>
            </Card>
          ))}
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-base">Add a topic</CardTitle></CardHeader>
            <CardContent><ResearchTopicForm /></CardContent>
          </Card>
        </div>
      </section>
    </>
  );
}
