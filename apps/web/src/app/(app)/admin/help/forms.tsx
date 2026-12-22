"use client";
import { useActionState, useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { FieldError, Label, Textarea } from "@/components/ui/input";
import { idleState, type ActionState } from "@/lib/action-state";
import { answerTicket, closeTicket } from "./actions";

function Status({ state }: { state: ActionState }) {
  if (state.status === "ok") return <p className="text-xs text-muted-foreground">{state.message}</p>;
  if (state.status === "error") return <p className="text-xs text-destructive">{state.message}</p>;
  return null;
}

/** Answer an open ticket, or close it without an answer. The typed answer is kept if the save fails. */
export function TicketForms({ ticketId, open }: { ticketId: string; open: boolean }) {
  const [state, answerAction] = useActionState(answerTicket, idleState);
  const [closeState, closeAction] = useActionState(closeTicket, idleState);
  const [answer, setAnswer] = useState("");
  const errors = state.status === "error" ? state.fieldErrors : undefined;
  if (state.status === "ok") return <Status state={state} />;
  if (closeState.status === "ok") return <Status state={closeState} />;
  return (
    <div className="flex flex-col gap-2">
      {open && (
        <form action={answerAction} className="flex flex-col gap-2">
          <input type="hidden" name="ticketId" value={ticketId} />
          <Label htmlFor={`answer-${ticketId}`}>Your answer</Label>
          <Textarea
            id={`answer-${ticketId}`}
            name="answer"
            value={answer}
            onChange={(e) => setAnswer(e.target.value)}
            maxLength={4000}
            rows={5}
            className="text-sm"
          />
          <FieldError errors={errors?.answer} />
          <div className="flex items-center gap-2">
            <SubmitButton size="sm" pendingText="Sending…">Send answer</SubmitButton>
            <Status state={state} />
          </div>
        </form>
      )}
      <form action={closeAction} className="flex items-center gap-2">
        <input type="hidden" name="ticketId" value={ticketId} />
        <SubmitButton size="sm" variant="ghost" pendingText="…">{open ? "Close without answering" : "Close"}</SubmitButton>
        <Status state={closeState} />
      </form>
    </div>
  );
}
