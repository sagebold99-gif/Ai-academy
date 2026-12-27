// Product events, such as the onboarding tour's. The app has no analytics service yet, so this sends nothing over the
// network and logs nothing: it only fires a browser event ("aa:track") that a future analytics hook can listen to.
// Event properties must never hold personal data (no names, emails, ids or typed text): names and small counts only.

export type TrackEvent = "tour_started" | "tour_completed" | "tour_skipped";
export type TrackProps = Record<string, string | number | boolean>;

export const TRACK_EVENT = "aa:track";

/** Safe to call anywhere: does nothing on the server and never throws. */
export function trackEvent(name: TrackEvent, props: TrackProps = {}): void {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new CustomEvent(TRACK_EVENT, { detail: { name, props } }));
  } catch {
    /* an old browser without CustomEvent: nothing to do */
  }
}
