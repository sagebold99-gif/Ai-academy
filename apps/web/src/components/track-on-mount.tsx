"use client";
import { useEffect, useRef } from "react";
import { trackEvent, type TrackEvent } from "@/lib/analytics";

/**
 * Fires one product event when a page shows, for example <TrackOnMount event="view_course" course={course.slug} />.
 * The only detail it can carry is a course slug. It fires once for each page it sits on, and sends nothing itself:
 * lib/analytics.ts raises a browser event that the tag loader passes on only for visitors who allowed it.
 */
export function TrackOnMount({ event, course }: { event: TrackEvent; course?: string }) {
  const fired = useRef<string | null>(null);
  useEffect(() => {
    const key = `${event}:${course ?? ""}`;
    if (fired.current === key) return;
    fired.current = key;
    trackEvent(event, course ? { course } : {});
  }, [event, course]);
  return null;
}
