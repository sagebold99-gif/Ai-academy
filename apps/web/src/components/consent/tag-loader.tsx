"use client";
import Script from "next/script";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { takeRecentEvents, TRACK_EVENT } from "@/lib/analytics";
import { isPublicTrackPath, mapAdEvent } from "@/lib/tracking";
import {
  currentAddress, flushEvents, googleTagSrc, META_PIXEL_SRC, queueEvent, sendPageView, setGoogleSending, startTags,
  stopTags, type AdIds,
} from "./ad-tags";
import { useConsent } from "./consent-store";

/**
 * Loads Google's tag and the Meta Pixel, and only for a visitor who pressed "Allow" (docs/marketing-tracking.md).
 * Mounted once in the root layout. Until the answer is "ads" it renders nothing and calls nothing, so no request
 * goes to Google or Meta. After that:
 *  - the scripts are added the first time the visitor is on a public page (never on a private one);
 *  - each public page sends one page view with the path only (lib/tracking.ts has the rules);
 *  - a short list of product events ("aa:track") is passed on with, at most, a course slug.
 */
export function TagLoader({ googleTagId, metaPixelId }: AdIds) {
  const consent = useConsent();
  const pathname = usePathname() ?? "/";
  const allowed = consent === "ads";
  const onPublicPage = isPublicTrackPath(pathname);
  const ids = useMemo<AdIds>(() => ({ googleTagId, metaPixelId }), [googleTagId, metaPixelId]);

  // Latches once a consenting visitor reaches a public page: from then on the script tags stay in the page.
  const [armed, setArmed] = useState(false);
  if (allowed && onPublicPage && !armed) setArmed(true);

  // Before anything else in this update: Google's sending switch follows the page, and the tags' queues exist
  // before their scripts are added.
  useLayoutEffect(() => {
    if (googleTagId) setGoogleSending(googleTagId, allowed && onPublicPage);
    if (allowed && onPublicPage) startTags(ids, currentAddress());
  }, [googleTagId, ids, allowed, onPublicPage, pathname]);

  // "No thanks" or Global Privacy Control, also on a later visit: none of the tags' cookies are left behind.
  useEffect(() => {
    if (consent === "none" || consent === "gpc") stopTags(ids);
  }, [ids, consent]);

  // One page view per public page. A change of query string alone is not a new page here.
  const lastViewed = useRef<string | null>(null);
  useEffect(() => {
    if (!allowed || !onPublicPage) {
      lastViewed.current = null;
      return;
    }
    if (lastViewed.current === pathname) return;
    lastViewed.current = pathname;
    const at = currentAddress();
    sendPageView(ids, at);
    flushEvents(ids, at);
  }, [ids, allowed, onPublicPage, pathname]);

  // Product events. Ones fired on this page before the answer was "Allow" are picked up too; older ones are dropped.
  useEffect(() => {
    if (!allowed) return;
    const handle = () => {
      const here = window.location.pathname;
      let added = false;
      for (const fired of takeRecentEvents()) {
        const event = fired.path === here ? mapAdEvent(fired.name, fired.props) : null;
        if (!event) continue;
        queueEvent(ids, event);
        added = true;
      }
      if (added) flushEvents(ids, currentAddress());
    };
    handle();
    window.addEventListener(TRACK_EVENT, handle);
    return () => window.removeEventListener(TRACK_EVENT, handle);
  }, [ids, allowed]);

  if (!allowed || !armed) return null;
  return (
    <>
      {googleTagId && <Script id="aia-google-tag" src={googleTagSrc(googleTagId)} strategy="afterInteractive" />}
      {metaPixelId && <Script id="aia-meta-pixel" src={META_PIXEL_SRC} strategy="afterInteractive" />}
    </>
  );
}
