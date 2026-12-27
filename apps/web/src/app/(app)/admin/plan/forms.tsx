"use client";
import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { idleState, type ActionState } from "@/lib/action-state";
import type { PlanItem } from "@/lib/database.types";
import { decidePlan, makePlan, updatePlanItem } from "./actions";

function Status({ state }: { state: ActionState }) {
  if (state.status === "ok") return <p className="text-xs text-muted-foreground">{state.message}</p>;
  if (state.status === "error") return <p className="text-xs text-destructive">{state.message}</p>;
  return null;
}

export function MakePlanButton({ weekStart, label, variant = "outline" }: { weekStart: string; label: string; variant?: "default" | "outline" }) {
  const [state, formAction] = useActionState(makePlan, idleState);
  return (
    <form action={formAction} className="flex flex-col gap-1">
      <input type="hidden" name="weekStart" value={weekStart} />
      <SubmitButton size="sm" variant={variant} pendingText="Planning…">{label}</SubmitButton>
      <Status state={state} />
    </form>
  );
}

export function DecidePlanButton({ planId, approve }: { planId: string; approve: boolean }) {
  const [state, formAction] = useActionState(decidePlan, idleState);
  return (
    <form action={formAction} className="flex flex-col gap-1">
      <input type="hidden" name="planId" value={planId} />
      <input type="hidden" name="action" value={approve ? "approve" : "reopen"} />
      <SubmitButton size="sm" variant={approve ? "default" : "outline"} pendingText="…">
        {approve ? "Approve this week" : "Reopen for changes"}
      </SubmitButton>
      <Status state={state} />
    </form>
  );
}

/** Skip a slot, or keep it again. The brief stays as it is. */
export function SkipSlotButton({ item, name }: { item: PlanItem; name: string }) {
  const [state, formAction] = useActionState(updatePlanItem, idleState);
  const label = item.dropped ? "Keep" : "Skip";
  return (
    <form action={formAction} className="flex flex-col items-end gap-1">
      <input type="hidden" name="itemId" value={item.id} />
      <input type="hidden" name="dropped" value={item.dropped ? "false" : "true"} />
      <input type="hidden" name="brief" value={item.brief ?? ""} />
      <SubmitButton size="sm" variant="outline" pendingText="…" aria-label={`${label} ${name}`}>{label}</SubmitButton>
      {state.status === "error" && <Status state={state} />}
    </form>
  );
}

/** The optional brief for the writer of one post. Whether the slot is skipped stays as it is. */
export function SlotBriefForm({ item, name }: { item: PlanItem; name: string }) {
  const [state, formAction] = useActionState(updatePlanItem, idleState);
  return (
    <form action={formAction} className="flex flex-col gap-2">
      <input type="hidden" name="itemId" value={item.id} />
      <input type="hidden" name="dropped" value={item.dropped ? "true" : "false"} />
      <div className="flex items-center gap-2">
        <Input name="brief" defaultValue={item.brief ?? ""} maxLength={300} aria-label={`Brief for the writer, ${name}`}
          placeholder="Brief for the writer (optional)" className="h-8 min-w-0 flex-1 text-xs" />
        <SubmitButton size="sm" variant="outline" pendingText="…" aria-label={`Save the brief, ${name}`}>Save</SubmitButton>
      </div>
      <Status state={state} />
    </form>
  );
}
