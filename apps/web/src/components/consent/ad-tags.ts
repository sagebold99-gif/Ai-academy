// The only place that talks to Google's tag and the Meta Pixel. Browser-only, called by the tag loader and the
// consent store after the visitor has pressed Allow. What may be said, and when, is decided by lib/tracking.ts;
// this file just does it. Docs: docs/marketing-tracking.md.
import { adCookieNames, cookieDomains, expiredCookie } from "@/lib/consent";
import {
  addPending, canSend, cleanPageLocation, cleanReferrer, googleDest, googleEvent, isPublicTrackPath, metaEvent,
  parsePending, PENDING_KEY, takeSendable,
  type AdDest, type Address, type AdEvent, type Pending,
} from "@/lib/tracking";

export type AdIds = { googleTagId: string | null; metaPixelId: string | null };

type Gtag = (...args: unknown[]) => void;
type Fbq = {
  (...args: unknown[]): void;
  callMethod?: (...args: unknown[]) => void;
  queue: unknown[];
  push: Fbq;
  loaded: boolean;
  version: string;
  disablePushState?: boolean;
};
declare global {
  interface Window { dataLayer?: unknown[]; gtag?: Gtag; fbq?: Fbq; _fbq?: Fbq }
}

export const googleTagSrc = (tagId: string) => `https://www.googletagmanager.com/gtag/js?id=${tagId}`;
export const META_PIXEL_SRC = "https://connect.facebook.net/en_US/fbevents.js";

const consent = (value: "granted" | "denied") => ({
  ad_storage: value, ad_user_data: value, ad_personalization: value, analytics_storage: value,
});

// Per page load: which tags have been set up, and whether they currently hold a yes.
let googleStarted = false;
let googleGranted = false;
let metaStarted = false;
let metaGranted = false;
/** The clean address of the last page view sent to Analytics, used as the next one's referrer. */
let lastLocation: string | null = null;

export function currentAddress(): Address {
  const { origin, pathname, search, hash } = window.location;
  return { origin, pathname, search, hash, referrer: document.referrer };
}

function gtag(): Gtag {
  const layer = (window.dataLayer ??= []);
  // Google's script expects each call as an `arguments` object, not an array, so this can't use rest parameters.
  // eslint-disable-next-line prefer-rest-params
  window.gtag ??= function () { layer.push(arguments); };
  return window.gtag;
}

/**
 * Google's documented switch (window['ga-disable-ID']) that stops its tag sending for an Analytics id. It is off
 * (sending allowed) only while a consenting visitor is on a public page, so anything the script might do by itself
 * on a private page has nothing to send with. The Analytics setting in docs/marketing-tracking.md is still needed.
 */
export function setGoogleSending(tagId: string, on: boolean): void {
  (window as unknown as Record<string, unknown>)[`ga-disable-${tagId}`] = !on;
}

function startGoogle(tagId: string, at: Address): void {
  const g = gtag();
  if (googleStarted) {
    if (!googleGranted) g("consent", "update", consent("granted"));
    googleGranted = true;
    return;
  }
  googleStarted = googleGranted = true;
  // The script only loads after "Allow", so Consent Mode starts as granted. Order matters: consent, then the rest.
  g("consent", "default", consent("granted"));
  const location = cleanPageLocation(at.origin, at.pathname);
  if (location) g("set", { page_location: location, page_referrer: cleanReferrer(at.referrer, at.origin), page_title: at.pathname });
  g("js", new Date());
  // No automatic page view: it would report the full address. Page views are sent by sendPageView below.
  g("config", tagId, { send_page_view: false });
}

function startMeta(pixelId: string): void {
  if (metaStarted) {
    if (!metaGranted) window.fbq?.("consent", "grant");
    metaGranted = true;
    return;
  }
  metaStarted = metaGranted = true;
  if (!window.fbq) {
    // Meta's base code, minus the part that adds the script tag (the loader renders it) and the automatic PageView.
    const fbq = function (...args: unknown[]) {
      if (fbq.callMethod) fbq.callMethod(...args);
      else fbq.queue.push(args);
    } as Fbq;
    fbq.push = fbq;
    fbq.loaded = true;
    fbq.version = "2.0";
    fbq.queue = [];
    window.fbq = fbq;
    window._fbq ??= fbq;
  }
  // Off: the pixel's own PageView on every address change (it would report private pages), and its automatic
  // collection of button text and page metadata.
  window.fbq.disablePushState = true;
  window.fbq("set", "autoConfig", false, pixelId);
  window.fbq("init", pixelId);
}

/** Sets the tags up once per page load. Call only for a visitor who allowed advertising cookies, on a public page. */
export function startTags(ids: AdIds, at: Address): void {
  if (!isPublicTrackPath(at.pathname)) return;
  if (ids.googleTagId) startGoogle(ids.googleTagId, at);
  if (ids.metaPixelId) startMeta(ids.metaPixelId);
}

function destsFor(ids: AdIds): AdDest[] {
  return [...(ids.googleTagId ? [googleDest(ids.googleTagId)] : []), ...(ids.metaPixelId ? (["meta"] as const) : [])];
}

/** One page view per public page, path only. Does nothing on any other page. */
export function sendPageView(ids: AdIds, at: Address): void {
  const location = cleanPageLocation(at.origin, at.pathname);
  if (!location) return;
  startTags(ids, at);
  if (ids.googleTagId) {
    const dest = googleDest(ids.googleTagId);
    if (dest === "ga4") {
      const page = { page_location: location, page_referrer: lastLocation ?? cleanReferrer(at.referrer, at.origin), page_title: at.pathname };
      gtag()("set", page);
      gtag()("event", "page_view", { ...page, send_to: ids.googleTagId });
      lastLocation = location;
    } else if (canSend(dest, at)) {
      gtag()("event", "page_view", { send_to: ids.googleTagId });
    }
  }
  if (ids.metaPixelId && canSend("meta", at)) window.fbq?.("track", "PageView");
}

function sendEvent(ids: AdIds, event: AdEvent, dest: AdDest, at: Address): void {
  if (dest === "meta") {
    const m = metaEvent(event);
    if (ids.metaPixelId) window.fbq?.(m.method, m.name, m.params);
    return;
  }
  if (!ids.googleTagId || googleDest(ids.googleTagId) !== dest) return;
  const g = googleEvent(event);
  const page = dest === "ga4" ? { page_location: cleanPageLocation(at.origin, at.pathname), page_title: at.pathname } : {};
  gtag()("event", g.name, { ...g.params, ...page, send_to: ids.googleTagId });
}

function readPending(ids: AdIds): Pending[] {
  try {
    const wanted = destsFor(ids);
    return parsePending(window.localStorage.getItem(PENDING_KEY), Date.now())
      .map((p) => ({ ...p, d: p.d.filter((dest) => wanted.includes(dest)) }))
      .filter((p) => p.d.length > 0);
  } catch {
    return [];
  }
}

function writePending(list: Pending[]): void {
  try {
    if (list.length) window.localStorage.setItem(PENDING_KEY, JSON.stringify(list));
    else window.localStorage.removeItem(PENDING_KEY);
  } catch {
    /* no storage: the event is simply not kept */
  }
}

/** Keeps an event until it can be sent from a clean public address (see lib/tracking.ts). */
export function queueEvent(ids: AdIds, event: AdEvent): void {
  writePending(addPending(readPending(ids), event, destsFor(ids), Date.now()));
}

/** Sends whatever is waiting and may go out from this address. */
export function flushEvents(ids: AdIds, at: Address): void {
  if (!isPublicTrackPath(at.pathname)) return;
  const { send, keep } = takeSendable(readPending(ids), at);
  if (!send.length) return;
  writePending(keep);
  startTags(ids, at);
  for (const { event, dest } of send) sendEvent(ids, event, dest, at);
}

/**
 * "No thanks" after an earlier "Allow": tell both scripts the answer changed, stop Google's sending, forget
 * waiting events and delete the cookies the tags set. The scripts stay in memory until the next page load and are
 * not called again; later page loads never load them.
 */
export function stopTags(ids: AdIds): void {
  try {
    if (googleStarted && googleGranted) gtag()("consent", "update", consent("denied"));
    googleGranted = false;
    if (ids.googleTagId) setGoogleSending(ids.googleTagId, false);
    if (metaStarted && metaGranted) window.fbq?.("consent", "revoke");
    metaGranted = false;
    lastLocation = null;
    window.localStorage.removeItem(PENDING_KEY);
  } catch {
    /* nothing more to do */
  }
  try {
    for (const name of adCookieNames(document.cookie)) {
      for (const domain of cookieDomains(window.location.hostname)) document.cookie = expiredCookie(name, domain);
    }
  } catch {
    /* cookies are blocked: there is nothing to delete */
  }
}
