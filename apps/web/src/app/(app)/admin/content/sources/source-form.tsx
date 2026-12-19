"use client";
import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { FieldError, Input, NativeSelect } from "@/components/ui/input";
import { idleState } from "@/lib/action-state";
import type { ContentSource } from "@/lib/database.types";
import { saveSource } from "../actions";

/** One form for both adding (no source) and editing a row. */
export function SourceForm({ source }: { source?: ContentSource }) {
  const [state, formAction] = useActionState(saveSource, idleState);
  const errors = state.status === "error" ? state.fieldErrors : undefined;
  return (
    <form action={formAction} className="grid gap-2 sm:grid-cols-[1fr_2fr_auto_auto_auto_auto] sm:items-start">
      {source && <input type="hidden" name="id" value={source.id} />}
      <div><Input name="name" aria-label="Name" placeholder="Name" defaultValue={source?.name} required maxLength={80} /><FieldError errors={errors?.name} /></div>
      <div><Input name="url" aria-label="Feed link" placeholder="https://…/feed.xml" defaultValue={source?.url} required type="url" /><FieldError errors={errors?.url} /></div>
      <NativeSelect name="kind" aria-label="Kind" defaultValue={source?.kind ?? "rss"} className="w-24">
        <option value="rss">RSS</option>
        <option value="hn">HN API</option>
      </NativeSelect>
      <NativeSelect name="weight" aria-label="Weight" defaultValue={String(source?.weight ?? 5)} className="w-20">
        {Array.from({ length: 10 }, (_, i) => i + 1).map((w) => <option key={w} value={w}>{w}</option>)}
      </NativeSelect>
      <NativeSelect name="enabled" aria-label="On or off" defaultValue={String(source?.enabled ?? true)} className="w-20">
        <option value="true">On</option>
        <option value="false">Off</option>
      </NativeSelect>
      <div className="flex flex-col gap-1">
        <SubmitButton size="sm" variant={source ? "outline" : "default"} pendingText="…">{source ? "Save" : "Add"}</SubmitButton>
        {state.status === "error" && !errors && <p className="text-xs text-destructive">{state.message}</p>}
        {state.status === "ok" && <p className="text-xs text-muted-foreground">{state.message}</p>}
      </div>
    </form>
  );
}
