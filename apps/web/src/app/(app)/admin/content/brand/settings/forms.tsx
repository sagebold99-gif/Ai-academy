"use client";
import { useActionState } from "react";
import { BRAND_FACT_KINDS, FACT_LABEL } from "@academy/shared/brand";
import { SubmitButton } from "@/components/submit-button";
import { FieldError, Input, Label, NativeSelect, Textarea } from "@/components/ui/input";
import { idleState, type ActionState } from "@/lib/action-state";
import type { BrandChannel, BrandFact, BrandProfileRow } from "@/lib/database.types";
import { saveChannel, saveFact, saveProfile } from "../actions";

function Status({ state }: { state: ActionState }) {
  if (state.status === "ok") return <p className="text-xs text-muted-foreground">{state.message}</p>;
  if (state.status === "error") return <p className="text-xs text-destructive">{state.message}</p>;
  return null;
}

function Field({ id, label, hint, errors, children }: { id: string; label: string; hint?: string; errors?: string[]; children: React.ReactNode }) {
  return (
    <div className="grid gap-1">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      <FieldError errors={errors} />
    </div>
  );
}

export function ProfileForm({ profile }: { profile: BrandProfileRow }) {
  const [state, formAction] = useActionState(saveProfile, idleState);
  const e = state.status === "error" ? state.fieldErrors : undefined;
  return (
    <form action={formAction} className="grid gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="academyName" label="Academy name" errors={e?.academyName}>
          <Input id="academyName" name="academyName" defaultValue={profile.academy_name} required maxLength={80} />
        </Field>
        <Field id="tagline" label="Tagline" errors={e?.tagline}>
          <Input id="tagline" name="tagline" defaultValue={profile.tagline ?? ""} maxLength={160} />
        </Field>
      </div>
      <Field id="audience" label="Who the posts are for" errors={e?.audience}>
        <Textarea id="audience" name="audience" defaultValue={profile.audience} rows={2} className="min-h-0" required />
      </Field>
      <Field id="voice" label="Voice and tone" errors={e?.voice}>
        <Textarea id="voice" name="voice" defaultValue={profile.voice} rows={2} className="min-h-0" required />
      </Field>
      <Field id="keyMessages" label="Key messages, one per line (up to 10)" errors={e?.keyMessages}
        hint="Things that are true about the academy and worth repeating, like live classes or project-based learning.">
        <Textarea id="keyMessages" name="keyMessages" defaultValue={profile.key_messages.join("\n")} rows={4} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="websiteUrl" label="Website" hint="Added to LinkedIn posts and printed on the image." errors={e?.websiteUrl}>
          <Input id="websiteUrl" name="websiteUrl" type="url" defaultValue={profile.website_url ?? ""} placeholder="https://" />
        </Field>
        <Field id="brandColor" label="Brand colour" errors={e?.brandColor}>
          <Input id="brandColor" name="brandColor" defaultValue={profile.brand_color} pattern="#[0-9A-Fa-f]{6}" required />
        </Field>
        <Field id="linkedinHashtags" label="LinkedIn hashtags (up to 5)" errors={e?.linkedinHashtags}>
          <Input id="linkedinHashtags" name="linkedinHashtags" defaultValue={profile.linkedin_hashtags.map((t) => `#${t}`).join(" ")} />
        </Field>
        <Field id="instagramHashtags" label="Instagram hashtags (up to 10)" errors={e?.instagramHashtags}>
          <Input id="instagramHashtags" name="instagramHashtags" defaultValue={profile.instagram_hashtags.map((t) => `#${t}`).join(" ")} />
        </Field>
      </div>
      <Field id="bannedWords" label="Words and phrases to never use" hint="Separate with commas or new lines. Drafts that use them are thrown away."
        errors={e?.bannedWords}>
        <Textarea id="bannedWords" name="bannedWords" defaultValue={profile.banned_words.join(", ")} rows={2} className="min-h-0" />
      </Field>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="autoApprove" defaultChecked={profile.auto_approve} className="mt-1" />
        <span>
          <span className="font-medium">Auto-approve drafts.</span>{" "}
          <span className="text-muted-foreground">Drafts are posted at their time without your review. Leave this off unless you trust the drafts.</span>
        </span>
      </label>
      <div className="flex items-center gap-3">
        <SubmitButton size="sm" pendingText="Saving…">Save brand</SubmitButton>
        <Status state={state} />
      </div>
    </form>
  );
}

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function ChannelForm({ channel }: { channel: BrandChannel }) {
  const [state, formAction] = useActionState(saveChannel, idleState);
  const e = state.status === "error" ? state.fieldErrors : undefined;
  const p = channel.platform;
  return (
    <form action={formAction} className="grid gap-3">
      <input type="hidden" name="platform" value={p} />
      <label className="flex items-center gap-2 text-sm font-medium">
        <input type="checkbox" name="enabled" defaultChecked={channel.enabled} /> Write and post for this network
      </label>
      <fieldset className="grid gap-1">
        <legend className="text-sm font-medium">Days</legend>
        <div className="flex flex-wrap gap-3 text-sm">
          {DAYS.map((d, i) => (
            <label key={d} className="flex items-center gap-1">
              <input type="checkbox" name={`day${i + 1}`} defaultChecked={channel.post_days.includes(i + 1)} /> {d}
            </label>
          ))}
        </div>
        <FieldError errors={e?.day1} />
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field id={`${p}-time`} label="Time (IST)" errors={e?.postTime}>
          <Input id={`${p}-time`} name="postTime" type="time" defaultValue={channel.post_time.slice(0, 5)} required />
        </Field>
        <Field id={`${p}-label`} label="Account name" hint="For your reference only." errors={e?.accountLabel}>
          <Input id={`${p}-label`} name="accountLabel" defaultValue={channel.account_label ?? ""} maxLength={100} />
        </Field>
        <Field id={`${p}-expires`} label="Access token ends on" hint="You get a warning here a week before." errors={e?.tokenExpiresOn}>
          <Input id={`${p}-expires`} name="tokenExpiresOn" type="date" defaultValue={channel.token_expires_on ?? ""} />
        </Field>
      </div>
      {p === "linkedin" ? (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="withImage" defaultChecked={channel.with_image} /> Attach the branded image
        </label>
      ) : (
        <input type="hidden" name="withImage" value="on" />
      )}
      <div className="flex items-center gap-3">
        <SubmitButton size="sm" variant="outline" pendingText="Saving…">Save schedule</SubmitButton>
        <Status state={state} />
      </div>
    </form>
  );
}

export function FactForm({ fact }: { fact?: BrandFact }) {
  const [state, formAction] = useActionState(saveFact, idleState);
  const e = state.status === "error" ? state.fieldErrors : undefined;
  const key = fact ? `f${fact.id}` : "new";
  return (
    <form action={formAction} className="grid gap-2">
      {fact && <input type="hidden" name="id" value={fact.id} />}
      <div className="grid gap-2 sm:grid-cols-[160px_1fr]">
        <NativeSelect name="kind" aria-label="Kind" defaultValue={fact?.kind ?? "course"}>
          {BRAND_FACT_KINDS.map((k) => <option key={k} value={k}>{FACT_LABEL[k]}</option>)}
        </NativeSelect>
        <div>
          <Input name="title" aria-label="Title" placeholder="Title, e.g. Generative AI bootcamp" defaultValue={fact?.title} required maxLength={120} />
          <FieldError errors={e?.title} />
        </div>
      </div>
      <div>
        <Textarea name="body" aria-label="Details" rows={3} required maxLength={1000} defaultValue={fact?.body}
          placeholder="The facts the agents may use: what it is, who it's for, dates, price. They won't add anything." />
        <FieldError errors={e?.body} />
      </div>
      <div className="grid gap-2 sm:grid-cols-[1fr_160px_120px_auto] sm:items-start">
        <div>
          <Input name="linkUrl" aria-label="Link" type="url" placeholder="Link (optional), https://…" defaultValue={fact?.link_url ?? ""} />
          <FieldError errors={e?.linkUrl} />
        </div>
        <div>
          <Input name="useUntil" aria-label="Use until" type="date" defaultValue={fact?.use_until ?? ""} id={`${key}-until`} />
          <FieldError errors={e?.useUntil} />
        </div>
        <NativeSelect name="active" aria-label="On or off" defaultValue={String(fact?.active ?? true)}>
          <option value="true">In use</option>
          <option value="false">Paused</option>
        </NativeSelect>
        <div className="flex flex-col gap-1">
          <SubmitButton size="sm" variant={fact ? "outline" : "default"} pendingText="…">{fact ? "Save" : "Add"}</SubmitButton>
          <Status state={state} />
        </div>
      </div>
    </form>
  );
}
