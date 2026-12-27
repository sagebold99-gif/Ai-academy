"use client";
import { useEffect } from "react";
import { trackEvent, type TrackEvent } from "@/lib/analytics";

const KEY = "aia_seen_events";
const NEW_ACCOUNT_MS = 30 * 60 * 1000;

/** Event keys this browser has already fired, so a milestone is counted once here and not on every visit. */
function seen(): Set<string> {
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) ?? "[]") as unknown;
    return new Set(Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}

/**
 * Fires the two milestone events from the dashboard (docs/marketing-tracking.md): `sign_up` once when the account
 * is under half an hour old, and `finish_free_course` once for each free course the learner has finished. Like
 * every product event, it sends nothing itself: the tag loader passes it on only for visitors who allowed
 * advertising cookies, with the course slug as the only detail. Nothing about the person leaves the page.
 */
export function TrackMilestones({ createdAt, finishedFree }: { createdAt: string | null; finishedFree: string[] }) {
  useEffect(() => {
    const done = seen();
    const fire = (key: string, event: TrackEvent, course?: string) => {
      if (done.has(key)) return;
      done.add(key);
      trackEvent(event, course ? { course } : {});
    };
    const age = createdAt ? Date.now() - Date.parse(createdAt) : Number.NaN;
    if (age >= 0 && age < NEW_ACCOUNT_MS) fire("sign_up", "sign_up");
    for (const slug of finishedFree.slice(0, 20)) fire(`finish_free_course:${slug}`, "finish_free_course", slug);
    try {
      window.localStorage.setItem(KEY, JSON.stringify([...done].slice(-60)));
    } catch {
      /* private mode: the event may fire again on a later visit, which only repeats a count */
    }
  }, [createdAt, finishedFree]);
  return null;
}
