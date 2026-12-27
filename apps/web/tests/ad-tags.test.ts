import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PENDING_KEY } from "@/lib/tracking";

// The browser side of the ad tags (components/consent), run against a stand-in for window and document. The real
// Google and Meta scripts are never loaded here: these tests read what would be handed to them.

const G = "G-TEST12345";
const AW = "AW-123456789";
const PIXEL = "1234567890";
const ORIGIN = "https://shipaiacademy.com";

type Fake = {
  location: { origin: string; pathname: string; search: string; hash: string; hostname: string; protocol: string };
  localStorage: { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void };
  dataLayer?: unknown[];
  fbq?: { queue: unknown[]; disablePushState?: boolean };
  [key: string]: unknown;
};

let win: Fake;
let cookieWrites: string[];
let store: Map<string, string>;

function browser(pathname: string, more: { search?: string; hash?: string; referrer?: string; cookie?: string } = {}) {
  store = new Map();
  cookieWrites = [];
  win = {
    location: { origin: ORIGIN, pathname, search: more.search ?? "", hash: more.hash ?? "", hostname: "shipaiacademy.com", protocol: "https:" },
    localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v), removeItem: (k) => void store.delete(k) },
  };
  const doc = { referrer: more.referrer ?? "" };
  Object.defineProperty(doc, "cookie", { get: () => more.cookie ?? "", set: (v: string) => void cookieWrites.push(v) });
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", doc);
}

const go = (pathname: string, search = "") => Object.assign(win.location, { pathname, search });
/** Calls handed to Google's tag, as plain arrays. */
const gtagCalls = () => (win.dataLayer ?? []).map((args) => Array.from(args as ArrayLike<unknown>));
const fbqCalls = () => (win.fbq?.queue ?? []) as unknown[][];
const tags = () => import("@/components/consent/ad-tags");

beforeEach(() => { vi.resetModules(); });
afterEach(() => { vi.unstubAllGlobals(); });

describe("Google Analytics tag", () => {
  it("starts with consent first, no automatic page view, and reports the path only", async () => {
    browser("/courses/data-science", { search: "?utm_source=mail&ref=ABCD2345", hash: "#syllabus", referrer: "https://www.google.com/search?q=typed+words" });
    const t = await tags();
    t.sendPageView({ googleTagId: G, metaPixelId: null }, t.currentAddress());
    const calls = gtagCalls();
    expect(calls[0]).toEqual(["consent", "default", { ad_storage: "granted", ad_user_data: "granted", ad_personalization: "granted", analytics_storage: "granted" }]);
    expect(calls.map((c) => c[0])).toEqual(["consent", "set", "js", "config", "set", "event"]);
    expect(calls[3]).toEqual(["config", G, { send_page_view: false }]);
    expect(calls[5]).toEqual(["event", "page_view", {
      page_location: `${ORIGIN}/courses/data-science`, page_referrer: "https://www.google.com/", page_title: "/courses/data-science", send_to: G,
    }]);
    expect(JSON.stringify(calls)).not.toMatch(/utm_source|ABCD2345|syllabus|typed/);
  });
  it("is given the arguments object Google's script expects", async () => {
    browser("/");
    const t = await tags();
    t.startTags({ googleTagId: G, metaPixelId: null }, t.currentAddress());
    expect(Object.prototype.toString.call(win.dataLayer![0])).toBe("[object Arguments]");
  });
  it("uses the last public page as the next page view's referrer", async () => {
    browser("/courses");
    const t = await tags();
    const ids = { googleTagId: G, metaPixelId: null };
    t.sendPageView(ids, t.currentAddress());
    go("/courses/machine-learning", "?ref=ABCD2345");
    t.sendPageView(ids, t.currentAddress());
    const last = gtagCalls().at(-1)!;
    expect(last[2]).toMatchObject({ page_location: `${ORIGIN}/courses/machine-learning`, page_referrer: `${ORIGIN}/courses` });
  });
  it("is never set up or called on a private page", async () => {
    for (const p of ["/dashboard", "/checkout", "/auth/callback", "/learn/data-science/intro", "/login", "/certificates/ABCD-1234"]) {
      vi.resetModules();
      browser(p, { search: "?code=secret" });
      const t = await tags();
      const ids = { googleTagId: G, metaPixelId: PIXEL };
      t.startTags(ids, t.currentAddress());
      t.sendPageView(ids, t.currentAddress());
      t.flushEvents(ids, t.currentAddress());
      expect(win.dataLayer, p).toBeUndefined();
      expect(win.fbq, p).toBeUndefined();
    }
  });
  it("has its sending switch set per page", async () => {
    browser("/courses");
    const t = await tags();
    t.setGoogleSending(G, false);
    expect(win[`ga-disable-${G}`]).toBe(true);
    t.setGoogleSending(G, true);
    expect(win[`ga-disable-${G}`]).toBe(false);
  });
});

describe("Meta Pixel", () => {
  it("starts without its own page views or automatic collection, then sends one PageView", async () => {
    browser("/courses/data-science");
    const t = await tags();
    t.sendPageView({ googleTagId: null, metaPixelId: PIXEL }, t.currentAddress());
    expect(win.fbq!.disablePushState).toBe(true);
    expect(fbqCalls()).toEqual([["set", "autoConfig", false, PIXEL], ["init", PIXEL], ["track", "PageView"]]);
  });
  it("is not called while the address bar holds a query string, a fragment or a private referrer", async () => {
    for (const more of [{ search: "?fbclid=abc" }, { hash: "#access_token=secret" }, { referrer: `${ORIGIN}/dashboard/orders` }]) {
      vi.resetModules();
      browser("/", more);
      const t = await tags();
      t.sendPageView({ googleTagId: null, metaPixelId: PIXEL }, t.currentAddress());
      expect(fbqCalls().filter((c) => c[0] === "track" || c[0] === "trackCustom"), JSON.stringify(more)).toEqual([]);
    }
  });
});

describe("Google Ads tag", () => {
  it("gets a page view only from a clean address", async () => {
    browser("/courses", { search: "?gclid=abc" });
    const t = await tags();
    const ids = { googleTagId: AW, metaPixelId: null };
    t.sendPageView(ids, t.currentAddress());
    expect(gtagCalls().filter((c) => c[0] === "event")).toEqual([]);
    go("/courses/data-science");
    t.sendPageView(ids, t.currentAddress());
    expect(gtagCalls().filter((c) => c[0] === "event")).toEqual([["event", "page_view", { send_to: AW }]]);
  });
});

describe("product events", () => {
  const ids = { googleTagId: G, metaPixelId: PIXEL };
  it("go out at once from a clean public page, with the course slug only", async () => {
    browser("/courses/data-science");
    const t = await tags();
    t.queueEvent(ids, { name: "view_course", course: "data-science" });
    t.flushEvents(ids, t.currentAddress());
    expect(gtagCalls().at(-1)).toEqual(["event", "view_item", {
      items: [{ item_id: "data-science" }], page_location: `${ORIGIN}/courses/data-science`, page_title: "/courses/data-science", send_to: G,
    }]);
    expect(fbqCalls().at(-1)).toEqual(["track", "ViewContent", { content_ids: ["data-science"], content_type: "product" }]);
    expect(store.has(PENDING_KEY)).toBe(false);
  });
  it("wait on a private page and go out from the next public one", async () => {
    browser("/checkout", { search: "?course=data-science&tier=self" });
    const t = await tags();
    t.queueEvent(ids, { name: "begin_checkout", course: "data-science" });
    t.flushEvents(ids, t.currentAddress());
    expect(win.dataLayer).toBeUndefined();
    expect(win.fbq).toBeUndefined();
    expect(JSON.parse(store.get(PENDING_KEY)!)).toMatchObject([{ n: "begin_checkout", c: "data-science", d: ["ga4", "meta"] }]);
    expect(store.get(PENDING_KEY)).not.toMatch(/tier|checkout\?|self/);

    go("/courses");
    t.flushEvents(ids, t.currentAddress());
    expect(gtagCalls().at(-1)![1]).toBe("begin_checkout");
    expect(gtagCalls().at(-1)![2]).toMatchObject({ page_location: `${ORIGIN}/courses` });
    expect(fbqCalls().at(-1)).toEqual(["track", "InitiateCheckout", { content_ids: ["data-science"], content_type: "product" }]);
    expect(store.has(PENDING_KEY)).toBe(false);
  });
  it("reach Analytics but wait for Meta when the public address has a query string", async () => {
    browser("/courses/data-science", { search: "?ref=ABCD2345" });
    const t = await tags();
    t.queueEvent(ids, { name: "view_course", course: "data-science" });
    t.flushEvents(ids, t.currentAddress());
    expect(gtagCalls().at(-1)![1]).toBe("view_item");
    expect(fbqCalls().some((c) => c[0] === "track")).toBe(false);
    expect(JSON.parse(store.get(PENDING_KEY)!)).toMatchObject([{ n: "view_course", d: ["meta"] }]);
  });
});

describe("changing the answer to No thanks", () => {
  it("tells both scripts, stops Google's sending, forgets waiting events and deletes the tags' cookies", async () => {
    browser("/courses", { cookie: "_ga=GA1.1.1; _ga_TEST12345=GS1; _fbp=fb.1.2; aia_consent=ads; sb-x-auth-token=keep" });
    const t = await tags();
    const ids = { googleTagId: G, metaPixelId: PIXEL };
    t.sendPageView(ids, t.currentAddress());
    store.set(PENDING_KEY, "[]");
    t.stopTags(ids);
    expect(gtagCalls().at(-1)).toEqual(["consent", "update", { ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied", analytics_storage: "denied" }]);
    expect(fbqCalls().at(-1)).toEqual(["consent", "revoke"]);
    expect(win[`ga-disable-${G}`]).toBe(true);
    expect(store.has(PENDING_KEY)).toBe(false);
    expect(cookieWrites).toContain("_ga=; Max-Age=0; Path=/; Domain=.shipaiacademy.com");
    expect(cookieWrites).toContain("_ga_TEST12345=; Max-Age=0; Path=/");
    expect(cookieWrites).toContain("_fbp=; Max-Age=0; Path=/; Domain=.shipaiacademy.com");
    expect(cookieWrites.join("\n")).not.toMatch(/aia_consent|sb-x-auth-token/);
  });
  it("grants again if the visitor allows later on the same page", async () => {
    browser("/courses");
    const t = await tags();
    const ids = { googleTagId: G, metaPixelId: PIXEL };
    t.startTags(ids, t.currentAddress());
    t.stopTags(ids);
    t.startTags(ids, t.currentAddress());
    expect(gtagCalls().at(-1)).toEqual(["consent", "update", { ad_storage: "granted", ad_user_data: "granted", ad_personalization: "granted", analytics_storage: "granted" }]);
    expect(fbqCalls().at(-1)).toEqual(["consent", "grant"]);
    expect(gtagCalls().filter((c) => c[0] === "config")).toHaveLength(1);
  });
  it("does nothing to scripts that were never started", async () => {
    browser("/courses", { cookie: "aia_consent=none" });
    const t = await tags();
    t.stopTags({ googleTagId: G, metaPixelId: PIXEL });
    expect(win.dataLayer).toBeUndefined();
    expect(win.fbq).toBeUndefined();
  });
});

describe("the cookie notice", () => {
  const render = async (state: string, opts: { reopened?: boolean; path?: string; google?: boolean; meta?: boolean } = {}) => {
    vi.resetModules();
    vi.doMock("@/components/consent/consent-store", () => ({
      useConsent: () => state, useChoicesOpen: () => opts.reopened ?? false, choose: () => {}, closeChoices: () => {}, openChoices: () => {},
    }));
    vi.doMock("next/navigation", () => ({ usePathname: () => opts.path ?? "/courses" }));
    vi.doMock("next/link", () => ({ default: ({ href, children, className }: { href: string; children: unknown; className?: string }) => createElement("a", { href, className }, children as never) }));
    const { CookieNotice } = await import("@/components/consent/cookie-notice");
    return renderToStaticMarkup(createElement(CookieNotice, { google: opts.google ?? true, meta: opts.meta ?? true }));
  };
  afterEach(() => { vi.doUnmock("@/components/consent/consent-store"); vi.doUnmock("next/navigation"); vi.doUnmock("next/link"); });

  it("renders nothing on the server or once there is an answer", async () => {
    for (const state of ["unknown", "ads", "none", "gpc"]) expect(await render(state), state).toBe("");
  });
  it("asks with two equal buttons, says what it is for and links to the privacy policy", async () => {
    const html = await render("unset");
    const buttons = [...html.matchAll(/<button [^>]*class="([^"]*)"[^>]*>([^<]*)<\/button>/g)];
    expect(buttons.map((b) => b[2])).toEqual(["Allow", "No thanks"]);
    expect(buttons[0]![1]).toBe(buttons[1]![1]);
    expect(html).toContain("cookies from Google and Meta to measure visits and show our ads");
    expect(html).toContain('href="/privacy"');
    expect(html).toMatch(/print:hidden/);
    expect(html).toMatch(/bg-background/);
    expect(html).not.toMatch(/aria-modal|inset-0/); // never covers or blocks the page
    expect(html).not.toMatch(/\u2014/);
  });
  it("names only the service that is set", async () => {
    expect(await render("unset", { meta: false })).toContain("cookies from Google to measure");
    expect(await render("unset", { google: false })).toContain("cookies from Meta to measure");
  });
  it("stays out of sign-in, checkout and lessons unless asked for", async () => {
    for (const path of ["/login", "/checkout", "/learn/data-science/intro", "/dashboard/exams/1", "/dashboard"]) {
      expect(await render("unset", { path }), path).toBe("");
      expect(await render("unset", { path, reopened: true }), path).toContain("No thanks");
    }
  });
  it("opens again from Cookie choices with the answer so far, and explains Global Privacy Control", async () => {
    expect(await render("ads", { reopened: true })).toContain("Your answer so far: Allow.");
    expect(await render("none", { reopened: true })).toContain("Your answer so far: No thanks.");
    const gpc = await render("gpc", { reopened: true });
    expect(gpc).toContain("Global Privacy Control");
    expect(gpc).not.toContain(">Allow<");
  });
});
