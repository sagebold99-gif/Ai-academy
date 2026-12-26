"use client";
import { useState } from "react";
import { FieldError, Input, Label, NativeSelect } from "@/components/ui/input";
import { FormStatus } from "@/components/form-status";
import { SubmitButton } from "@/components/submit-button";
import { useActionForm } from "@/lib/use-action-form";
import { COUNTRY_CODES, maskPhone } from "@/lib/auth/phone";
import { confirmPhone, linkPhone } from "./actions";

/** Adds or changes the mobile used for SMS sign-in. Separate from the WhatsApp reminder number above. */
export function SignInPhone({ current }: { current: string | null }) {
  const [sent, sendAction, sendRef] = useActionForm(linkPhone);
  const [done, confirmAction] = useActionForm(confirmPhone);
  const [editing, setEditing] = useState(false);
  // True from "Text me a code" until the code is submitted: once a code is confirmed the number box comes back
  // (with the success note), and a later "Text me a code" shows the code box again.
  const [awaitingCode, setAwaitingCode] = useState(false);
  const confirmed = done.status === "ok" && !awaitingCode;
  const pending = sent.status === "ok" && !editing && !confirmed ? (sent.data as { phone: string }).phone : null;

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        {current ? <>Sign-in mobile: <span className="font-medium text-foreground">{maskPhone(current)}</span>. Add a new one to replace it.</>
          : "Add your mobile to sign in with a code sent by SMS, without opening your email."}
      </p>
      {!pending ? (
        <form ref={sendRef} action={(fd) => { setEditing(false); setAwaitingCode(true); sendAction(fd); }} className="flex flex-col gap-2">
          <Label htmlFor="signin_phone">Mobile number</Label>
          <div className="flex gap-2">
            <NativeSelect name="country_code" aria-label="Country code" defaultValue="91" className="w-32 shrink-0">
              {COUNTRY_CODES.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
            </NativeSelect>
            <Input id="signin_phone" name="phone" type="tel" inputMode="tel" autoComplete="tel-national" required placeholder="98765 43210" />
          </div>
          {sent.status === "error" && <FieldError errors={sent.fieldErrors?.phone ?? [sent.message]} />}
          <div className="flex items-center gap-3">
            <SubmitButton variant="outline" pendingText="Sending code…">Text me a code</SubmitButton>
            {done.status === "ok" && <FormStatus state={done} />}
          </div>
        </form>
      ) : (
        <form action={(fd) => { setAwaitingCode(false); confirmAction(fd); }} className="flex flex-col gap-2">
          <input type="hidden" name="phone" value={pending} />
          <Label htmlFor="signin_phone_token">Code sent to {maskPhone(pending)}</Label>
          <Input id="signin_phone_token" name="token" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required placeholder="6-digit code" />
          {done.status === "error" && <FieldError errors={done.fieldErrors?.token ?? [done.message]} />}
          <div className="flex items-center gap-3">
            <SubmitButton pendingText="Checking…">Confirm mobile</SubmitButton>
            <button type="button" className="text-sm underline" onClick={() => setEditing(true)}>Change number</button>
          </div>
        </form>
      )}
    </div>
  );
}
