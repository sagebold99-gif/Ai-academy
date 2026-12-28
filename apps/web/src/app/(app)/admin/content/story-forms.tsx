"use client";
import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { FieldError, Input, Label, Textarea } from "@/components/ui/input";
import { idleState } from "@/lib/action-state";
import type { ContentStoryStatus } from "@/lib/database.types";
import { addStory, setStoryStatus, takeOffSite } from "./actions";

const NEXT: Record<ContentStoryStatus, { to: ContentStoryStatus; label: string; variant: "default" | "outline" | "destructive" }[]> = {
  candidate: [{ to: "picked", label: "Pick", variant: "default" }, { to: "dropped", label: "Drop", variant: "outline" }],
  picked: [{ to: "dropped", label: "Drop", variant: "outline" }],
  dropped: [{ to: "candidate", label: "Restore", variant: "outline" }],
};

export function StoryStatusButtons({ storyId, status }: { storyId: string; status: ContentStoryStatus }) {
  const [state, formAction] = useActionState(setStoryStatus, idleState);
  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex gap-2">
        {NEXT[status].map((n) => (
          <form key={n.to} action={formAction}>
            <input type="hidden" name="storyId" value={storyId} />
            <input type="hidden" name="status" value={n.to} />
            <SubmitButton size="sm" variant={n.variant} pendingText="…">{n.label}</SubmitButton>
          </form>
        ))}
      </div>
      {state.status === "error" && <p className="text-xs text-destructive">{state.message}</p>}
    </div>
  );
}

export function TakeOffSiteButton({ storyId, title }: { storyId: string; title: string }) {
  const [state, formAction] = useActionState(takeOffSite, idleState);
  return (
    <form action={formAction} className="flex shrink-0 flex-col items-end gap-1">
      <input type="hidden" name="storyId" value={storyId} />
      <SubmitButton size="sm" variant="outline" pendingText="…" aria-label={`Take off the site: ${title}`}>Take off the site</SubmitButton>
      {state.status === "error" && <p className="text-xs text-destructive">{state.message}</p>}
    </form>
  );
}

export function AddStoryForm() {
  const [state, formAction] = useActionState(addStory, idleState);
  const errors = state.status === "error" ? state.fieldErrors : undefined;
  return (
    <form action={formAction} className="grid gap-3">
      <div className="grid gap-1">
        <Label htmlFor="story-title">Title</Label>
        <Input id="story-title" name="title" required maxLength={300} aria-invalid={!!errors?.title} />
        <FieldError errors={errors?.title} />
      </div>
      <div className="grid gap-1">
        <Label htmlFor="story-urls">Article links, one per line (up to 5)</Label>
        <Textarea id="story-urls" name="urls" required rows={3} aria-invalid={!!errors?.urls} />
        <FieldError errors={errors?.urls} />
      </div>
      <div className="flex items-center gap-3">
        <SubmitButton size="sm" pendingText="Adding…">Add story</SubmitButton>
        {state.status === "ok" && <p className="text-xs text-muted-foreground">{state.message}</p>}
        {state.status === "error" && !errors && <p className="text-xs text-destructive">{state.message}</p>}
      </div>
    </form>
  );
}
