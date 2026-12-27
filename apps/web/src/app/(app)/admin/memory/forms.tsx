"use client";
import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { FieldError, Input, Label, NativeSelect, Textarea } from "@/components/ui/input";
import { idleState, type ActionState } from "@/lib/action-state";
import { deleteMemory, saveMemory } from "./actions";

function Status({ state }: { state: ActionState }) {
  if (state.status === "ok") return <p className="text-xs text-muted-foreground">{state.message}</p>;
  if (state.status === "error") return <p className="text-xs text-destructive">{state.message}</p>;
  return null;
}

export function SaveMemoryForm({ scopes, scope, noteKey, text }: { scopes: { value: string; label: string }[]; scope?: string; noteKey?: string; text?: string }) {
  const [state, formAction] = useActionState(saveMemory, idleState);
  const errors = state.status === "error" ? state.fieldErrors : undefined;
  return (
    <form action={formAction} className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <Label>Who uses it</Label>
          <NativeSelect name="scope" defaultValue={scope ?? "dept:student-success"}>
            {scopes.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </NativeSelect>
          <FieldError errors={errors?.scope} />
        </div>
        <div className="flex flex-col gap-1">
          <Label>Name</Label>
          <Input name="key" defaultValue={noteKey ?? ""} placeholder="help.video-not-loading" maxLength={80} />
          <FieldError errors={errors?.key} />
        </div>
      </div>
      <div className="flex flex-col gap-1">
        <Label>What the agents should know</Label>
        <Textarea name="text" defaultValue={text ?? ""} rows={4} maxLength={2000} />
        <FieldError errors={errors?.text} />
      </div>
      <div className="flex items-center gap-3">
        <SubmitButton size="sm" pendingText="Saving…">Save</SubmitButton>
        <Status state={state} />
      </div>
    </form>
  );
}

export function DeleteMemoryForm({ scope, noteKey, title }: { scope: string; noteKey: string; title: string }) {
  const [state, formAction] = useActionState(deleteMemory, idleState);
  return (
    <form action={formAction} className="flex items-center gap-2">
      <input type="hidden" name="scope" value={scope} />
      <input type="hidden" name="key" value={noteKey} />
      <SubmitButton size="sm" variant="outline" pendingText="…" aria-label={`Delete ${title}`}>Delete</SubmitButton>
      <Status state={state} />
    </form>
  );
}
