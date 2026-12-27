"use client";
import { useEffect, useState } from "react";

const SEEN = "aa:campaign:seen:v1:";

/** Tells the server, once per browser tab and campaign, that the offer was seen. Nothing about the person is sent. */
function countView(id: string) {
  try {
    if (window.sessionStorage.getItem(SEEN + id)) return;
    window.sessionStorage.setItem(SEEN + id, "1");
  } catch {
    // Storage is blocked (private mode, an embedded view): don't count, rather than count every page.
    return;
  }
  const body = JSON.stringify({ id });
  try {
    if (typeof navigator.sendBeacon === "function" && navigator.sendBeacon("/api/campaign/view", new Blob([body], { type: "application/json" }))) return;
    void fetch("/api/campaign/view", { method: "POST", body, keepalive: true, headers: { "content-type": "application/json" } }).catch(() => {});
  } catch {
    // ignore
  }
}

/**
 * The shell of the site-wide offer strip (components/campaign-banner.tsx writes the text on the server). It counts
 * the view, and hides the strip once the campaign's last day is over, because a page can be served from the cache for
 * a few minutes after that.
 */
export function CampaignStrip({ id, endsAt, children }: { id: string; endsAt: string; children: React.ReactNode }) {
  const [over, setOver] = useState(false);
  useEffect(() => {
    const ends = Date.parse(endsAt);
    if (Number.isFinite(ends) && Date.now() >= ends) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the browser's clock is only known after hydration
      setOver(true);
      return;
    }
    countView(id);
  }, [id, endsAt]);
  if (over) return null;
  return (
    <aside aria-label="Current offer" className="bg-primary text-primary-foreground print:hidden">
      {children}
    </aside>
  );
}
