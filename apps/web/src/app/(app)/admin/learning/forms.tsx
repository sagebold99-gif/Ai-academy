"use client";
import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Input, Textarea } from "@/components/ui/input";
import { idleState, type ActionState } from "@/lib/action-state";
import type { LearnSettings } from "@/lib/database.types";
import { answerQuestion, closeQuestion, decideDraft, requestDraft, saveLearnSettings, saveLiveReminders } from "./actions";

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
