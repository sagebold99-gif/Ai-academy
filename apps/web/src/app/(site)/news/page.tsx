import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { ArrowRight } from "lucide-react";
import { NewsCard, type NewsCardItem, type NewsCardLink } from "@/components/news/news-card";
import { NewsSubscribeForm } from "@/components/news/subscribe-form";
import { SwipeRow } from "@/components/news/swipe-row";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { COURSES_FROM_NEWS, getNewsFeed, getSiteFeed, youtubeShortUrl } from "@/lib/news";
import { withScenes } from "@/lib/news-scene";
import { hostOf, newsTopic } from "@/lib/news-topic";

export const metadata: Metadata = {
  title: "AI news and papers",
  description: "Short, sourced explainers of what changed in AI, and new AI research papers explained in plain English.",
  alternates: { canonical: "/news" },
  openGraph: { title: "AI news and papers", description: "What changed in AI, and new research papers explained in plain English." },
};

const sourceLinks = (urls: string[], paper = false): NewsCardLink[] =>
  urls.map((href) => ({ href, label: paper && hostOf(href) === "arxiv.org" ? "Read the paper on arXiv" : hostOf(href) }));

/** AI news: stories whose video went out (public.news_feed) and the day's approved write-ups (public.site_feed), newest first. */
async function newsItems(): Promise<NewsCardItem[]> {
  const [videos, writeUps] = await Promise.all([getNewsFeed(), getSiteFeed("news")]);
  const fromVideos = videos.map((n): NewsCardItem => {
    const yt = youtubeShortUrl(n.youtube_id);
    return {
      id: n.id,
      topic: newsTopic(n.headline, n.summary),
      headline: n.headline,
      summary: n.summary,
      date: n.posted_at,
      outlets: n.outlets,
      links: [
        ...(yt ? [{ href: yt, label: "Watch on YouTube", watch: true, own: true }] : []),
        ...(n.instagram_url ? [{ href: n.instagram_url, label: "Watch on Instagram", watch: true, own: true }] : []),
        ...sourceLinks(n.source_urls),
      ],
    };
  });
  const fromWriteUps = writeUps.map((n): NewsCardItem => ({
    id: n.id,
    topic: newsTopic(n.headline, n.summary),
    headline: n.headline,
    summary: n.summary,
    date: n.published_at,
    links: sourceLinks(n.source_urls),
  }));
  // Sorting is stable, so stories of the same moment keep the order the database gave them.
  return [...fromVideos, ...fromWriteUps].sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
}

async function paperItems(): Promise<NewsCardItem[]> {
  const papers = await getSiteFeed("paper");
  return papers.map((n) => ({
    id: n.id,
    topic: "research",
    label: "Paper",
    headline: n.headline,
    summary: n.summary,
    date: n.published_at,
    links: sourceLinks(n.source_urls, true),
  }));
}

const HEADINGS = {
  news: { id: "news-heading", title: "AI news", empty: "No news yet. New stories appear here every day." },
  paper: { id: "papers-heading", title: "AI papers explained", empty: "No papers yet. New ones appear here every day." },
} as const;
type Kind = keyof typeof HEADINGS;

function Heading({ kind }: { kind: Kind }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <h2 id={HEADINGS[kind].id} className="text-2xl font-semibold tracking-tight">{HEADINGS[kind].title}</h2>
      {kind === "paper" && <p className="text-sm text-muted-foreground">New AI research, in plain English, with a link to each paper.</p>}
    </div>
  );
}

async function Row({ kind }: { kind: Kind }) {
  await connection();
  const items = await (kind === "news" ? newsItems() : paperItems());
  if (items.length === 0) {
    return (
      <div className="flex flex-col gap-4">
        <Heading kind={kind} />
        <p className="text-muted-foreground">{HEADINGS[kind].empty}</p>
      </div>
    );
  }
  return (
    <SwipeRow heading={<Heading kind={kind} />} label={HEADINGS[kind].title} count={items.length}>
      {withScenes(items).map((item) => <NewsCard key={item.id} item={item} />)}
    </SwipeRow>
  );
}

function RowLoading({ kind }: { kind: Kind }) {
  return (
    <div className="flex flex-col gap-4">
      <Heading kind={kind} />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Skeleton className="h-96" />
        <Skeleton className="hidden h-96 sm:block" />
        <Skeleton className="hidden h-96 lg:block" />
      </div>
    </div>
  );
}

export default function NewsPage() {
  return (
    <>
      {/* The top section: what the page is, and the newsletter sign-up. The sign-up appears only here. */}
      <section className="relative isolate overflow-hidden border-b border-border" aria-labelledby="page-heading">
        <div className="bg-grid absolute inset-0 -z-10" aria-hidden />
        <div className="mx-auto grid w-full max-w-6xl gap-6 px-4 py-8 sm:px-6 sm:py-12 lg:grid-cols-[1fr_26rem] lg:items-center lg:gap-10">
          <div className="flex flex-col gap-2 sm:gap-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-primary">New every day</p>
            <h1 id="page-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">AI news and papers</h1>
            <p className="max-w-xl text-muted-foreground">What changed in AI, explained in a minute, with the sources.</p>
          </div>
          <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 shadow-xs sm:p-5">
            <div className="flex flex-col gap-1">
              <h2 className="text-base font-semibold tracking-tight">Get the week&apos;s AI news by email</h2>
              <p className="text-sm text-muted-foreground">One short email on Fridays, in plain words.</p>
            </div>
            <NewsSubscribeForm />
            <p className="text-xs text-muted-foreground">
              We send a link to confirm your address first. Every email has a link to unsubscribe, and we never share your address.
            </p>
          </div>
        </div>
      </section>

      <div className="mx-auto flex w-full max-w-6xl flex-col gap-12 px-4 py-10 sm:px-6">
        <nav className="flex gap-2 text-sm" aria-label="On this page">
          <a href="#news" className="rounded-full border border-border px-3 py-1 hover:bg-accent hover:text-accent-foreground">AI news</a>
          <a href="#papers" className="rounded-full border border-border px-3 py-1 hover:bg-accent hover:text-accent-foreground">AI papers explained</a>
        </nav>
        <section id="news" className="scroll-mt-24" aria-labelledby="news-heading">
          <Suspense fallback={<RowLoading kind="news" />}>
            <Row kind="news" />
          </Suspense>
        </section>
        <section id="papers" className="scroll-mt-24" aria-labelledby="papers-heading">
          <Suspense fallback={<RowLoading kind="paper" />}>
            <Row kind="paper" />
          </Suspense>
        </section>
        <section className="flex flex-col items-start gap-3 rounded-xl border border-border bg-muted/40 p-5 sm:flex-row sm:items-center sm:justify-between" aria-label="Courses">
          <p className="font-medium">Want to build with what you just read?</p>
          <Link href={COURSES_FROM_NEWS} className={buttonVariants({ size: "sm" })}>
            Browse the courses <ArrowRight aria-hidden />
          </Link>
        </section>
      </div>
    </>
  );
}
