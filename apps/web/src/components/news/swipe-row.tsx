"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { swipePositionText } from "@/lib/news-topic";

type Pos = { first: number; shown: number; total: number; atEnd: boolean };

/**
 * A row of cards to swipe through. The browser does the swiping (scroll snap), so touch and trackpad need no code
 * here; the buttons and the arrow keys move one screen of cards at a time. `children` are the <li> cards.
 */
export function SwipeRow({ heading, label, count, children }: { heading: React.ReactNode; label: string; count: number; children: React.ReactNode }) {
  const track = useRef<HTMLOListElement>(null);
  const [pos, setPos] = useState<Pos>({ first: 0, shown: 1, total: count, atEnd: count <= 1 });

  const cards = () => Array.from(track.current?.children ?? []) as HTMLElement[];

  const measure = useCallback(() => {
    const el = track.current;
    const items = cards();
    if (!el || items.length === 0) return;
    const start = items[0].offsetLeft;
    const step = items.length > 1 ? items[1].offsetLeft - start : el.clientWidth;
    const shown = Math.max(1, Math.min(items.length, Math.round(el.clientWidth / Math.max(step, 1))));
    const atEnd = el.scrollLeft >= el.scrollWidth - el.clientWidth - 2;
    let first = 0;
    let nearest = Infinity;
    items.forEach((item, i) => {
      const gap = Math.abs(item.offsetLeft - start - el.scrollLeft);
      if (gap < nearest) {
        nearest = gap;
        first = i;
      }
    });
    if (atEnd) first = Math.max(first, items.length - shown);
    setPos((p) => (p.first === first && p.shown === shown && p.total === items.length && p.atEnd === atEnd ? p : { first, shown, total: items.length, atEnd }));
  }, []);

  useEffect(() => {
    const el = track.current;
    if (!el) return;
    let frame = 0;
    const later = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    el.addEventListener("scroll", later, { passive: true });
    // Fires once when it starts watching, which takes the first measurement.
    const sizes = new ResizeObserver(later);
    sizes.observe(el);
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener("scroll", later);
      sizes.disconnect();
    };
  }, [measure]);

  const goTo = (index: number) => {
    const el = track.current;
    const items = cards();
    if (!el || items.length === 0) return;
    const target = items[Math.max(0, Math.min(items.length - 1, index))];
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({ left: target.offsetLeft - items[0].offsetLeft, behavior: calm ? "auto" : "smooth" });
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLOListElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const to = { ArrowRight: pos.first + pos.shown, ArrowLeft: pos.first - pos.shown, Home: 0, End: pos.total - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    goTo(to);
  };

  const several = pos.total > pos.shown;
  return (
    <div role="group" aria-roledescription="carousel" aria-label={label} className="flex flex-col gap-4">
      <div className="flex items-end justify-between gap-4">
        {heading}
        {several && (
          <div className="flex shrink-0 items-center gap-2">
            <p className="text-xs tabular-nums text-muted-foreground">{swipePositionText(pos)}</p>
            <Button type="button" variant="outline" size="icon" aria-label="Earlier stories" disabled={pos.first === 0} onClick={() => goTo(pos.first - pos.shown)}>
              <ChevronLeft aria-hidden />
            </Button>
            <Button type="button" variant="outline" size="icon" aria-label="More stories" disabled={pos.atEnd} onClick={() => goTo(pos.first + pos.shown)}>
              <ChevronRight aria-hidden />
            </Button>
          </div>
        )}
      </div>
      <ol
        ref={track}
        tabIndex={0}
        onKeyDown={onKeyDown}
        className="-mx-4 flex snap-x snap-mandatory scroll-px-4 gap-4 overflow-x-auto overscroll-x-contain rounded-xl px-4 pb-2 [scrollbar-width:none] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:mx-0 sm:scroll-px-0 sm:px-0 [&::-webkit-scrollbar]:hidden"
      >
        {children}
      </ol>
      {several && <p className="text-xs text-muted-foreground sm:hidden">Swipe left or right for more.</p>}
    </div>
  );
}
