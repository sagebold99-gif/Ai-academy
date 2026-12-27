import { afterEach, describe, expect, it, vi } from "vitest";
import { takeRecentEvents, trackEvent } from "@/lib/analytics";
import { adCookieNames, consentCookie, consentState, cookieDomains, expiredCookie, parseConsent } from "@/lib/consent";
import {
  addPending, canSend, cleanPageLocation, cleanReferrer, googleDest, googleEvent, isPublicTrackPath, mapAdEvent,
  metaEvent, noticeShowsOn, parsePending, takeSendable, type Address, type Pending,
} from "@/lib/tracking";
import { hasAdIds, readTrackingIds } from "@/lib/tracking-ids";

const ORIGIN = "https://shipaiacademy.com";
const at = (pathname: string, more: Partial<Address> = {}): Address => ({ origin: ORIGIN, pathname, search: "", hash: "", referrer: "", ...more });

describe("tracking ids from env", () => {
  const good = {
    NEXT_PUBLIC_CF_ANALYTICS_TOKEN: "0123456789abcdef0123456789abcdef",
    NEXT_PUBLIC_GOOGLE_TAG_ID: "G-TEST12345",
    NEXT_PUBLIC_META_PIXEL_ID: "1234567890",
  };
  it("is all off when nothing is set", () => {
    const ids = readTrackingIds({});
    expect(ids).toEqual({ cfToken: null, googleTagId: null, metaPixelId: null });
    expect(hasAdIds(ids)).toBe(false);
    expect(readTrackingIds({ NEXT_PUBLIC_CF_ANALYTICS_TOKEN: "", NEXT_PUBLIC_GOOGLE_TAG_ID: " ", NEXT_PUBLIC_META_PIXEL_ID: "" })).toEqual(ids);
  });
  it("takes well-shaped ids, trimmed", () => {
    expect(readTrackingIds({ ...good, NEXT_PUBLIC_GOOGLE_TAG_ID: " G-TEST12345 " })).toEqual({
      cfToken: good.NEXT_PUBLIC_CF_ANALYTICS_TOKEN, googleTagId: "G-TEST12345", metaPixelId: "1234567890",
    });
    expect(readTrackingIds({ NEXT_PUBLIC_GOOGLE_TAG_ID: "AW-123456789" }).googleTagId).toBe("AW-123456789");
    expect(hasAdIds(readTrackingIds({ NEXT_PUBLIC_META_PIXEL_ID: "1234567890" }))).toBe(true);
    expect(hasAdIds(readTrackingIds({ NEXT_PUBLIC_CF_ANALYTICS_TOKEN: good.NEXT_PUBLIC_CF_ANALYTICS_TOKEN }))).toBe(false);
  });
  it("drops anything that could carry markup or script", () => {
    const bad = [
      "G-TEST12345\"><script>alert(1)</script>", "G-TEST12345&l=x", "g-test12345", "UA-12345-1", "GTM-ABC123", "AW-12AB34",
      "G-", "javascript:alert(1)", "G-TEST12345 G-OTHER1234",
    ];
    for (const v of bad) expect(readTrackingIds({ NEXT_PUBLIC_GOOGLE_TAG_ID: v }).googleTagId, v).toBeNull();
    for (const v of ["12345", "1234567890'", "12345 67890", "abc1234567", "1234567890;", "-1234567890"]) {
      expect(readTrackingIds({ NEXT_PUBLIC_META_PIXEL_ID: v }).metaPixelId, v).toBeNull();
    }
    for (const v of ["0123456789abcdef", "0123456789ABCDEF0123456789ABCDEF", "0123456789abcdef0123456789abcdeg", "0123456789abcdef0123456789abcdef\"}"]) {
      expect(readTrackingIds({ NEXT_PUBLIC_CF_ANALYTICS_TOKEN: v }).cfToken, v).toBeNull();
    }
  });
});

describe("publicEnv", () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });
  const load = async (extra: Record<string, string>) => {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_ci_placeholder_key");
    for (const [k, v] of Object.entries(extra)) vi.stubEnv(k, v);
    return (await import("@/lib/env")).publicEnv;
  };
  it("leaves the optional ids out when unset, without failing", async () => {
    const env = await load({});
    expect(env.NEXT_PUBLIC_CF_ANALYTICS_TOKEN).toBeUndefined();
    expect(env.NEXT_PUBLIC_GOOGLE_TAG_ID).toBeUndefined();
    expect(env.NEXT_PUBLIC_META_PIXEL_ID).toBeUndefined();
  });
  it("treats a badly shaped id as unset instead of failing the build", async () => {
    const env = await load({ NEXT_PUBLIC_GOOGLE_TAG_ID: "<script>", NEXT_PUBLIC_META_PIXEL_ID: "", NEXT_PUBLIC_CF_ANALYTICS_TOKEN: "nope" });
    expect([env.NEXT_PUBLIC_GOOGLE_TAG_ID, env.NEXT_PUBLIC_META_PIXEL_ID, env.NEXT_PUBLIC_CF_ANALYTICS_TOKEN]).toEqual([undefined, undefined, undefined]);
  });
  it("takes good ids", async () => {
    const env = await load({ NEXT_PUBLIC_GOOGLE_TAG_ID: "G-TEST12345", NEXT_PUBLIC_META_PIXEL_ID: "1234567890", NEXT_PUBLIC_CF_ANALYTICS_TOKEN: "0123456789abcdef0123456789abcdef" });
    expect(env.NEXT_PUBLIC_GOOGLE_TAG_ID).toBe("G-TEST12345");
    expect(env.NEXT_PUBLIC_META_PIXEL_ID).toBe("1234567890");
    expect(env.NEXT_PUBLIC_CF_ANALYTICS_TOKEN).toBe("0123456789abcdef0123456789abcdef");
  });
});

describe("consent cookie", () => {
  it("reads the two answers and nothing else", () => {
    expect(parseConsent("aia_consent=ads")).toBe("ads");
    expect(parseConsent("theme=dark; aia_consent=none; x=1")).toBe("none");
    expect(parseConsent("")).toBeNull();
    expect(parseConsent(null)).toBeNull();
    expect(parseConsent("aia_consent=yes")).toBeNull();
    expect(parseConsent("aia_consent=ADS")).toBeNull();
    expect(parseConsent("xaia_consent=ads; aia_consent_old=ads")).toBeNull();
  });
  it("lets no win when the cookie is there twice", () => {
    expect(parseConsent("aia_consent=ads; aia_consent=none")).toBe("none");
    expect(parseConsent("aia_consent=none; aia_consent=ads")).toBe("none");
  });
  it("writes 180 days, whole site, SameSite=Lax, Secure on https, readable by the page", () => {
    expect(consentCookie("ads", true)).toBe("aia_consent=ads; Max-Age=15552000; Path=/; SameSite=Lax; Secure");
    expect(consentCookie("none", false)).toBe("aia_consent=none; Max-Age=15552000; Path=/; SameSite=Lax");
    expect(consentCookie("ads", true)).not.toMatch(/httponly/i);
    expect(parseConsent(consentCookie("none", true).split(";")[0])).toBe("none");
  });
  it("treats Global Privacy Control as no, whatever is stored", () => {
    expect(consentState("", true)).toBe("gpc");
    expect(consentState("aia_consent=ads", true)).toBe("gpc");
    expect(consentState("aia_consent=ads", false)).toBe("ads");
    expect(consentState("aia_consent=none", false)).toBe("none");
    expect(consentState("other=1", false)).toBe("unset");
  });
  it("finds the Google and Meta cookies to delete, and only those", () => {
    const jar = "sb-abc-auth-token=x; _ga=GA1.1.1; _ga_ABC123=GS1; _gcl_au=1.1; _gcl_aw=x; _fbp=fb.1; _fbc=fb.1; _gid=1; aia_consent=none; aia_ref=ABCD2345; _gatsby=1; my_ga=1";
    expect(adCookieNames(jar).sort()).toEqual(["_fbc", "_fbp", "_ga", "_ga_ABC123", "_gcl_au", "_gcl_aw", "_gid"]);
    expect(adCookieNames("")).toEqual([]);
  });
  it("covers the host and its parent domains when deleting", () => {
    expect(cookieDomains("shipaiacademy.com")).toEqual([null, ".shipaiacademy.com"]);
    expect(cookieDomains("www.shipaiacademy.com")).toEqual([null, ".www.shipaiacademy.com", ".shipaiacademy.com"]);
    expect(cookieDomains("localhost")).toEqual([null]);
    expect(cookieDomains("127.0.0.1")).toEqual([null]);
    expect(expiredCookie("_ga", ".shipaiacademy.com")).toBe("_ga=; Max-Age=0; Path=/; Domain=.shipaiacademy.com");
    expect(expiredCookie("_fbp", null)).toBe("_fbp=; Max-Age=0; Path=/");
  });
});

describe("which pages the ad tags hear about", () => {
  it("allows the public marketing pages", () => {
    for (const p of ["/", "/courses", "/courses/", "/courses/shipping-rag-to-production", "/courses/data-science/syllabus", "/paths/ml-engineer", "/guides", "/guides/rag_basics", "/news", "/careers", "/playground"]) {
      expect(isPublicTrackPath(p), p).toBe(true);
    }
  });
  it("refuses private pages and anything that can carry a token", () => {
    const no = [
      "/auth/callback", "/auth/confirm", "/login", "/email/unsubscribe", "/newsletter/confirm", "/share/abc", "/certificates",
      "/certificates/ABCD-1234", "/checkout", "/checkout/shipping-rag-to-production", "/dashboard", "/dashboard/courses/x",
      "/learn/x/y", "/admin", "/admin/users", "/profile", "/instructor", "/affiliate", "/forbidden", "/suspended",
      "/api/me", "/news/some-story", "/paths", "/paths/", "/privacy", "/terms", "/coursesx", "/courses-old/x",
      "", "courses", "//evil.example/courses", "/courses//x", "/courses/a b", "/courses/a?b=1", "/courses/%2e%2e/admin", "/" + "a".repeat(250),
    ];
    for (const p of no) expect(isPublicTrackPath(p), p).toBe(false);
  });
  it("shows the notice by itself on public and policy pages only", () => {
    for (const p of ["/", "/courses/x", "/privacy", "/terms", "/refunds", "/contact"]) expect(noticeShowsOn(p), p).toBe(true);
    for (const p of ["/login", "/dashboard", "/learn/x/y", "/checkout", "/dashboard/exams/1", "/auth/callback"]) expect(noticeShowsOn(p), p).toBe(false);
  });
  it("reports the site and the path, never the query string", () => {
    expect(cleanPageLocation(ORIGIN, "/courses/data-science")).toBe("https://shipaiacademy.com/courses/data-science");
    expect(cleanPageLocation(ORIGIN, "/")).toBe("https://shipaiacademy.com/");
    expect(cleanPageLocation(ORIGIN, "/courses/")).toBe("https://shipaiacademy.com/courses");
    expect(cleanPageLocation(ORIGIN, "/checkout")).toBeNull();
    expect(cleanPageLocation(ORIGIN, "/auth/callback")).toBeNull();
    expect(cleanPageLocation(ORIGIN, "/courses/x")).not.toMatch(/[?#]/);
  });
  it("cleans the referrer", () => {
    expect(cleanReferrer("", ORIGIN)).toBe("");
    expect(cleanReferrer("https://www.google.com/search?q=private+words", ORIGIN)).toBe("https://www.google.com/");
    expect(cleanReferrer(`${ORIGIN}/courses/x?ref=ABCD2345#top`, ORIGIN)).toBe(`${ORIGIN}/courses/x`);
    expect(cleanReferrer(`${ORIGIN}/auth/callback?code=secret`, ORIGIN)).toBe("");
    expect(cleanReferrer(`${ORIGIN}/dashboard`, ORIGIN)).toBe("");
    expect(cleanReferrer("android-app://com.example/", ORIGIN)).toBe("");
    expect(cleanReferrer("not a url", ORIGIN)).toBe("");
  });
  it("knows an Ads id from an Analytics id", () => {
    expect(googleDest("G-TEST12345")).toBe("ga4");
    expect(googleDest("AW-123456789")).toBe("gads");
  });
  it("never calls any tag on a private page", () => {
    for (const dest of ["ga4", "gads", "meta"] as const) {
      for (const p of ["/dashboard", "/checkout", "/auth/callback", "/learn/x/y", "/login", "/certificates/ABCD"]) expect(canSend(dest, at(p)), `${dest} ${p}`).toBe(false);
    }
  });
  it("calls Analytics on any public page, because it is handed the clean address", () => {
    expect(canSend("ga4", at("/courses/x", { search: "?utm_source=mail&q=typed+words", hash: "#x", referrer: `${ORIGIN}/login?next=/checkout` }))).toBe(true);
  });
  it("calls the tags that read the address bar only when it is already clean", () => {
    for (const dest of ["gads", "meta"] as const) {
      expect(canSend(dest, at("/courses/x"))).toBe(true);
      expect(canSend(dest, at("/courses/x", { search: "?" }))).toBe(true);
      expect(canSend(dest, at("/courses/x", { search: "?ref=ABCD2345" }))).toBe(false);
      expect(canSend(dest, at("/", { search: "?utm_source=mail" }))).toBe(false);
      expect(canSend(dest, at("/", { hash: "#access_token=secret" }))).toBe(false);
      expect(canSend(dest, at("/", { referrer: "https://www.google.com/" }))).toBe(true);
      expect(canSend(dest, at("/", { referrer: `${ORIGIN}/courses` }))).toBe(true);
      expect(canSend(dest, at("/", { referrer: `${ORIGIN}/courses?q=typed` }))).toBe(false);
      expect(canSend(dest, at("/", { referrer: `${ORIGIN}/dashboard/orders` }))).toBe(false);
      expect(canSend(dest, at("/", { referrer: "::::" }))).toBe(false);
    }
  });
});

describe("product events passed to the ad tags", () => {
  it("passes the four events and nothing else", () => {
    expect(mapAdEvent("view_course", { course: "data-science" })).toEqual({ name: "view_course", course: "data-science" });
    expect(mapAdEvent("sign_up", {})).toEqual({ name: "sign_up", course: null });
    expect(mapAdEvent("begin_checkout", undefined)).toEqual({ name: "begin_checkout", course: null });
    for (const n of ["tour_started", "tour_completed", "purchase", "", null, 7, {}]) expect(mapAdEvent(n, { course: "x" })).toBeNull();
  });
  it("drops every property except a course slug", () => {
    const e = mapAdEvent("view_course", { course: "data-science", email: "asha@example.com", name: "Asha", user_id: "u1", phone: "+919876543210", q: "typed text", value: 34999 });
    expect(e).toEqual({ name: "view_course", course: "data-science" });
    expect(JSON.stringify([googleEvent(e!), metaEvent(e!)])).not.toMatch(/asha|u1|9876|typed|34999/i);
  });
  it("drops a course value that is not a slug", () => {
    for (const c of ["asha@example.com", "Data Science", "x".repeat(81), "11111111-1111-4111-8111-11111111111G", "a/b", "<b>", 42, null, { a: 1 }]) {
      expect(mapAdEvent("view_course", { course: c })).toEqual({ name: "view_course", course: null });
    }
  });
  it("uses Google's and Meta's own event names where they have one", () => {
    const course = "machine-learning";
    expect(googleEvent({ name: "view_course", course })).toEqual({ name: "view_item", params: { items: [{ item_id: course }] } });
    expect(googleEvent({ name: "begin_checkout", course })).toEqual({ name: "begin_checkout", params: { items: [{ item_id: course }] } });
    expect(googleEvent({ name: "sign_up", course: null })).toEqual({ name: "sign_up", params: {} });
    expect(googleEvent({ name: "finish_free_course", course })).toEqual({ name: "finish_free_course", params: { course } });
    expect(metaEvent({ name: "view_course", course })).toEqual({ method: "track", name: "ViewContent", params: { content_ids: [course], content_type: "product" } });
    expect(metaEvent({ name: "begin_checkout", course })).toEqual({ method: "track", name: "InitiateCheckout", params: { content_ids: [course], content_type: "product" } });
    expect(metaEvent({ name: "sign_up", course: null })).toEqual({ method: "track", name: "CompleteRegistration", params: {} });
    expect(metaEvent({ name: "finish_free_course", course })).toEqual({ method: "trackCustom", name: "FinishFreeCourse", params: { course } });
    expect(googleEvent({ name: "view_course", course: null }).params).toEqual({});
  });
});

describe("events that wait for a public page", () => {
  const NOW = 1_800_000_000_000;
  const DAY = 86_400_000;
  it("keeps name, course, tags and time, once per event and course", () => {
    let list: Pending[] = [];
    list = addPending(list, { name: "begin_checkout", course: "data-science" }, ["ga4", "meta"], NOW);
    list = addPending(list, { name: "begin_checkout", course: "data-science" }, ["ga4", "meta"], NOW + 5);
    list = addPending(list, { name: "finish_free_course", course: null }, ["meta"], NOW + 9);
    expect(list).toEqual([
      { n: "begin_checkout", c: "data-science", d: ["ga4", "meta"], t: NOW + 5 },
      { n: "finish_free_course", c: null, d: ["meta"], t: NOW + 9 },
    ]);
    expect(addPending(list, { name: "sign_up", course: null }, [], NOW)).toBe(list);
  });
  it("keeps at most ten", () => {
    let list: Pending[] = [];
    for (let i = 0; i < 15; i++) list = addPending(list, { name: "view_course", course: `course-${i}` }, ["meta"], NOW + i);
    expect(list).toHaveLength(10);
    expect(list[0]!.c).toBe("course-5");
  });
  it("reads storage back strictly", () => {
    const stored = JSON.stringify([
      { n: "begin_checkout", c: "data-science", d: ["meta", "meta", "x"], t: NOW - DAY },
      { n: "begin_checkout", c: "asha@example.com", d: ["ga4"], t: NOW - DAY, email: "asha@example.com" },
      { n: "purchase", c: null, d: ["ga4"], t: NOW },
      { n: "sign_up", c: null, d: ["ga4"], t: NOW - 31 * DAY },
      { n: "sign_up", c: null, d: ["ga4"], t: NOW + DAY },
      { n: "sign_up", c: null, d: [], t: NOW },
      { n: "sign_up", c: null, d: "ga4", t: NOW },
      "junk", null,
    ]);
    expect(parsePending(stored, NOW)).toEqual([
      { n: "begin_checkout", c: "data-science", d: ["meta"], t: NOW - DAY },
      { n: "begin_checkout", c: null, d: ["ga4"], t: NOW - DAY },
    ]);
    for (const raw of [null, "", "{", "{}", "7", "[[]]"]) expect(parsePending(raw, NOW)).toEqual([]);
  });
  it("sends from a clean public page and keeps the rest waiting", () => {
    const list: Pending[] = [{ n: "begin_checkout", c: "data-science", d: ["ga4", "meta"], t: NOW }];
    expect(takeSendable(list, at("/checkout"))).toEqual({ send: [], keep: list });
    expect(takeSendable(list, at("/courses", { search: "?utm_source=mail" }))).toEqual({
      send: [{ event: { name: "begin_checkout", course: "data-science" }, dest: "ga4" }],
      keep: [{ n: "begin_checkout", c: "data-science", d: ["meta"], t: NOW }],
    });
    expect(takeSendable(list, at("/courses"))).toEqual({
      send: [
        { event: { name: "begin_checkout", course: "data-science" }, dest: "ga4" },
        { event: { name: "begin_checkout", course: "data-science" }, dest: "meta" },
      ],
      keep: [],
    });
  });
});

describe("recent events for a late listener", () => {
  afterEach(() => { delete (globalThis as { window?: unknown }).window; takeRecentEvents(); });
  it("keeps the page each event fired on, hands them over once, and holds at most twenty", () => {
    const target = Object.assign(new EventTarget(), { location: { pathname: "/courses/data-science" } });
    (globalThis as { window?: unknown }).window = target;
    trackEvent("view_course", { course: "data-science" });
    expect(takeRecentEvents()).toEqual([{ name: "view_course", props: { course: "data-science" }, path: "/courses/data-science" }]);
    expect(takeRecentEvents()).toEqual([]);
    for (let i = 0; i < 30; i++) trackEvent("tour_started");
    expect(takeRecentEvents()).toHaveLength(20);
  });
  it("keeps nothing on the server", () => {
    trackEvent("sign_up");
    expect(takeRecentEvents()).toEqual([]);
  });
});
