"use client";
import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Textarea } from "@/components/ui/input";
import { idleState } from "@/lib/action-state";
import { askTutor } from "@/app/learn/actions";

export function AskTutorForm({ lessonId }: { lessonId: string }) {
  const [state, formAction] = useActionState(askTutor, idleState);
  return (
    <form action={formAction} className="flex flex-col gap-2">
      <input type="hidden" name="lessonId" value={lessonId} />
      <label htmlFor="tutor-question" className="sr-only">Your question</label>
      <Textarea id="tutor-question" name="question" required minLength={5} maxLength={1000} rows={3}
        placeholder="What's unclear in this lesson?" />
      <div className="flex items-center gap-3">
        <SubmitButton size="sm" pendingText="Sending…">Ask the tutor</SubmitButton>
        {state.status === "ok" && <p className="text-xs text-muted-foreground">{state.message}</p>}
        {state.status === "error" && <p className="text-xs text-destructive" role="alert">{state.message}</p>}
      </div>
    </form>
  );
}
