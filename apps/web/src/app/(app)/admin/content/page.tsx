import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireRole } from "@/lib/auth/dal";
import type { ContentStory, OnSiteStory } from "@/lib/database.types";
import { createClient } from "@/lib/supabase/server";
import { cn, formatDateTime } from "@/lib/utils";
import { STORY_STATUSES, storyListSchema } from "@/lib/validation/content";
import { AddStoryForm, StoryStatusButtons, TakeOffSiteButton } from "./story-forms";
import { MakeVideoButton } from "./videos/forms";

export const metadata: Metadata = { title: "Content" };

const TAB_LABEL = { picked: "Picked", candidate: "Candidates", dropped: "Dropped" } as const;

/** Only show web links as links; anything else is plain text. */
const safeHref = (u: string) => (/^https?:\/\//i.test(u) ? u : undefined);
const hostOf = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, "");
  } catch {
    return u;
  }
};

export default async function ContentPage({ searchParams }: PageProps<"/admin/content">) {
  await requireRole(["admin"], "/admin/content");
  const { status } = storyListSchema.parse(await searchParams);
  const supabase = await createClient();
  const [{ data, error }, onSite] = await Promise.all([
    supabase.rpc("content_admin_stories", { _status: status, _limit: 100 }), supabase.rpc("content_admin_on_site", { _limit: 60 }),
  ]);
  if (error) throw new Error("Failed to load stories");
  const stories = (data ?? []) as ContentStory[];
  // Empty until migration 20270113000000 is applied.
  const live = (onSite.data ?? []) as OnSiteStory[];

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Content</h1>
          <p className="text-sm text-muted-foreground">
            AI news collected every 4 hours. Picked stories can become videos: press Make video, or turn on automatic videos.
          </p>
        </div>
        <div className="flex gap-2">
          <Link href="/admin/content/videos" className={buttonVariants({ variant: "outline", size: "sm" })}>Videos</Link>
          <Link href="/admin/content/research" className={buttonVariants({ variant: "outline", size: "sm" })}>Research</Link>
          <Link href="/admin/content/brand" className={buttonVariants({ variant: "outline", size: "sm" })}>Social posts</Link>
          <Link href="/admin/content/sources" className={buttonVariants({ variant: "outline", size: "sm" })}>News sources</Link>
        </div>
      </div>

      <nav className="flex gap-2" aria-label="Story status">
        {STORY_STATUSES.map((s) => (
          <Link key={s} href={`/admin/content?status=${s}`} aria-current={s === status ? "page" : undefined}
            className={cn(buttonVariants({ variant: s === status ? "default" : "outline", size: "sm" }))}>
            {TAB_LABEL[s]}
          </Link>
        ))}
      </nav>

      {stories.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {status === "picked" ? "No picked stories yet. Pick one from Candidates or add one below." : "Nothing here."}
        </p>
      )}

      <div className="grid gap-4">
        {stories.map((s) => (
          <Card key={s.id}>
            <CardHeader className="flex flex-row items-start justify-between gap-4">
              <div className="grid gap-1">
                <CardTitle className="text-base">{s.title}</CardTitle>
                <CardDescription className="flex flex-wrap items-center gap-2">
                  {s.relevance !== null && <Badge>Relevance {s.relevance}/10</Badge>}
                  <Badge variant="outline">{s.item_count} {s.item_count === 1 ? "article" : "articles"}</Badge>
                  {s.origin === "research" ? <Badge variant="secondary">Research paper</Badge>
                    : s.origin !== "feed" && <Badge variant="secondary">Added by hand</Badge>}
                  <span>{formatDateTime(s.first_published_at ?? s.created_at)}</span>
                </CardDescription>
              </div>
              <div className="flex flex-col items-end gap-2">
                <StoryStatusButtons storyId={s.id} status={s.status} />
                {s.status === "picked" && s.summary && s.script && s.origin !== "research" && <MakeVideoButton storyId={s.id} />}
              </div>
            </CardHeader>
            <CardContent className="grid gap-3 text-sm">
              {s.summary ? <p>{s.summary}</p> : (
                <p className="text-muted-foreground">
                  {s.last_error ? `Summary failed: ${s.last_error}` : "Summary not written yet."}
                </p>
              )}
              {s.script && (
                <details>
                  <summary className="cursor-pointer text-muted-foreground">Video script</summary>
                  <p className="mt-2 whitespace-pre-line">{s.script}</p>
                </details>
              )}
              <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                {s.source_urls.map((u) => (
                  <li key={u}>
                    {safeHref(u) ? (
                      <a href={safeHref(u)} target="_blank" rel="noopener noreferrer nofollow" className="underline underline-offset-2">{hostOf(u)}</a>
                    ) : hostOf(u)}
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        ))}
      </div>

      {live.length > 0 && (
        <Card id="on-site" className="scroll-mt-20">
          <CardHeader>
            <CardTitle className="text-base">On the site now</CardTitle>
            <CardDescription>
              The write-ups on the <Link href="/news" className="underline underline-offset-4">AI news page</Link>, newest first. Take one off when it says something wrong. It then moves to Dropped.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col divide-y divide-border text-sm">
              {live.map((s) => (
                <li key={s.id} className="flex items-start justify-between gap-4 py-3 first:pt-0 last:pb-0">
                  <details className="min-w-0">
                    <summary className="cursor-pointer font-medium">{s.title}</summary>
                    <p className="mt-1">{s.summary}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{s.kind === "paper" ? "Paper explained" : "News"}, on the site since {formatDateTime(s.on_site_since)}</p>
                  </details>
                  <TakeOffSiteButton storyId={s.id} title={s.title} />
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Add a story by hand</CardTitle>
          <CardDescription>It is picked straight away and summarised on the next run.</CardDescription>
        </CardHeader>
        <CardContent><AddStoryForm /></CardContent>
      </Card>
    </>
  );
}
