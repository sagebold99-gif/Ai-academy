"use client";
import { useActionState, useState } from "react";
import { checkPost, composePost, LIMITS, parseHashtagInput } from "@academy/shared/brand";
import { SubmitButton } from "@/components/submit-button";
import { FieldError, Input, Label, Textarea } from "@/components/ui/input";
import { idleState } from "@/lib/action-state";
import type { BrandPost, BrandPostStatus } from "@/lib/database.types";
import { decidePost, updatePost } from "./actions";

type Act = { action: "approve" | "unapprove" | "reject" | "redraft"; label: string; variant: "default" | "outline" | "destructive" };

const ACTIONS: Record<BrandPostStatus, Act[]> = {
  review: [
    { action: "approve", label: "Approve", variant: "default" },
    { action: "redraft", label: "Write another", variant: "outline" },
    { action: "reject", label: "Reject", variant: "outline" },
  ],
  redraft: [{ action: "reject", label: "Reject", variant: "outline" }],
  approved: [
    { action: "unapprove", label: "Move back to review", variant: "outline" },
    { action: "reject", label: "Reject", variant: "outline" },
  ],
  publishing: [],
  published: [],
  rejected: [
    { action: "approve", label: "Approve", variant: "outline" },
    { action: "redraft", label: "Write another", variant: "outline" },
  ],
  failed: [
    { action: "approve", label: "Try again", variant: "default" },
    { action: "redraft", label: "Write another", variant: "outline" },
    { action: "reject", label: "Reject", variant: "outline" },
  ],
};

export function DecideButtons({ postId, status }: { postId: string; status: BrandPostStatus }) {
  const [state, formAction] = useActionState(decidePost, idleState);
  const [note, setNote] = useState("");
  const acts = ACTIONS[status];
  if (acts.length === 0) return null;
  const canRedraft = acts.some((a) => a.action === "redraft");
  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex flex-wrap justify-end gap-2">
        {acts.map((a) => (
          <form key={a.action} action={formAction}>
            <input type="hidden" name="postId" value={postId} />
            <input type="hidden" name="action" value={a.action} />
            {a.action === "redraft" && <input type="hidden" name="note" value={note} />}
            <SubmitButton size="sm" variant={a.variant} pendingText="…">{a.label}</SubmitButton>
          </form>
        ))}
      </div>
      {canRedraft && (
        <Input
          aria-label="Note for the rewrite (optional)" placeholder="Note for a rewrite, e.g. shorter (optional)"
          value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} className="h-8 w-64 text-xs"
        />
      )}
      {state.status === "error" && <p className="text-xs text-destructive">{state.message}</p>}
      {state.status === "ok" && <p className="text-xs text-muted-foreground">{state.message}</p>}
    </div>
  );
}

export function EditPostForm({ post }: { post: BrandPost }) {
  const [state, formAction] = useActionState(updatePost, idleState);
  const [body, setBody] = useState(post.body);
  const [tags, setTags] = useState(post.hashtags.map((t) => `#${t}`).join(" "));
  const errors = state.status === "error" ? state.fieldErrors : undefined;
  const hashtags = parseHashtagInput(tags);
  const total = composePost(post.platform, body, hashtags).length;
  const problems = checkPost(post.platform, { body, hashtags });
  const id = (f: string) => `${f}-${post.id}`;
  return (
    <form action={formAction} className="grid gap-2">
      <input type="hidden" name="postId" value={post.id} />
      <div className="grid gap-1">
        <Label htmlFor={id("body")}>Text</Label>
        <Textarea id={id("body")} name="body" rows={8} value={body} onChange={(e) => setBody(e.target.value)}
          maxLength={LIMITS.body} aria-invalid={!!errors?.body} />
        <p className={problems.length ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>
          {total} of {LIMITS[post.platform].total} characters with hashtags
          {post.platform === "instagram" ? ". Links are removed, because Instagram doesn't make them clickable." : "."}
          {problems.length ? ` ${problems.map((p) => p.message).join(". ")}.` : ""}
        </p>
        <FieldError errors={errors?.body} />
      </div>
      <div className="grid gap-1">
        <Label htmlFor={id("hashtags")}>Hashtags (up to {LIMITS[post.platform].hashtags})</Label>
        <Input id={id("hashtags")} name="hashtags" value={tags} onChange={(e) => setTags(e.target.value)} aria-invalid={!!errors?.hashtags} />
        <FieldError errors={errors?.hashtags} />
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="grid gap-1">
          <Label htmlFor={id("headline")}>Image headline</Label>
          <Input id={id("headline")} name="headline" defaultValue={post.image_headline ?? ""} maxLength={LIMITS.headline} />
        </div>
        <div className="grid gap-1">
          <Label htmlFor={id("subline")}>Image second line</Label>
          <Input id={id("subline")} name="subline" defaultValue={post.image_subline ?? ""} maxLength={LIMITS.subline} />
        </div>
      </div>
      <div className="flex items-center gap-3">
        <SubmitButton size="sm" variant="outline" pendingText="Saving…">Save changes</SubmitButton>
        {state.status === "ok" && <p className="text-xs text-muted-foreground">{state.message}. The image updates when the page refreshes.</p>}
        {state.status === "error" && !errors && <p className="text-xs text-destructive">{state.message}</p>}
      </div>
    </form>
  );
}
