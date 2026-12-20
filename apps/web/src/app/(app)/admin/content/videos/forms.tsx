"use client";
import { useActionState, useState } from "react";
import { parseHashtagInput } from "@academy/shared/brand";
import { checkReelCaption, checkYoutubeText, REEL_LIMITS, YOUTUBE_LIMITS } from "@academy/shared/video";
import { SubmitButton } from "@/components/submit-button";
import { FieldError, Input, Label, NativeSelect, Textarea } from "@/components/ui/input";
import { idleState, type ActionState } from "@/lib/action-state";
import type { ContentVideo, ReelsTrial, VideoSettings, VideoStatus, YoutubeInfo } from "@/lib/database.types";
import { REELS_TRIAL, VOICES, YOUTUBE_CATEGORIES, YOUTUBE_PRIVACY } from "@/lib/validation/video";
import {
  decideVideo,
  makeVideo,
  retryYoutube,
  saveNewsSettings,
  saveReelsTrial,
  saveVideoSettings,
  saveYoutubeSettings,
  updateVideo,
  updateYoutube,
} from "./actions";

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

// ---------------------------------------------------------------------------
// Stage C3: YouTube Shorts
// ---------------------------------------------------------------------------
export function EditYoutubeForm({ videoId, yt, bannedWords }: { videoId: string; yt: YoutubeInfo; bannedWords: string[] }) {
  const [state, formAction] = useActionState(updateYoutube, idleState);
  const [title, setTitle] = useState(yt.youtube_title ?? "");
  const [description, setDescription] = useState(yt.youtube_description ?? "");
  const errors = state.status === "error" ? state.fieldErrors : undefined;
  const problems = checkYoutubeText(title, description, bannedWords);
  const id = (f: string) => `yt-${f}-${videoId}`;
  return (
    <form action={formAction} className="grid gap-2">
      <input type="hidden" name="videoId" value={videoId} />
      <div className="grid gap-1">
        <Label htmlFor={id("title")}>YouTube title</Label>
        <Input id={id("title")} name="title" value={title} onChange={(e) => setTitle(e.target.value)}
          maxLength={YOUTUBE_LIMITS.title} aria-invalid={!!errors?.title} />
        <FieldError errors={errors?.title} />
      </div>
      <div className="grid gap-1">
        <Label htmlFor={id("description")}>YouTube description</Label>
        <Textarea id={id("description")} name="description" rows={7} value={description}
          onChange={(e) => setDescription(e.target.value)} maxLength={YOUTUBE_LIMITS.description} aria-invalid={!!errors?.description} />
        <p className={problems.length ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>
          Title {title.length} of {YOUTUBE_LIMITS.title}, description {description.length} of {YOUTUBE_LIMITS.description} characters.
          Links in the description are clickable on YouTube.
          {problems.length ? ` ${problems.map((p) => p.message).join(". ")}.` : ""}
        </p>
        <FieldError errors={errors?.description} />
      </div>
      <div className="flex items-center gap-3">
        <SubmitButton size="sm" variant="outline" pendingText="Saving…">Save YouTube text</SubmitButton>
        {state.status === "ok" && <Status state={state} />}
        {state.status === "error" && !errors && <Status state={state} />}
      </div>
    </form>
  );
}

export function RetryYoutubeButton({ videoId }: { videoId: string }) {
  const [state, formAction] = useActionState(retryYoutube, idleState);
  return (
    <form action={formAction} className="flex items-center gap-2">
      <input type="hidden" name="videoId" value={videoId} />
      <SubmitButton size="sm" variant="outline" pendingText="…">Try YouTube again</SubmitButton>
      <Status state={state} />
    </form>
  );
}

export function YoutubeSettingsForm({ settings }: { settings: VideoSettings }) {
  const [state, formAction] = useActionState(saveYoutubeSettings, idleState);
  const e = state.status === "error" ? state.fieldErrors : undefined;
  return (
    <form action={formAction} className="grid gap-3 text-sm">
      <label className="flex items-start gap-2">
        <input type="checkbox" name="enabled" defaultChecked={settings.youtube_enabled} className="mt-1" />
        <span>
          <span className="font-medium">Upload approved videos to YouTube as Shorts, at the same time as Instagram.</span>{" "}
          <span className="text-muted-foreground">
            Needs the YouTube connection from the setup guide. Only videos due after you turn this on are sent.
          </span>
        </span>
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1">
          <Label htmlFor="yt-privacy">Who can see them</Label>
          <NativeSelect id="yt-privacy" name="privacy" defaultValue={settings.youtube_privacy}>
            {YOUTUBE_PRIVACY.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </NativeSelect>
          <FieldError errors={e?.privacy} />
        </div>
        <div className="grid gap-1">
          <Label htmlFor="yt-category">YouTube category</Label>
          <NativeSelect id="yt-category" name="category" defaultValue={settings.youtube_category}>
            {YOUTUBE_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </NativeSelect>
          <FieldError errors={e?.category} />
        </div>
      </div>
      <div className="grid gap-1">
        <Label htmlFor="yt-link">Link in descriptions (empty: the website from Brand and schedule)</Label>
        <Input id="yt-link" name="link" type="url" placeholder="https://" defaultValue={settings.youtube_link ?? ""} maxLength={300} />
        <p className="text-xs text-muted-foreground">Tracking tags (utm_source=youtube) are added so you can see visits from Shorts.</p>
        <FieldError errors={e?.link} />
      </div>
      <label className="flex items-start gap-2">
        <input type="checkbox" name="synthetic" defaultChecked={settings.youtube_synthetic} className="mt-1" />
        <span>
          <span className="font-medium">Tell YouTube the videos contain altered or synthetic content.</span>{" "}
          <span className="text-muted-foreground">
            YouTube asks for this when content looks realistic. The voice is AI-made, so it starts on; YouTube&apos;s
            help page on disclosing altered content says when it is needed.
          </span>
        </span>
      </label>
      <div className="flex items-center gap-3">
        <SubmitButton size="sm" pendingText="Saving…">Save YouTube settings</SubmitButton>
        <Status state={state} />
      </div>
    </form>
  );
}

// Stage C4: the public AI news page.
export function NewsSettingsForm({ enabled }: { enabled: boolean }) {
  const [state, formAction] = useActionState(saveNewsSettings, idleState);
  return (
    <form action={formAction} className="grid gap-3 text-sm">
      <label className="flex items-start gap-2">
        <input type="checkbox" name="enabled" defaultChecked={enabled} className="mt-1" />
        <span>
          <span className="font-medium">Show posted stories on the public AI news page (/news).</span>{" "}
          <span className="text-muted-foreground">
            Only stories whose video already went out publicly appear, with the summary, sources and video links. Off: the
            page says there is no news yet.
          </span>
        </span>
      </label>
      <div className="flex items-center gap-3">
        <SubmitButton size="sm" pendingText="Saving…">Save</SubmitButton>
        <Status state={state} />
      </div>
    </form>
  );
}

export function ReelsTrialForm({ mode }: { mode: ReelsTrial | null }) {
  const [state, formAction] = useActionState(saveReelsTrial, idleState);
  return (
    <form action={formAction} className="grid gap-2 text-sm">
      <Label htmlFor="reels-trial">Trial Reels (shown to people who don&apos;t follow you first)</Label>
      <NativeSelect id="reels-trial" name="mode" defaultValue={mode ?? ""}>
        {REELS_TRIAL.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
      </NativeSelect>
      <div className="flex items-center gap-3">
        <SubmitButton size="sm" variant="outline" pendingText="Saving…">Save</SubmitButton>
        <Status state={state} />
      </div>
    </form>
  );
}
