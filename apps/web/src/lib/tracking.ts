// What may be told to the Google and Meta tags, and when (docs/marketing-tracking.md). Every rule is a small pure
// function with tests (tests/tracking.test.ts); the browser code in components/consent only calls them.
//
// The rules:
//  1. The tags hear about public marketing pages only. Signed-in pages, sign-in, checkout, certificates and every
//     address that can carry a token are never reported.
//  2. Only the path is reported, never the query string or the #fragment.
//  3. Events carry a name and, at most, a course slug. No names, emails, ids, phone numbers or typed text.
// No imports, so nothing here can pull personal data in by accident.

/** Public marketing pages. Anything else is private as far as the ad tags are concerned. */
const PUBLIC_EXACT = new Set(["/", "/courses", "/guides", "/news", "/careers", "/playground"]);
const PUBLIC_UNDER = ["/courses/", "/paths/", "/guides/"];
const SAFE_PATH = /^\/[A-Za-z0-9/_-]*$/;

function trimSlash(pathname: string): string {
  return pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
}

/** True for the pages whose views may be sent to the ad tags. */
export function isPublicTrackPath(pathname: string): boolean {
  if (typeof pathname !== "string" || pathname.length > 200 || !SAFE_PATH.test(pathname) || pathname.includes("//")) return false;
  const path = trimSlash(pathname);
  return PUBLIC_EXACT.has(path) || PUBLIC_UNDER.some((prefix) => path.startsWith(prefix) && path.length > prefix.length);
}

/** The cookie notice shows by itself on the public pages and the policy pages; "Cookie choices" opens it anywhere. */
export function noticeShowsOn(pathname: string): boolean {
  return isPublicTrackPath(pathname) || ["/privacy", "/terms", "/refunds", "/contact"].includes(trimSlash(pathname));
}

/** The address reported for a page view: the site and the path, nothing after it. Null = don't report this page. */
export function cleanPageLocation(origin: string, pathname: string): string | null {
  return isPublicTrackPath(pathname) ? origin + trimSlash(pathname) : null;
}

/**
 * The referrer reported with a page view. Another site: its origin only. Our own site: the path if it is a public
 * page, else nothing. So a private address or a query string never travels as "where the visitor came from".
 */
export function cleanReferrer(referrer: string, origin: string): string {
  if (!referrer) return "";
  try {
    const from = new URL(referrer);
    if (from.origin !== origin) return /^https?:$/.test(from.protocol) ? from.origin + "/" : "";
    return cleanPageLocation(origin, from.pathname) ?? "";
  } catch {
    return "";
  }
}

/** Where an event goes: Analytics 4, Google Ads or the Meta Pixel. */
export type AdDest = "ga4" | "gads" | "meta";

export const googleDest = (tagId: string): "ga4" | "gads" => (tagId.startsWith("AW-") ? "gads" : "ga4");

export type Address = { origin: string; pathname: string; search: string; hash: string; referrer: string };

/**
 * May this tag be called right now?
 *
 * Analytics 4 lets us hand it the address (page_location), so it may be called on any public page and is given
 * the clean one. Google Ads and the Meta Pixel read the browser's address bar and referrer themselves and have
 * no documented way to be handed another one, so they are only called when what they would read is already clean:
 * a public page, no query string, no #fragment, and a referrer that is empty, another site, or a clean public
 * page of ours.
 */
export function canSend(dest: AdDest, at: Address): boolean {
  if (!isPublicTrackPath(at.pathname)) return false;
  if (dest === "ga4") return true;
  if (at.search.replace(/^\?/, "") !== "" || at.hash.replace(/^#/, "") !== "") return false;
  if (!at.referrer) return true;
  try {
    const from = new URL(at.referrer);
    if (from.origin !== at.origin) return true;
    return isPublicTrackPath(from.pathname) && from.search === "" && from.hash === "";
  } catch {
    return false;
  }
}

/** The product events that are passed on. Other "aa:track" events (the tour's, say) stay on the page. */
export const AD_EVENT_NAMES = ["view_course", "begin_checkout", "sign_up", "finish_free_course"] as const;
export type AdEventName = (typeof AD_EVENT_NAMES)[number];
export type AdEvent = { name: AdEventName; course: string | null };

const COURSE_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const isAdEventName = (v: unknown): v is AdEventName => typeof v === "string" && (AD_EVENT_NAMES as readonly string[]).includes(v);
const courseSlug = (v: unknown): string | null => (typeof v === "string" && v.length <= 80 && COURSE_SLUG.test(v) ? v : null);

/**
 * The second guard after lib/analytics.ts: whatever a caller put in the event, only a known name and a course slug
 * get through. Every other property is dropped here, before anything reaches a tag.
 */
export function mapAdEvent(name: unknown, props: unknown): AdEvent | null {
  if (!isAdEventName(name)) return null;
  const course = props && typeof props === "object" ? courseSlug((props as Record<string, unknown>).course) : null;
  return { name, course };
}

/** Google's names: its standard events where one fits, our own name otherwise. */
export function googleEvent(e: AdEvent): { name: string; params: Record<string, unknown> } {
  const items = e.course ? { items: [{ item_id: e.course }] } : {};
  switch (e.name) {
    case "view_course": return { name: "view_item", params: items };
    case "begin_checkout": return { name: "begin_checkout", params: items };
    case "sign_up": return { name: "sign_up", params: {} };
    case "finish_free_course": return { name: "finish_free_course", params: e.course ? { course: e.course } : {} };
  }
}

/** Meta's names: standard events through "track", our own through "trackCustom". */
export function metaEvent(e: AdEvent): { method: "track" | "trackCustom"; name: string; params: Record<string, unknown> } {
  const content = e.course ? { content_ids: [e.course], content_type: "product" } : {};
  switch (e.name) {
    case "view_course": return { method: "track", name: "ViewContent", params: content };
    case "begin_checkout": return { method: "track", name: "InitiateCheckout", params: content };
    case "sign_up": return { method: "track", name: "CompleteRegistration", params: {} };
    case "finish_free_course": return { method: "trackCustom", name: "FinishFreeCourse", params: e.course ? { course: e.course } : {} };
  }
}

// Events that happen on a private page (starting checkout, finishing a free course) can't be sent from there
// without telling the tag which private page the visitor is on. They wait in the browser's own storage and go out
// from the next public page instead. Only the event name, the course slug and a time are kept.

export const PENDING_KEY = "aia_pending_events";
export const PENDING_MAX = 10;
export const PENDING_DAYS = 30;

/** One waiting event: name, course, the tags still to tell, and when it happened (ms). */
export type Pending = { n: AdEventName; c: string | null; d: AdDest[]; t: number };

const isDest = (v: unknown): v is AdDest => v === "ga4" || v === "gads" || v === "meta";

/** Reads the waiting list back from storage, dropping anything malformed, older than 30 days or beyond the cap. */
export function parsePending(raw: string | null | undefined, now: number): Pending[] {
  let list: unknown;
  try {
    list = JSON.parse(raw ?? "[]");
  } catch {
    return [];
  }
  if (!Array.isArray(list)) return [];
  const out: Pending[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const { n, c, d, t } = item as Record<string, unknown>;
    const event = mapAdEvent(n, { course: c });
    if (!event || !Array.isArray(d) || typeof t !== "number" || !Number.isFinite(t)) continue;
    const dests = [...new Set(d.filter(isDest))];
    if (!dests.length || t > now || now - t > PENDING_DAYS * 86_400_000) continue;
    out.push({ n: event.name, c: event.course, d: dests, t });
  }
  return out.slice(-PENDING_MAX);
}

/** Adds an event for the given tags. The same event for the same course is kept once. */
export function addPending(list: Pending[], event: AdEvent, dests: AdDest[], now: number): Pending[] {
  if (!dests.length) return list;
  const rest = list.filter((p) => !(p.n === event.name && p.c === event.course));
  return [...rest, { n: event.name, c: event.course, d: [...new Set(dests)], t: now }].slice(-PENDING_MAX);
}

/** Splits the list into what can go out from this address now and what keeps waiting. */
export function takeSendable(list: Pending[], at: Address): { send: { event: AdEvent; dest: AdDest }[]; keep: Pending[] } {
  const send: { event: AdEvent; dest: AdDest }[] = [];
  const keep: Pending[] = [];
  for (const p of list) {
    const waiting = p.d.filter((dest) => {
      if (!canSend(dest, at)) return true;
      send.push({ event: { name: p.n, course: p.c }, dest });
      return false;
    });
    if (waiting.length) keep.push({ ...p, d: waiting });
  }
  return { send, keep };
}
