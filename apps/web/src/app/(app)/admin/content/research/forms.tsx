"use client";
import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { FieldError, Input, Label } from "@/components/ui/input";
import { idleState } from "@/lib/action-state";
import type { ResearchAdminView, ResearchTopic } from "@/lib/database.types";
import { saveResearchSettings, saveResearchTopic } from "./actions";

export function ResearchSettingsForm({ settings }: { settings: ResearchAdminView["settings"] }) {
  const [state, formAction] = useActionState(saveResearchSettings, idleState);
  const e = state.status === "error" ? state.fieldErrors : undefined;
  return (
    <form action={formAction} className="grid gap-3 text-sm">
      <label className="flex items-start gap-2">
        <input type="checkbox" name="enabled" defaultChecked={settings.enabled} className="mt-1" />
        <span>
          <span className="font-medium">Make research videos every day.</span>{" "}
          <span className="text-muted-foreground">
            Each morning the job picks the best new paper for the topic whose turn it is, writes the script and checks every
            number against the paper. The video then waits on the Videos page for your approval.
          </span>
        </span>
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1">
          <Label htmlFor="perDay">Research videos a day</Label>
          <Input id="perDay" name="perDay" type="number" min={1} max={3} defaultValue={settings.per_day} />
          <FieldError errors={e?.perDay} />
        </div>
        <div className="grid gap-1">
          <Label htmlFor="maxAgeDays">Papers at most this many days old</Label>
          <Input id="maxAgeDays" name="maxAgeDays" type="number" min={2} max={30} defaultValue={settings.max_age_days} />
          <FieldError errors={e?.maxAgeDays} />
        </div>
      </div>
      <div className="flex items-center gap-3">
        <SubmitButton size="sm" pendingText="Saving…">Save</SubmitButton>
        {state.status === "error" && !e && <p className="text-xs text-destructive">{state.message}</p>}
        {state.status === "ok" && <p className="text-xs text-muted-foreground">{state.message}</p>}
      </div>
    </form>
  );
}

/** One form for adding (no topic) and editing a topic. */
export function ResearchTopicForm({ topic }: { topic?: ResearchTopic }) {
  const [state, formAction] = useActionState(saveResearchTopic, idleState);
  const e = state.status === "error" ? state.fieldErrors : undefined;
  return (
    <form action={formAction} className="grid gap-2 text-sm">
      <div className="grid gap-2 sm:grid-cols-[10rem_1fr]">
        <div className="grid gap-1">
          <Label htmlFor={`id-${topic?.id ?? "new"}`}>Id</Label>
          {topic ? <input type="hidden" name="id" value={topic.id} /> : null}
          <Input id={`id-${topic?.id ?? "new"}`} name={topic ? undefined : "id"} defaultValue={topic?.id} disabled={Boolean(topic)}
            placeholder="quantum" maxLength={31} />
          <FieldError errors={e?.id} />
        </div>
        <div className="grid gap-1">
          <Label htmlFor={`label-${topic?.id ?? "new"}`}>Name learners see</Label>
          <Input id={`label-${topic?.id ?? "new"}`} name="label" defaultValue={topic?.label} maxLength={40} required />
          <FieldError errors={e?.label} />
        </div>
      </div>
      <div className="grid gap-1">
        <Label htmlFor={`cat-${topic?.id ?? "new"}`}>arXiv categories (spaces or commas)</Label>
        <Input id={`cat-${topic?.id ?? "new"}`} name="categories" defaultValue={topic?.categories.join(", ")} placeholder="cs.CL, cs.LG" required />
        <FieldError errors={e?.categories} />
      </div>
      <div className="grid gap-1">
        <Label htmlFor={`kw-${topic?.id ?? "new"}`}>Keywords in the abstract (commas)</Label>
        <Input id={`kw-${topic?.id ?? "new"}`} name="keywords" defaultValue={topic?.keywords.join(", ")} placeholder="agent, tool use" required />
        <FieldError errors={e?.keywords} />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2">
          <input type="checkbox" name="enabled" defaultChecked={topic?.enabled ?? true} /> On
        </label>
        <SubmitButton size="sm" variant={topic ? "outline" : "default"} pendingText="…">{topic ? "Save" : "Add topic"}</SubmitButton>
        {state.status === "error" && !e && <p className="text-xs text-destructive">{state.message}</p>}
        {state.status === "ok" && <p className="text-xs text-muted-foreground">{state.message}</p>}
      </div>
    </form>
  );
}
