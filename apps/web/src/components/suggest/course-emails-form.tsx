"use client";
import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { idleState } from "@/lib/action-state";
import { setCourseEmails } from "@/app/(app)/suggestion-actions";

/** The learner's own tick for course suggestions by email. Off unless they tick it. */
export function CourseEmailsForm({ on, compact = false }: { on: boolean; compact?: boolean }) {
  const [state, formAction] = useActionState(setCourseEmails, idleState);
  return (
    <form action={formAction} className="flex flex-col gap-2">
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="on" defaultChecked={on} className="mt-1" />
        <span>
          Email me course suggestions
          {!compact && (
            <span className="block text-xs text-muted-foreground">
              Now and then, one course that fits what you&apos;ve been studying. Every such email has a link to stop them.
            </span>
          )}
        </span>
      </label>
      <div className="flex items-center gap-3">
        <SubmitButton size="sm" variant="outline" pendingText="Saving…">Save</SubmitButton>
        {state.status === "ok" && <p className="text-xs text-muted-foreground">{state.message}</p>}
        {state.status === "error" && <p className="text-xs text-destructive">{state.message}</p>}
      </div>
    </form>
  );
}
