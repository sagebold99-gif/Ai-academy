"use client";
import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { idleState, type ActionState } from "@/lib/action-state";
import type { OfficeAction } from "@/lib/database.types";
import { markAuto, setMailSwitch, setOfficeAuto } from "./actions";

function Status({ state }: { state: ActionState }) {
  if (state.status === "ok") return <p className="text-xs text-muted-foreground">{state.message}</p>;
  if (state.status === "error" && state.message) return <p className="text-xs text-destructive">{state.message}</p>;
  return null;
}

export function AutoForm({ action, on }: { action: OfficeAction; on: boolean }) {
  const [state, formAction] = useActionState(setOfficeAuto, idleState);
  return (
    <form action={formAction} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="action" value={action} />
      <input type="hidden" name="on" value={on ? "no" : "yes"} />
      <SubmitButton size="sm" variant={on ? "outline" : "default"} pendingText="…">{on ? "Turn off" : "Turn on"}</SubmitButton>
      <Status state={state} />
    </form>
  );
}

export function MailForm({ on }: { on: boolean }) {
  const [state, formAction] = useActionState(setMailSwitch, idleState);
  return (
    <form action={formAction} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="on" value={on ? "no" : "yes"} />
      <SubmitButton size="sm" variant={on ? "outline" : "default"} pendingText="…">{on ? "Stop reading" : "Start reading"}</SubmitButton>
      <Status state={state} />
    </form>
  );
}

export function MarkForm({ id }: { id: number }) {
  const [state, formAction] = useActionState(markAuto, idleState);
  return (
    <form action={formAction} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <SubmitButton size="sm" variant="outline" name="verdict" value="right" pendingText="…">Right</SubmitButton>
      <SubmitButton size="sm" variant="outline" name="verdict" value="wrong" pendingText="…">Wrong</SubmitButton>
      <Status state={state} />
    </form>
  );
}
