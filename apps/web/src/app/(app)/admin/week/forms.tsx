"use client";
import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { idleState } from "@/lib/action-state";
import { markSample } from "./actions";

const MARKS = [["good", "Right"], ["bad", "Wrong"], ["serious", "Serious mistake"]] as const;

export function SampleMarks({ kind, id, verdict }: { kind: "help" | "tutor"; id: string; verdict: string | null }) {
  const [state, formAction] = useActionState(markSample, idleState);
  return (
    <div className="flex flex-wrap items-center gap-2 pt-1">
      {MARKS.map(([value, label]) => (
        <form key={value} action={formAction}>
          <input type="hidden" name="kind" value={kind} />
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="verdict" value={value} />
          <SubmitButton size="sm" variant={verdict === value ? "default" : "outline"} aria-pressed={verdict === value} pendingText="…">{label}</SubmitButton>
        </form>
      ))}
      {state.status === "ok" && <p className="text-xs text-muted-foreground">{state.message}</p>}
      {state.status === "error" && <p className="text-xs text-destructive">{state.message}</p>}
    </div>
  );
}
