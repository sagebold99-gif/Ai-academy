"use client";
import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { FieldError, Input, Label, Textarea } from "@/components/ui/input";
import { idleState } from "@/lib/action-state";
import { submitHelp } from "./actions";

export function HelpForm() {
  const [state, formAction] = useActionState(submitHelp, idleState);
  const errors = state.status === "error" ? state.fieldErrors : undefined;
  return (
    <form action={formAction} className="flex flex-col gap-3" key={state.status === "ok" ? "sent" : "form"}>
      <div className="flex flex-col gap-1">
        <Label htmlFor="help-subject">Subject</Label>
        <Input id="help-subject" name="subject" maxLength={120} required />
        <FieldError errors={errors?.subject} />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor="help-body">What do you need help with?</Label>
        <Textarea id="help-body" name="body" rows={5} maxLength={2000} required
          placeholder="Which course and lesson, what you tried, and what happened. Never share passwords or card details." />
        <FieldError errors={errors?.body} />
      </div>
      <div className="flex items-center gap-3">
        <SubmitButton size="sm" pendingText="Sending…">Send</SubmitButton>
        {state.status === "ok" && <p className="text-xs text-muted-foreground">{state.message}</p>}
        {state.status === "error" && <p className="text-xs text-destructive">{state.message}</p>}
      </div>
    </form>
  );
}
