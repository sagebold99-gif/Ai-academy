import { ArrowUpRight, Play } from "lucide-react";
import { NewsCover } from "@/components/news/news-cover";
import { Badge } from "@/components/ui/badge";
import type { NewsScene } from "@/lib/news-scene";
import { NEWS_TOPIC_LABEL, type NewsTopic } from "@/lib/news-topic";
import { formatDate } from "@/lib/utils";

export type NewsCardLink = { href: string; label: string; watch?: boolean; own?: boolean };

export type NewsCardItem = {
  id: string;
  topic: NewsTopic;
  /** Shown in place of the topic's own label, for example "Paper". */
  label?: string;
  headline: string;
  summary: string;
  date: string;
  outlets?: string[];
  links: NewsCardLink[];
};

const linkClass =
  "inline-flex max-w-full items-center gap-1 rounded-full border border-border bg-background px-3 py-1 text-xs font-medium hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/**
 * One story on /news, as a slide of the swipe row: the picture, then a header of its own (topic, date, headline),
 * then the write-up, then the links to watch it or read the source.
 */
export function NewsCard({ item }: { item: NewsCardItem & { scene: NewsScene } }) {
  return (
    <li id={item.id} className="flex min-w-0 shrink-0 basis-[86%] snap-start scroll-mt-24 sm:basis-[calc(50%-0.5rem)] lg:basis-[calc(33.333%-0.667rem)]">
      <article className="flex w-full min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-card text-card-foreground shadow-xs">
        <NewsCover topic={item.topic} scene={item.scene} />
        <header className="flex flex-col gap-2 border-b border-border px-5 py-4">
          <div className="flex items-center justify-between gap-3">
            <Badge>{item.label ?? NEWS_TOPIC_LABEL[item.topic]}</Badge>
            <time dateTime={item.date} className="text-xs text-muted-foreground">{formatDate(item.date)}</time>
          </div>
          <h3 className="break-words text-lg font-semibold leading-snug tracking-tight">{item.headline}</h3>
          {item.outlets && item.outlets.length > 0 && <p className="text-xs text-muted-foreground">From {item.outlets.join(", ")}</p>}
        </header>
        <p className="break-words px-5 py-4 text-sm leading-relaxed">{item.summary}</p>
        {item.links.length > 0 && (
          <footer className="mt-auto flex flex-wrap items-center gap-2 border-t border-border bg-muted/40 px-5 py-3">
            {item.links.map((l) => (
              <a key={l.href} href={l.href} target="_blank" rel={l.own ? "noopener noreferrer" : "noopener noreferrer nofollow"} className={linkClass}>
                {l.watch && <Play className="size-3 shrink-0" aria-hidden />}
                <span className="truncate">{l.label}</span>
                {!l.watch && <ArrowUpRight className="size-3 shrink-0" aria-hidden />}
              </a>
            ))}
          </footer>
        )}
      </article>
    </li>
  );
}
