"use client";
import { useActionState, useState } from "react";
import { parseHashtagInput } from "@academy/shared/brand";
import { checkReelCaption, REEL_LIMITS } from "@academy/shared/video";
import { SubmitButton } from "@/components/submit-button";
import { FieldError, Input, Label, NativeSelect, Textarea } from "@/components/ui/input";
import { idleState, type ActionState } from "@/lib/action-state";
import type { ContentVideo, VideoSettings, VideoStatus } from "@/lib/database.types";
import { VOICES } from "@/lib/validation/video";
import { decideVideo, makeVideo, saveVideoSettings, updateVideo } from "./actions";

function Status({ state }: { state: ActionState }) {
  if (state.status === "ok") return <p className="text-xs text-muted-foreground">{state.message}</p>;
  if (state.status === "error") return <p className="text-xs text-destructive">{state.message}</p>;
  return null;
}

/** "Make video" on a picked story in the story list. */
export function MakeVideoButton({ storyId }: { storyId: string }) {
  const [state, formAction] = useActionState(makeVideo, idleState);
  return (
    <form action={formAction} className="flex flex-col items-end gap-1">
      <input type="hidden" name="storyId" value={storyId} />
      <SubmitButton size="sm" variant="outline" pendingText="…">Make video</SubmitButton>
      <Status state={state} />
    </form>
  );
}

type Act = { action: "approve" | "unapprove" | "reject" | "remake"; label: string; variant: "default" | "outline" | "destructive" };

const ACTIONS: Record<VideoStatus, Act[]> = {
  queued: [{ action: "reject", label: "Cancel", variant: "outline" }],
  rendering: [],
  review: [
    { action: "approve", label: "Approve", variant: "default" },
    { action: "remake", label: "Make again", variant: "outline" },
    { action: "reject", label: "Reject", variant: "outline" },
  ],
  approved: [
    { action: "unapprove", label: "Move back to review", variant: "outline" },
    { action: "reject", label: "Reject", variant: "outline" },
  ],
  publishing: [],
  published: [],
  rejected: [
    { action: "approve", label: "Approve", variant: "outline" },
    { action: "remake", label: "Make again", variant: "outline" },
  ],
  failed: [
    { action: "approve", label: "Try posting again", variant: "default" },
    { action: "remake", label: "Make again", variant: "outline" },
    { action: "reject", label: "Reject", variant: "outline" },
  ],
};

export function DecideVideoButtons({ video, nextSlot }: { video: ContentVideo; nextSlot: string }) {
  const [state, formAction] = useActionState(decideVideo, idleState);
  const [note, setNote] = useState("");
  const [when, setWhen] = useState("");
  // A failed render has no file: it can only be made again or rejected.
  const acts = ACTIONS[video.status].filter((a) => a.action !== "approve" || video.video_path);
  if (acts.length === 0) return null;
  const canApprove = acts.some((a) => a.action === "approve");
  const canRemake = acts.some((a) => a.action === "remake");
  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex flex-wrap justify-end gap-2">
        {acts.map((a) => (
          <form key={a.action} action={formAction}>
            <input type="hidden" name="videoId" value={video.id} />
            <input type="hidden" name="action" value={a.action} />
            {(a.action === "remake" || a.action === "reject") && <input type="hidden" name="note" value={note} />}
            {a.action === "approve" && <input type="hidden" name="when" value={when} />}
            <SubmitButton size="sm" variant={a.variant} pendingText="…">{a.label}</SubmitButton>
          </form>
        ))}
      </div>
      {canApprove && (
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          Post at (IST)
          <Input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} className="h-8 w-48 text-xs" aria-label="Post at, India time" />
        </label>
      )}
      {canApprove && !when && <p className="text-xs text-muted-foreground">Empty: the next free slot, {nextSlot}</p>}
      {canRemake && (
        <Input
          aria-label="Note for the next version (optional)" placeholder="Note, e.g. calmer voice (optional)"
          value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} className="h-8 w-64 text-xs"
        />
      )}
      <Status state={state} />
    </div>
  );
}

export function EditCaptionForm({ video, bannedWords }: { video: ContentVideo; bannedWords: string[] }) {
  const [state, formAction] = useActionState(updateVideo, idleState);
  const [caption, setCaption] = useState(video.caption ?? "");
  const [tags, setTags] = useState(video.hashtags.map((t) => `#${t}`).join(" "));
  const errors = state.status === "error" ? state.fieldErrors : undefined;
  const problems = checkReelCaption(caption, parseHashtagInput(tags), bannedWords);
  const id = (f: string) => `${f}-${video.id}`;
  return (
    <form action={formAction} className="grid gap-2">
      <input type="hidden" name="videoId" value={video.id} />
      <div className="grid gap-1">
        <Label htmlFor={id("caption")}>Instagram caption</Label>
        <Textarea id={id("caption")} name="caption" rows={9} value={caption} onChange={(e) => setCaption(e.target.value)}
          maxLength={REEL_LIMITS.caption} aria-invalid={!!errors?.caption} />
        <p className={problems.length ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>
          {caption.length} of {REEL_LIMITS.caption} characters. This is the whole caption, hashtags included.
          {problems.length ? ` ${problems.map((p) => p.message).join(". ")}.` : ""}
        </p>
        <FieldError errors={errors?.caption} />
      </div>
      <div className="grid gap-1">
        <Label htmlFor={id("hashtags")}>Hashtags kept with the video (up to {REEL_LIMITS.hashtags})</Label>
        <Input id={id("hashtags")} name="hashtags" value={tags} onChange={(e) => setTags(e.target.value)} aria-invalid={!!errors?.hashtags} />
        <FieldError errors={errors?.hashtags} />
      </div>
      <div className="flex items-center gap-3">
        <SubmitButton size="sm" variant="outline" pendingText="Saving…">Save caption</SubmitButton>
        {state.status === "ok" && <Status state={state} />}
        {state.status === "error" && !errors && <Status state={state} />}
      </div>
    </form>
  );
}

export function VideoSettingsForm({ settings }: { settings: VideoSettings }) {
  const [state, formAction] = useActionState(saveVideoSettings, idleState);
  const e = state.status === "error" ? state.fieldErrors : undefined;
  return (
    <form action={formAction} className="grid gap-3 text-sm">
      <label className="flex items-start gap-2">
        <input type="checkbox" name="autoRender" defaultChecked={settings.auto_render} className="mt-1" />
        <span>
          <span className="font-medium">Make videos from picked stories automatically.</span>{" "}
          <span className="text-muted-foreground">Off: only stories you press Make video on become videos.</span>
        </span>
      </label>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="grid gap-1">
          <Label htmlFor="perDay">Videos a day (at most)</Label>
          <Input id="perDay" name="perDay" type="number" min={1} max={6} defaultValue={settings.per_day} />
          <FieldError errors={e?.perDay} />
        </div>
        <div className="grid gap-1">
          <Label htmlFor="slots">Posting times, IST</Label>
          <Input id="slots" name="slots" defaultValue={settings.slots.map((t) => t.slice(0, 5)).join(", ")} />
          <FieldError errors={e?.slots} />
        </div>
        <div className="grid gap-1">
          <Label htmlFor="speed">Voice speed</Label>
          <Input id="speed" name="speed" type="number" step={0.05} min={0.8} max={1.3} defaultValue={settings.speed} />
          <FieldError errors={e?.speed} />
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1">
          <Label htmlFor="voice">Voice (English)</Label>
          <NativeSelect id="voice" name="voice" defaultValue={settings.voice}>
            {VOICES.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
          </NativeSelect>
          <FieldError errors={e?.voice} />
        </div>
        <div className="grid gap-1">
          <Label htmlFor="hashtags">Hashtags for new videos</Label>
          <Input id="hashtags" name="hashtags" defaultValue={settings.hashtags.map((t) => `#${t}`).join(" ")} />
          <FieldError errors={e?.hashtags} />
        </div>
      </div>
      <div className="grid gap-1">
        <Label htmlFor="cta">Call to action (said at the end and shown on the last card)</Label>
        <Input id="cta" name="cta" defaultValue={settings.cta} maxLength={120} />
        <FieldError errors={e?.cta} />
      </div>
      <label className="flex items-start gap-2">
        <input type="checkbox" name="instagramEnabled" defaultChecked={settings.instagram_enabled} className="mt-1" />
        <span>
          <span className="font-medium">Post approved videos to Instagram as Reels.</span>{" "}
          <span className="text-muted-foreground">Needs the Instagram connection from the setup guide. Off: approved videos wait.</span>
        </span>
      </label>
      <div className="flex items-center gap-3">
        <SubmitButton size="sm" pendingText="Saving…">Save settings</SubmitButton>
        <Status state={state} />
      </div>
    </form>
  );
}
