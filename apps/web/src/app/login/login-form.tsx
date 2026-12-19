"use client";
import { useActionState, useState } from "react";
import { FieldError, Input, Label } from "@/components/ui/input";
import { SubmitButton } from "@/components/submit-button";
import { idleState } from "@/lib/action-state";
import { requestOtp, signInWithOAuth, verifyOtp } from "./actions";

export function LoginForm({ next, error, googleEnabled }: { next: string; error?: string; googleEnabled: boolean }) {
  const [sent, sendAction] = useActionState(requestOtp, idleState);
  const [verified, verifyAction] = useActionState(verifyOtp, idleState);
  const [oauth, oauthAction] = useActionState(signInWithOAuth, idleState);
  const [editing, setEditing] = useState(false);
  const email = sent.status === "ok" && !editing ? (sent.data as { email: string }).email : null;

  return (
    <div className="flex flex-col gap-6">
      {error && <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}

      {googleEnabled && (
        <>
          <form action={oauthAction}>
            <input type="hidden" name="provider" value="google" />
            <input type="hidden" name="next" value={next} />
            <SubmitButton variant="outline" className="w-full" pendingText="Redirecting…">
              Continue with Google
            </SubmitButton>
            {oauth.status === "error" && <p className="mt-2 text-xs text-destructive">{oauth.message}</p>}
          </form>

          <div className="flex items-center gap-3 text-xs uppercase text-muted-foreground">
            <span className="h-px flex-1 bg-border" />or<span className="h-px flex-1 bg-border" />
          </div>
        </>
      )}

      {!email ? (
        <form action={(fd) => { setEditing(false); sendAction(fd); }} className="flex flex-col gap-3">
          <input type="hidden" name="next" value={next} />
          <Label htmlFor="email">Email</Label>
          <Input id="email" name="email" type="email" autoComplete="email" required placeholder="you@company.in"
            aria-invalid={sent.status === "error"} />
          {sent.status === "error" && <FieldError errors={sent.fieldErrors?.email ?? [sent.message]} />}
          <SubmitButton pendingText="Sending link…">Email me a sign-in link</SubmitButton>
        </form>
      ) : (
        <form action={verifyAction} className="flex flex-col gap-3">
          <input type="hidden" name="email" value={email} />
          <input type="hidden" name="next" value={next} />
          <p className="text-sm text-muted-foreground">
            Sign-in link sent to <span className="font-medium text-foreground">{email}</span>. Open it in this
            browser. If you open it on another device or in your mail app&apos;s browser, it won&apos;t sign you in.{" "}
            <button type="button" className="underline" onClick={() => setEditing(true)}>Change</button>
          </p>
          <Label htmlFor="token">Code from the email (if it has one)</Label>
          <Input id="token" name="token" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6,10}" required
            aria-invalid={verified.status === "error"} />
          {verified.status === "error" && <FieldError errors={verified.fieldErrors?.token ?? [verified.message]} />}
          <SubmitButton pendingText="Verifying…">Verify and sign in</SubmitButton>
        </form>
      )}
    </div>
  );
}
