"use client";
import { useActionState, useEffect, useState } from "react";
import { useActionForm } from "@/lib/use-action-form";
import { FieldError, Input, Label } from "@/components/ui/input";
import { SubmitButton } from "@/components/submit-button";
import { idleState } from "@/lib/action-state";
import { OAUTH_PROVIDER_LABELS, type OAuthProvider } from "@/lib/auth/sign-in";
import { requestOtp, signInWithOAuth, verifyOtp } from "./actions";
import { PhoneSignIn } from "./phone-form";

/** How often the waiting tab checks for the session, and for how long (sign-in links expire after an hour). */
const SIGN_IN_POLL_MS = 3000;
const SIGN_IN_WAIT_MS = 60 * 60 * 1000;

export function LoginForm({ next, error, providers, phone = false }: { next: string; error?: string; providers: readonly OAuthProvider[]; phone?: boolean }) {
  // useActionForm keeps the typed email after an error, such as the hourly limit (bug B8).
  const [sent, sendAction, sendRef] = useActionForm(requestOtp);
  const [verified, verifyAction] = useActionState(verifyOtp, idleState);
  const [oauth, oauthAction] = useActionState(signInWithOAuth, idleState);
  const [editing, setEditing] = useState(false);
  const [mode, setMode] = useState<"email" | "phone">("email");
  const email = sent.status === "ok" && !editing ? (sent.data as { email: string }).email : null;

  // The email link usually opens in a new tab and signs in there. This tab notices the new session
  // (the cookie is shared by every tab of the browser) and moves on, instead of waiting for a code.
  useEffect(() => {
    if (!email) return;
    let stopped = false;
    const startedAt = Date.now();
    const check = async () => {
      if (stopped || Date.now() - startedAt > SIGN_IN_WAIT_MS) return;
      try {
        const res = await fetch("/api/me", { cache: "no-store", credentials: "same-origin" });
        if (res.ok && !stopped) {
          stopped = true;
          window.location.replace(next);
        }
      } catch {
        // offline for a moment: try again on the next tick
      }
    };
    const timer = window.setInterval(check, SIGN_IN_POLL_MS);
    const onFocus = () => void check();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [email, next]);

  return (
    <div className="flex flex-col gap-6">
      {error && <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}

      {providers.length > 0 && (
        <>
          {/* One form per provider: each button posts its own provider, and only switched-on providers are listed. */}
          <div className="flex flex-col gap-2">
            {providers.map((provider) => (
              <form key={provider} action={oauthAction}>
                <input type="hidden" name="provider" value={provider} />
                <input type="hidden" name="next" value={next} />
                <SubmitButton variant="outline" className="w-full" pendingText="Redirecting…">
                  Continue with {OAUTH_PROVIDER_LABELS[provider]}
                </SubmitButton>
              </form>
            ))}
            {oauth.status === "error" && <p className="text-xs text-destructive">{oauth.message}</p>}
          </div>

          <div className="flex items-center gap-3 text-xs uppercase text-muted-foreground">
            <span className="h-px flex-1 bg-border" />or<span className="h-px flex-1 bg-border" />
          </div>
        </>
      )}

      {phone && (
        <div role="tablist" aria-label="Sign in with" className="grid grid-cols-2 gap-1 rounded-md bg-muted p-1 text-sm">
          {(["email", "phone"] as const).map((m) => (
            <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => setMode(m)}
              className={`rounded px-3 py-1.5 ${mode === m ? "bg-background font-medium shadow-sm" : "text-muted-foreground"}`}>
              {m === "email" ? "Email" : "Mobile"}
            </button>
          ))}
        </div>
      )}

      {phone && mode === "phone" ? (
        <PhoneSignIn next={next} />
      ) : !email ? (
        <form ref={sendRef} action={(fd) => { setEditing(false); sendAction(fd); }} className="flex flex-col gap-3">
          <input type="hidden" name="next" value={next} />
          <Label htmlFor="email">Email</Label>
          <Input id="email" name="email" type="email" autoComplete="email" required placeholder="you@company.in"
            aria-invalid={sent.status === "error"} />
          {sent.status === "error" && <FieldError errors={sent.fieldErrors?.email ?? [sent.message]} />}
          <SubmitButton pendingText="Sending link…">Email me a sign-in link</SubmitButton>
        </form>
      ) : (
        <div className="flex flex-col gap-3">
          <p role="status" className="text-sm text-muted-foreground">
            We emailed <span className="font-medium text-foreground">{email}</span>. Open the sign-in link on any
            device. If you open it in this browser, this page moves on by itself.{" "}
            <button type="button" className="underline" onClick={() => setEditing(true)}>Change</button>
          </p>
          <form action={verifyAction} className="flex flex-col gap-3">
            <input type="hidden" name="email" value={email} />
            <input type="hidden" name="next" value={next} />
            <Label htmlFor="token">Or type the code from the email</Label>
            <Input id="token" name="token" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6,10}" required
              placeholder="Code from the email" aria-invalid={verified.status === "error"} />
            {verified.status === "error" && <FieldError errors={verified.fieldErrors?.token ?? [verified.message]} />}
            <SubmitButton variant="outline" pendingText="Verifying…">Sign in with code</SubmitButton>
          </form>
          <p className="text-xs text-muted-foreground">Use the newest email only. Each link and code works once.</p>
        </div>
      )}
    </div>
  );
}
