// Product events, such as the onboarding tour's and "viewed a course". This file sends nothing over the network and
// logs nothing: it fires a browser event ("aa:track") and keeps the last few events in memory for a listener that
// starts late. The only listener is the tag loader (components/consent/tag-loader.tsx), which passes a short list
// of events to Google and Meta after the visitor has allowed advertising cookies (docs/marketing-tracking.md).
// Event properties must never hold personal data (no names, emails, ids or typed text): names, course slugs and
// small counts only.

export type TrackEvent =
  | "tour_started" | "tour_completed" | "tour_skipped"
  | "view_course" | "begin_checkout" | "sign_up" | "finish_free_course";
export type TrackProps = Record<string, string | number | boolean>;

export const TRACK_EVENT = "aa:track";

/** An event as kept for a late listener: what happened, and on which page. */
export type TrackedEvent = { name: TrackEvent; props: TrackProps; path: string };

const RECENT_MAX = 20;
let recent: TrackedEvent[] = [];

/** Safe to call anywhere: does nothing on the server and never throws. */
export function trackEvent(name: TrackEvent, props: TrackProps = {}): void {
  if (typeof window === "undefined") return;
  try {
    const path = typeof window.location?.pathname === "string" ? window.location.pathname : "";
    recent = [...recent, { name, props, path }].slice(-RECENT_MAX);
    window.dispatchEvent(new CustomEvent(TRACK_EVENT, { detail: { name, props } }));
  } catch {
    /* an old browser without CustomEvent: nothing to do */
  }
}

/**
 * Hands over the events kept since the last call and forgets them. A page's own events fire before the tag loader
 * starts listening (and before a visitor has answered the cookie notice), so the loader asks for them here.
 */
export function takeRecentEvents(): TrackedEvent[] {
  const taken = recent;
  recent = [];
  return taken;
}
