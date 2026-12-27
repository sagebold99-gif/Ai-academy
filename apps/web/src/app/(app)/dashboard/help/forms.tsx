"use client";
import { SubmitButton } from "@/components/submit-button";
import { TicketFields } from "@/components/ticket-fields";
import { FieldError, Input, Label, Textarea } from "@/components/ui/input";
import { useActionForm } from "@/lib/use-action-form";
import { raiseTicket, reopenHelp } from "./actions";

export function HelpForm() {
  const [state, formAction, ref] = useActionForm(raiseTicket, { resetOnOk: true });
  const errors = state.status === "error" ? state.fieldErrors : undefined;
  return (
    <form ref={ref} action={formAction} className="flex flex-col gap-3" key={state.status === "ok" ? "sent" : "form"}>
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
      <TicketFields kind="" errors={errors} />
      <div className="flex items-center gap-3">
        <SubmitButton size="sm" pendingText="Sending…">Send</SubmitButton>
        {state.status === "ok" && <p className="text-xs text-muted-foreground">{state.message}</p>}
        {state.status === "error" && <p className="text-xs text-destructive">{state.message}</p>}
      </div>
    </form>
  );
}

/** Under an answer from the help desk: hands the request to a person. */
export function ReopenForm({ ticketId }: { ticketId: string }) {
  const [state, formAction, ref] = useActionForm(reopenHelp);
  return (
    <details>
      <summary className="cursor-pointer text-sm underline">This didn&apos;t help</summary>
      <form ref={ref} action={formAction} className="mt-2 flex flex-col gap-2">
        <input type="hidden" name="ticketId" value={ticketId} />
        <Label htmlFor={`note-${ticketId}`}>What is still open? (optional)</Label>
        <Textarea id={`note-${ticketId}`} name="note" rows={3} maxLength={1000} />
        <div className="flex items-center gap-3">
          <SubmitButton size="sm" variant="outline" pendingText="Sending…">Ask a person</SubmitButton>
          {state.status === "error" && <p className="text-xs text-destructive">{state.message}</p>}
        </div>
      </form>
    </details>
  );
}
