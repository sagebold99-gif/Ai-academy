"use client";
import { useEffect, useRef } from "react";
import { claimReferralFromCookie } from "./referral-actions";

/** Rendered only when a referral cookie is present: claims it once, then the cookie is gone. */
export function ReferralClaimOnMount() {
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    void claimReferralFromCookie();
  }, []);
  return null;
}
