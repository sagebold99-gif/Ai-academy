// The visitor's answer to the cookie notice, as the page sees it. One small store shared by the notice, the
// "Cookie choices" button and the tag loader. The answer lives in the aia_consent cookie (lib/consent.ts).
import { useSyncExternalStore } from "react";
import { consentCookie, consentState, type ConsentChoice, type ConsentState } from "@/lib/consent";
import { trackingIds } from "@/lib/tracking-ids";
import { stopTags } from "./ad-tags";

const listeners = new Set<() => void>();
/** The answer given on this page, in case the browser refuses to keep the cookie. */
let given: ConsentChoice | null = null;
let choicesOpen = false;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
const notify = () => listeners.forEach((l) => l());

function read(): ConsentState {
  try {
    const gpc = (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true;
    const state = consentState(document.cookie, gpc);
    return state === "unset" && given ? given : state;
  } catch {
    return "none";
  }
}

/** "unknown" on the server and while the page is still starting up, so nothing depends on a guess. */
export function useConsent(): ConsentState | "unknown" {
  return useSyncExternalStore(subscribe, read, () => "unknown" as const);
}

/** True while "Cookie choices" has the notice open again. */
export function useChoicesOpen(): boolean {
  return useSyncExternalStore(subscribe, () => choicesOpen, () => false);
}

export function openChoices(): void {
  choicesOpen = true;
  notify();
}

export function closeChoices(): void {
  choicesOpen = false;
  notify();
}

/** Stores the answer for 180 days. "No thanks" also stops the tags at once and deletes their cookies. */
export function choose(choice: ConsentChoice): void {
  given = choice;
  try {
    document.cookie = consentCookie(choice, window.location.protocol === "https:");
  } catch {
    /* cookies are blocked: the answer holds for this page */
  }
  if (choice === "none") {
    const { googleTagId, metaPixelId } = trackingIds();
    stopTags({ googleTagId, metaPixelId });
  }
  choicesOpen = false;
  notify();
}
