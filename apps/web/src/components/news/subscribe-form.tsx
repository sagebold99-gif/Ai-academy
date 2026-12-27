"use client";
import { Mail } from "lucide-react";
import { subscribeNewsletter } from "@/app/(site)/newsletter/actions";
import { FormStatus } from "@/components/form-status";
import { SubmitButton } from "@/components/submit-button";
import { Input, Label } from "@/components/ui/input";
import { useActionForm } from "@/lib/use-action-form";

/**
 * The newsletter sign-up in the top section of /news: one email box and a Subscribe button. It uses the same action
 * as /newsletter, so the address is confirmed by a link first and the same limits apply.
 */
export function NewsSubscribeForm() {
  const [state, formAction, ref] = useActionForm(subscribeNewsletter, { resetOnOk: true });
  const emailError = state.status === "error" ? state.fieldErrors?.email?.[0] : undefined;
  return (
    <form ref={ref} action={formAction} className="flex flex-col gap-2">
      <Label htmlFor="news-subscribe-email" className="sr-only">Email address</Label>
      <div className="flex gap-2">
        <Input
          id="news-subscribe-email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="you@example.com"
          maxLength={254}
          required
          aria-invalid={emailError ? true : undefined}
          className="h-10 min-w-0 flex-1"
        />
        <SubmitButton size="lg" className="px-4" pendingText="Subscribing…">
          <Mail aria-hidden />
          Subscribe
        </SubmitButton>
      </div>
      <FormStatus state={state} message={emailError} />
    </form>
  );
}
