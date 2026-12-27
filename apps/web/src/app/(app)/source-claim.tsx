"use client";
import { useEffect, useRef } from "react";
import { claimSourceFromCookie } from "./source-actions";

/** Rendered only when a campaign cookie is present: records it once for the signed-in person. */
export function SourceClaimOnMount() {
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    void claimSourceFromCookie();
  }, []);
  return null;
}
