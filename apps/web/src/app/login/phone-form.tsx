"use client";
import { useActionState, useState } from "react";
import { useActionForm } from "@/lib/use-action-form";
import { FieldError, Input, Label, NativeSelect } from "@/components/ui/input";
import { SubmitButton } from "@/components/submit-button";
import { idleState } from "@/lib/action-state";
import { COUNTRY_CODES, maskPhone } from "@/lib/auth/phone";
import { requestPhoneOtp, verifyPhoneOtp } from "./actions";

/** Mobile number + one-time SMS code. Shown only while phone sign-in is switched on in Supabase. */
export function PhoneSignIn({ next }: { next: string }) {
  const [sent, sendAction, sendRef] = useActionForm(requestPhoneOtp);
  const [verified, verifyAction] = useActionState(verifyPhoneOtp, idleState);
  const [editing, setEditing] = useState(false);
  const phone = sent.status === "ok" && !editing ? (sent.data as { phone: string }).phone : null;

  if (!phone) {
    return (
      <form ref={sendRef} action={(fd) => { setEditing(false); sendAction(fd); }} className="flex flex-col gap-3">
        <input type="hidden" name="next" value={next} />
        <Label htmlFor="phone">Mobile number</Label>
        <div className="flex gap-2">
          <NativeSelect name="country_code" aria-label="Country code" defaultValue="91" className="w-32 shrink-0">
            {COUNTRY_CODES.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
          </NativeSelect>
          <Input id="phone" name="phone" type="tel" inputMode="tel" autoComplete="tel-national" required
            placeholder="98765 43210" aria-invalid={sent.status === "error"} />
        </div>
        {sent.status === "error" && <FieldError errors={sent.fieldErrors?.phone ?? [sent.message]} />}
        <SubmitButton pendingText="Sending code…">Text me a code</SubmitButton>
        <p className="text-xs text-muted-foreground">
          Works for a mobile you have added on your profile. New here? Sign in with email once, then add your mobile.
        </p>
      </form>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <p role="status" className="text-sm text-muted-foreground">
        If <span className="font-medium text-foreground">{maskPhone(phone)}</span> is on an account, we texted it a
        6-digit code.{" "}
        <button type="button" className="underline" onClick={() => setEditing(true)}>Change</button>
      </p>
      <form action={verifyAction} className="flex flex-col gap-3">
        <input type="hidden" name="phone" value={phone} />
        <input type="hidden" name="next" value={next} />
        <Label htmlFor="sms-token">Code from the SMS</Label>
        <Input id="sms-token" name="token" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required
          placeholder="6-digit code" aria-invalid={verified.status === "error"} />
        {verified.status === "error" && <FieldError errors={verified.fieldErrors?.token ?? [verified.message]} />}
        <SubmitButton pendingText="Verifying…">Sign in</SubmitButton>
      </form>
      <p className="text-xs text-muted-foreground">No SMS after a minute? Press Change and send it again. Each code works once.</p>
    </div>
  );
}
