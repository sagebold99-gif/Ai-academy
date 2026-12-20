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

/** Keep or drop one slot, with an optional brief for the writer. */
export function PlanItemForm({ item }: { item: PlanItem }) {
  const [state, formAction] = useActionState(updatePlanItem, idleState);
  return (
    <form action={formAction} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="itemId" value={item.id} />
      <label className="flex items-center gap-1 text-xs">
        <input type="checkbox" name="dropped" defaultChecked={item.dropped} />
        Skip
      </label>
      {item.channel !== "video" && (
        <Input name="brief" defaultValue={item.brief ?? ""} maxLength={300} placeholder="Brief for the writer (optional)" className="h-8 min-w-56 flex-1 text-xs" />
      )}
      <SubmitButton size="sm" variant="outline" pendingText="…">Save</SubmitButton>
      <Status state={state} />
    </form>
  );
}
