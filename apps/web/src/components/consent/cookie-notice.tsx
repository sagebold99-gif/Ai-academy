"use client";
import Link from "next/link";
import { useEffect, useId, useRef } from "react";
import { usePathname } from "next/navigation";
import { raisedOn } from "@/components/ada/ada-launcher";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { noticeShowsOn } from "@/lib/tracking";
import { hasAdIds, trackingIds } from "@/lib/tracking-ids";
import { choose, closeChoices, openChoices, useChoicesOpen, useConsent } from "./consent-store";

// The cookie notice for advertising cookies (docs/marketing-tracking.md). It is only rendered when a Google or
// Meta id is set. It never blocks the page: it is a small card above the "Ask Ada" button, both answers look the
// same, and nothing loads from Google or Meta until "Allow" is pressed.

function names(google: boolean, meta: boolean): string {
  return google && meta ? "Google and Meta" : google ? "Google" : "Meta";
}

/**
 * Shows by itself on public pages while there is no answer yet. A browser that sends Global Privacy Control counts
 * as "No thanks" and never sees it. "Cookie choices" opens it again anywhere, to change the answer.
 */
export function CookieNotice({ google, meta }: { google: boolean; meta: boolean }) {
  const consent = useConsent();
  const reopened = useChoicesOpen();
  const pathname = usePathname() ?? "/";
  const titleId = useId();
  const cardRef = useRef<HTMLElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);

  // Opened from "Cookie choices": move focus into the card, and give it back when the card closes.
  useEffect(() => {
    if (!reopened) return;
    returnTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    cardRef.current?.focus();
    return () => {
      const back = returnTo.current;
      if (back?.isConnected) back.focus();
    };
  }, [reopened]);

  if (consent === "unknown") return null;
  if (!reopened && !(consent === "unset" && noticeShowsOn(pathname))) return null;

  const who = names(google, meta);
  return (
    <section ref={cardRef} aria-labelledby={titleId} tabIndex={-1} data-cookie-notice
      onKeyDown={(e) => { if (reopened && e.key === "Escape") { e.preventDefault(); closeChoices(); } }}
      // Sits above the "Ask Ada" button (bottom right), which is higher up on lesson pages.
      className={cn(raisedOn(pathname) ? "bottom-44" : "bottom-20", "fixed inset-x-3 z-40 rounded-xl border border-border bg-background p-4 text-sm text-foreground shadow-lg outline-none focus-visible:ring-2 focus-visible:ring-ring sm:inset-x-auto sm:right-5 sm:w-96 print:hidden")}>
      <h2 id={titleId} className="font-semibold">Cookies for our ads</h2>
      {consent === "gpc" ? (
        <>
          <p className="mt-1 text-muted-foreground">
            Your browser sends a Global Privacy Control signal, so advertising cookies stay off here. To change that, turn the signal off in your browser. <Link href="/privacy" className="underline">Privacy policy</Link>
          </p>
          <div className="mt-3 flex gap-2">
            <Button type="button" variant="outline" size="sm" onClick={closeChoices}>Close</Button>
          </div>
        </>
      ) : (
        <>
          <p className="mt-1 text-muted-foreground">
            May we use cookies from {who} to measure visits and show our ads to people who have been here? The site works the same either way. <Link href="/privacy" className="underline">Privacy policy</Link>
          </p>
          {reopened && consent !== "unset" && (
            <p className="mt-2 text-muted-foreground">Your answer so far: {consent === "ads" ? "Allow" : "No thanks"}.</p>
          )}
          <div className="mt-3 grid grid-cols-2 gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => choose("ads")}>Allow</Button>
            <Button type="button" variant="outline" size="sm" onClick={() => choose("none")}>No thanks</Button>
          </div>
        </>
      )}
    </section>
  );
}

/**
 * A text-style button for the footer that opens the notice again, so an answer can be changed at any time.
 * Renders nothing when no Google or Meta id is set.
 */
export function CookieChoicesButton({ className }: { className?: string }) {
  if (!hasAdIds(trackingIds())) return null;
  return (
    <button type="button" onClick={openChoices} className={cn("cursor-pointer text-left hover:text-foreground focus-visible:outline-none focus-visible:underline", className)}>
      Cookie choices
    </button>
  );
}
