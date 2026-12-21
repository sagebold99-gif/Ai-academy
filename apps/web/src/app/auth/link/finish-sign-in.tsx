"use client";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { parseLinkFragment } from "@/lib/auth/sign-in";

export function FinishSignIn({ next }: { next: string }) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const finish = async () => {
      const supabase = createClient();
      const parsed = parseLinkFragment(window.location.hash);
      // Drop the tokens from the address bar and history before anything else.
      window.history.replaceState(null, "", window.location.pathname + window.location.search);

      if (parsed?.kind === "session") {
        const { error } = await supabase.auth.setSession({
          access_token: parsed.accessToken,
          refresh_token: parsed.refreshToken,
        });
        if (!error) return window.location.replace(next);
      }
      // A link opened a second time fails, but this browser may already be signed in from the first time.
      const { data } = await supabase.auth.getUser();
      if (data.user) return window.location.replace(next);
      if (cancelled) return;
      setFailed(true);
      const key = parsed?.kind === "error" ? parsed.key : "auth";
      window.location.replace(`/login?error=${key}&next=${encodeURIComponent(next)}`);
    };
    void finish();
    return () => {
      cancelled = true;
    };
  }, [next]);

  return (
    <p role="status" className="text-sm text-muted-foreground">
      {failed ? "That link didn't work. Taking you back to sign in…" : "Signing you in…"}
    </p>
  );
}
