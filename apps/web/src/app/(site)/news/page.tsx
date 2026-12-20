import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { COURSES_FROM_NEWS, getNewsFeed, youtubeShortUrl } from "@/lib/news";
import { formatDateTime } from "@/lib/utils";

export const metadata: Metadata = {
  title: "AI news",
  description: "Short, sourced explainers of what changed in AI this week, with a 60-second video for each.",
  alternates: { canonical: "/news" },
  openGraph: { title: "AI news", description: "Short, sourced explainers of what changed in AI this week." },
};

const hostOf = (u: string) => {
  try {
    return new URL(u).host.replace(/^www\./, "");
  } catch {
    return u;
  }
};

async function Feed() {
  await connection();
  const items = await getNewsFeed();
  if (items.length === 0) {
    return <p className="text-muted-foreground">No news yet. New stories appear here once their video is out.</p>;
  }
  return (
    <ol className="flex flex-col gap-6">
      {items.map((n) => {
        const yt = youtubeShortUrl(n.youtube_id);
        return (
          <li key={n.id} id={n.id} className="rounded-lg border p-5">
            <article className="flex flex-col gap-3">
              <header className="flex flex-col gap-1">
                <h2 className="text-lg font-semibold tracking-tight">{n.headline}</h2>
                <p className="text-xs text-muted-foreground">
                  <time dateTime={n.posted_at}>{formatDateTime(n.posted_at)}</time>
                  {n.outlets.length > 0 && <> · From {n.outlets.join(", ")}</>}
                </p>
              </header>
              <p className="leading-relaxed">{n.summary}</p>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                {yt && <a href={yt} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">Watch on YouTube</a>}
                {n.instagram_url && (
                  <a href={n.instagram_url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">Watch on Instagram</a>
                )}
                {n.source_urls.map((u) => (
                  <a key={u} href={u} target="_blank" rel="noopener noreferrer nofollow" className="text-muted-foreground underline underline-offset-2">
                    {hostOf(u)}
                  </a>
                ))}
              </div>
            </article>
          </li>
        );
      })}
    </ol>
  );
}

export default function NewsPage() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6">
      <div className="mb-10 flex flex-col gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">AI news</h1>
        <p className="text-muted-foreground">
          What changed in AI, explained in a minute, with the sources. Want to build with it?
        </p>
        <div>
          <Link href={COURSES_FROM_NEWS} className={buttonVariants({ size: "sm" })}>Browse the courses</Link>
        </div>
      </div>
      <Suspense fallback={<div className="grid gap-6"><Skeleton className="h-40" /><Skeleton className="h-40" /></div>}>
        <Feed />
      </Suspense>
    </div>
  );
}
