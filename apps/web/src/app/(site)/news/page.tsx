import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { COURSES_FROM_NEWS, getNewsFeed, getSiteFeed, youtubeShortUrl } from "@/lib/news";
import { formatDateTime } from "@/lib/utils";

export const metadata: Metadata = {
  title: "AI news and papers",
  description: "Short, sourced explainers of what changed in AI, and new AI research papers explained in plain English.",
  alternates: { canonical: "/news" },
  openGraph: { title: "AI news and papers", description: "What changed in AI, and new research papers explained in plain English." },
};

const hostOf = (u: string) => {
  try {
    return new URL(u).host.replace(/^www\./, "");
  } catch {
    return u;
  }
};

/** The day's approved write-ups: AI news, or AI papers explained (public.site_feed). */
async function WriteUps({ kind }: { kind: "news" | "paper" }) {
  await connection();
  const items = await getSiteFeed(kind);
  if (items.length === 0) {
    return <p className="text-muted-foreground">{kind === "paper" ? "No papers yet. New ones appear here every day." : "No news yet. New stories appear here every day."}</p>;
  }
  return (
    <ol className="flex flex-col gap-6">
      {items.map((n) => (
        <li key={n.id} id={n.id} className="rounded-lg border p-5">
          <article className="flex flex-col gap-3">
            <header className="flex flex-col gap-1">
              <h3 className="text-lg font-semibold tracking-tight">{n.headline}</h3>
              <p className="text-xs text-muted-foreground">
                <time dateTime={n.published_at}>{formatDateTime(n.published_at)}</time>
              </p>
            </header>
            <p className="leading-relaxed">{n.summary}</p>
            {n.source_urls.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                {n.source_urls.map((u) => (
                  <a key={u} href={u} target="_blank" rel="noopener noreferrer nofollow" className="text-muted-foreground underline underline-offset-2">
                    {kind === "paper" && hostOf(u) === "arxiv.org" ? "Read the paper on arXiv" : hostOf(u)}
                  </a>
                ))}
              </div>
            )}
          </article>
        </li>
      ))}
    </ol>
  );
}

async function Feed() {
  await connection();
  const items = await getNewsFeed();
  if (items.length === 0) return null;
  return (
    <ol className="flex flex-col gap-6">
      {items.map((n) => {
        const yt = youtubeShortUrl(n.youtube_id);
        return (
          <li key={n.id} id={n.id} className="rounded-lg border p-5">
            <article className="flex flex-col gap-3">
              <header className="flex flex-col gap-1">
                <h3 className="text-lg font-semibold tracking-tight">{n.headline}</h3>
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
        <h1 className="text-3xl font-semibold tracking-tight">AI news and papers</h1>
        <p className="text-muted-foreground">
          What changed in AI, explained in a minute, with the sources. Want to build with it?
        </p>
        <div>
          <Link href={COURSES_FROM_NEWS} className={buttonVariants({ size: "sm" })}>Browse the courses</Link>
        </div>
      </div>
      <nav className="mb-8 flex gap-4 text-sm">
        <a href="#news" className="underline underline-offset-2">AI news</a>
        <a href="#papers" className="underline underline-offset-2">AI papers explained</a>
      </nav>
      <section id="news" className="mb-12 flex flex-col gap-6" aria-labelledby="news-heading">
        <h2 id="news-heading" className="text-2xl font-semibold tracking-tight">AI news</h2>
        <Suspense fallback={<div className="grid gap-6"><Skeleton className="h-40" /><Skeleton className="h-40" /></div>}>
          <Feed />
          <WriteUps kind="news" />
        </Suspense>
      </section>
      <section id="papers" className="flex flex-col gap-6" aria-labelledby="papers-heading">
        <h2 id="papers-heading" className="text-2xl font-semibold tracking-tight">AI papers explained</h2>
        <p className="text-muted-foreground">New AI research, in plain English, with a link to each paper.</p>
        <Suspense fallback={<Skeleton className="h-40" />}>
          <WriteUps kind="paper" />
        </Suspense>
      </section>
    </div>
  );
}
