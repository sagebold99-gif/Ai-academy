"use client";
import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Input, Textarea } from "@/components/ui/input";
import { idleState, type ActionState } from "@/lib/action-state";
import type { FirstWeekEmail, LearnSettings, SuggestSettings } from "@/lib/database.types";
import {
  answerQuestion, closeQuestion, decideDraft, requestDraft, saveFirstWeek, saveLearnSettings, saveLiveReminders, saveSuggestCard, saveSuggestEmail,
} from "./actions";

function Status({ state }: { state: ActionState }) {
  if (state.status === "ok") return <p className="text-xs text-muted-foreground">{state.message}</p>;
  if (state.status === "error") return <p className="text-xs text-destructive">{state.message}</p>;
  return null;
}

function Toggle({ name, label, hint, on }: { name: string; label: string; hint: string; on: boolean }) {
  return (
    <label className="flex items-start gap-2 text-sm">
      <input type="checkbox" name={name} defaultChecked={on} className="mt-1" />
      <span>
        {label}
        <span className="block text-xs text-muted-foreground">{hint}</span>
      </span>
    </label>
  );
}

export function LearnSettingsForm({ settings }: { settings: LearnSettings }) {
  const [state, formAction] = useActionState(saveLearnSettings, idleState);
  return (
    <form action={formAction} className="flex flex-col gap-3">
      <Toggle name="tutorEnabled" on={settings.tutor_enabled} label="Show “Ask the tutor” on lessons"
        hint="Enrolled learners can ask up to 10 questions a day. The tutor answers from the course text." />
      <Toggle name="tutorAutoAnswer" on={settings.tutor_auto_answer} label="Send confident tutor answers without my review"
        hint="Off: every answer waits here for you. On: answers the tutor is sure of, and that cite a lesson, go straight out." />
      <Toggle name="nudgeInactive" on={settings.nudge_inactive} label="Remind learners who stopped for a week"
        hint="One email per course at most every 14 days, to learners quiet for 7 to 30 days." />
      <Toggle name="nudgeCertificate" on={settings.nudge_certificate} label="Congratulate learners on a new certificate"
        hint="One email with the link to their certificate." />
      <div className="flex items-center gap-3">
        <SubmitButton size="sm" pendingText="Saving…">Save</SubmitButton>
        <Status state={state} />
      </div>
    </form>
  );
}

export function LiveRemindersForm({ on }: { on: boolean }) {
  const [state, formAction] = useActionState(saveLiveReminders, idleState);
  return (
    <form action={formAction} className="flex flex-col gap-3">
      <Toggle name="liveReminders" on={on} label="Remind learners before live classes"
        hint="An email about a day before and about an hour before each scheduled class, to enrolled learners (cohort-only classes to the cohort). The email links the course page; it never carries the join link. Runs while Learner success is on in Agent team." />
      <div className="flex items-center gap-3">
        <SubmitButton size="sm" pendingText="Saving…">Save</SubmitButton>
        <Status state={state} />
      </div>
    </form>
  );
}

const FIRST_WEEK: Record<FirstWeekEmail["key"], { title: string; when: string }> = {
  first_start: { title: "Day 1: start the first lesson", when: "About a day after joining their first course, only if they haven't opened a lesson." },
  first_ask: { title: "Day 3: how to ask for help", when: "Three days after joining, while the tutor is on." },
  first_week: { title: "Day 7: their first week", when: "A week after joining, only if they finished a lesson and were active in the last six days." },
};

export function FirstWeekForm({ email }: { email: FirstWeekEmail }) {
  const [state, formAction] = useActionState(saveFirstWeek, idleState);
  const { title, when } = FIRST_WEEK[email.key];
  const id = `first-week-${email.key}`;
  return (
    <form action={formAction} className="flex flex-col gap-3 rounded-md border p-4">
      <input type="hidden" name="key" value={email.key} />
      <div>
        <h3 className="text-sm font-medium">{title}</h3>
        <p className="text-xs text-muted-foreground">
          {when} {email.enabled ? `On. Sent ${email.sent_30d} in 30 days.` : "Off."}
        </p>
      </div>
      <label htmlFor={`${id}-subject`} className="text-xs font-medium">Subject</label>
      <Input id={`${id}-subject`} name="subject" defaultValue={email.subject} maxLength={120} required />
      <label htmlFor={`${id}-body`} className="text-xs font-medium">Text</label>
      <Textarea id={`${id}-body`} name="body" defaultValue={email.body} rows={6} required />
      <p className="text-xs text-muted-foreground">
        “Hi” with their first name, a course button and the stop-reminders link are added. You can use {"{course}"}
        {email.key === "first_week" ? ", {done} and {total} (lessons)" : ""}.
      </p>
      <Toggle name="enabled" on={email.enabled} label="Send this email" hint="Saving it switched on approves exactly these words. Only the superadmin can." />
      <div className="flex items-center gap-3">
        <SubmitButton size="sm" pendingText="Saving…">Save</SubmitButton>
        <Status state={state} />
      </div>
    </form>
  );
}

export function SuggestCardForm({ on }: { on: boolean }) {
  const [state, formAction] = useActionState(saveSuggestCard, idleState);
  return (
    <form action={formAction} className="flex flex-col gap-3">
      <Toggle name="inApp" on={on} label="Show warm learners a next course on their dashboard"
        hint="One card with one paid course, the one they looked at most. They can press Not now to hide it for good, and tick a box to get suggestions by email." />
      <div className="flex items-center gap-3">
        <SubmitButton size="sm" pendingText="Saving…">Save</SubmitButton>
        <Status state={state} />
      </div>
    </form>
  );
}

export function SuggestEmailForm({ settings }: { settings: SuggestSettings }) {
  const [state, formAction] = useActionState(saveSuggestEmail, idleState);
  return (
    <form action={formAction} className="flex flex-col gap-3 rounded-md border p-4">
      <div>
        <h3 className="text-sm font-medium">Course suggestion email</h3>
        <p className="text-xs text-muted-foreground">
          One email per learner and course, at most one every 14 days, only to warm learners who ticked “Email me course suggestions”
          ({settings.opted_in} so far). {settings.email_on ? `On. Sent ${settings.sent_30d} in 30 days.` : "Off."}
        </p>
      </div>
      <label htmlFor="suggest-subject" className="text-xs font-medium">Subject</label>
      <Input id="suggest-subject" name="subject" defaultValue={settings.subject} maxLength={120} required />
      <label htmlFor="suggest-body" className="text-xs font-medium">Text</label>
      <Textarea id="suggest-body" name="body" defaultValue={settings.body} rows={6} required />
      <p className="text-xs text-muted-foreground">
        “Hi” with their first name, a button to the course page and the stop link are added. You can use {"{course}"} for the course&apos;s name.
        Leave out prices and discounts here: they change, and this text is sent as saved.
      </p>
      <Toggle name="enabled" on={settings.email_on} label="Send this email" hint="Saving it switched on approves exactly these words. Only the superadmin can." />
      <div className="flex items-center gap-3">
        <SubmitButton size="sm" pendingText="Saving…">Save</SubmitButton>
        <Status state={state} />
      </div>
    </form>
  );
}

export function RequestDraftForm({ lessonId, kind }: { lessonId: string; kind: "notes" | "quiz" }) {
  const [state, formAction] = useActionState(requestDraft, idleState);
  return (
    <form action={formAction} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="lessonId" value={lessonId} />
      <input type="hidden" name="kind" value={kind} />
      <Input name="brief" maxLength={500} placeholder="What to cover (optional)" className="h-8 min-w-48 flex-1 text-xs" />
      <SubmitButton size="sm" variant="outline" pendingText="…">{kind === "quiz" ? "Draft quiz questions" : "Draft notes"}</SubmitButton>
      <Status state={state} />
    </form>
  );
}

export function DecideDraftForm({ draftId }: { draftId: string }) {
  const [state, formAction] = useActionState(decideDraft, idleState);
  return (
    <form action={formAction} className="flex flex-col gap-2">
      <input type="hidden" name="draftId" value={draftId} />
      <Input name="note" maxLength={300} placeholder="What to change (for Redo)" className="h-8 text-xs" />
      <div className="flex flex-wrap gap-2">
        <SubmitButton size="sm" name="action" value="accept" pendingText="…">Accept into the lesson</SubmitButton>
        <SubmitButton size="sm" variant="outline" name="action" value="redo" pendingText="…">Redo with my note</SubmitButton>
        <SubmitButton size="sm" variant="outline" name="action" value="reject" pendingText="…">Reject</SubmitButton>
      </div>
      <Status state={state} />
    </form>
  );
}

export function AnswerQuestionForm({ questionId, draft }: { questionId: string; draft: string | null }) {
  const [state, formAction] = useActionState(answerQuestion, idleState);
  const [closeState, closeAction] = useActionState(closeQuestion, idleState);
  return (
    <div className="flex flex-col gap-2">
      <form action={formAction} className="flex flex-col gap-2">
        <input type="hidden" name="questionId" value={questionId} />
        <Textarea name="answer" defaultValue={draft ?? ""} maxLength={4000} rows={5} className="text-sm" />
        <div className="flex items-center gap-2">
          <SubmitButton size="sm" pendingText="Sending…">Send to the learner</SubmitButton>
          <Status state={state} />
        </div>
      </form>
      <form action={closeAction} className="flex items-center gap-2">
        <input type="hidden" name="questionId" value={questionId} />
        <SubmitButton size="sm" variant="ghost" pendingText="…">Close without answering</SubmitButton>
        <Status state={closeState} />
      </form>
    </div>
  );
}
