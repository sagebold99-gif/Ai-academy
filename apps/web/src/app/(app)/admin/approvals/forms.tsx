"use client";
import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { FieldError, Input, Label, Textarea } from "@/components/ui/input";
import { idleState, type ActionState } from "@/lib/action-state";
import { decideTask, decideWaiting, setRoutineAnswers } from "./actions";

function Status({ state }: { state: ActionState }) {
  if (state.status === "ok") return <p className="text-xs text-muted-foreground">{state.message}</p>;
  if (state.status === "error") return <p className="text-xs text-destructive">{state.message}</p>;
  return null;
}

/** Approve (optionally after editing), reject or send back one outward task. Only the superadmin sees the buttons. */
export function DecideForm({ taskId, reply, subject, holding = false }: { taskId: number; reply: string; subject: string; holding?: boolean }) {
  const [state, formAction] = useActionState(decideTask, idleState);
  const errors = state.status === "error" ? state.fieldErrors : undefined;
  if (state.status === "ok") return <Status state={state} />;
  const suggestedKey = `help.${subject.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "note"}`;
  // A made-up question must not teach the Help desk: its answer would count as an owner-written help note.
  const isTest = /^\s*\[test\]/i.test(subject);
  return (
    <form action={formAction} className="flex flex-col gap-3">
      <input type="hidden" name="taskId" value={taskId} />
      <div className="flex flex-col gap-1">
        <Label htmlFor={`reply-${taskId}`}>Reply (edit before approving if you like)</Label>
        <Textarea id={`reply-${taskId}`} name="reply" defaultValue={reply} rows={6} maxLength={4000} />
        <FieldError errors={errors?.reply} />
      </div>
      {holding ? (
        // Bug B28: a holding reply answers nothing, so it isn't offered as a help note, and the ticket stays open.
        <p className="text-xs text-muted-foreground">
          This is a holding reply: the help notes didn&apos;t cover the question. Sending it keeps the ticket open in Admin &gt; Help.
        </p>
      ) : isTest ? (
        <p className="text-xs text-muted-foreground">This is a test request, so the reply can&apos;t be saved as a help note.</p>
      ) : (
        <label className="flex flex-wrap items-center gap-2 text-sm">
          <input type="checkbox" name="saveNote" />
          <span>Also save this reply as a help note named</span>
          <Input name="noteKey" defaultValue={suggestedKey} className="h-8 w-64" maxLength={80} />
        </label>
      )}
      <FieldError errors={errors?.noteKey} />
      <div className="flex flex-col gap-1">
        <Label htmlFor={`note-${taskId}`}>Note for the agent (needed to send back)</Label>
        <Input id={`note-${taskId}`} name="note" maxLength={1000} placeholder="For example: mention they can reply with a screenshot" />
        <FieldError errors={errors?.note} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <SubmitButton size="sm" name="decision" value="approve" pendingText="…">Approve and send</SubmitButton>
        <SubmitButton size="sm" variant="outline" name="decision" value="send_back" pendingText="…">Send back</SubmitButton>
        <SubmitButton size="sm" variant="outline" name="decision" value="reject" pendingText="…">Reject</SubmitButton>
        <Status state={state} />
      </div>
    </form>
  );
}

/**
 * Approve, reject or send back one outward task of the later agents (step R4). The draft, when the task has one, can
 * be edited before approving. Reports for the superadmin only have "Mark as read".
 */
export function AgentDecideForm({ taskId, draft, draftLabel, canSendBack, isReport, approveLabel = "Approve" }: {
  taskId: number; draft: string | null; draftLabel: string; canSendBack: boolean; isReport: boolean; approveLabel?: string;
}) {
  const [state, formAction] = useActionState(decideTask, idleState);
  const errors = state.status === "error" ? state.fieldErrors : undefined;
  if (state.status === "ok") return <Status state={state} />;
  return (
    <form action={formAction} className="flex flex-col gap-3">
      <input type="hidden" name="taskId" value={taskId} />
      <input type="hidden" name="field" value="draft" />
      {draft !== null && (
        <div className="flex flex-col gap-1">
          <Label htmlFor={`draft-${taskId}`}>{draftLabel}{draft ? " (edit before approving if you like)" : ""}</Label>
          <Textarea id={`draft-${taskId}`} name="reply" defaultValue={draft} rows={8} maxLength={4000} />
          <FieldError errors={errors?.reply} />
        </div>
      )}
      {canSendBack && (
        <div className="flex flex-col gap-1">
          <Label htmlFor={`note-${taskId}`}>Note for the agent (needed to send back)</Label>
          <Input id={`note-${taskId}`} name="note" maxLength={1000} />
          <FieldError errors={errors?.note} />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <SubmitButton size="sm" name="decision" value="approve" pendingText="…">{isReport ? "Mark as read" : approveLabel}</SubmitButton>
        {canSendBack && <SubmitButton size="sm" variant="outline" name="decision" value="send_back" pendingText="…">Send back</SubmitButton>}
        {!isReport && <SubmitButton size="sm" variant="outline" name="decision" value="reject" pendingText="…">Reject</SubmitButton>}
        <Status state={state} />
      </div>
    </form>
  );
}

/** Lets the agents send routine help replies by themselves, or makes every reply wait again. */
export function RoutineAnswersForm({ on }: { on: boolean }) {
  const [state, formAction] = useActionState(setRoutineAnswers, idleState);
  return (
    <form action={formAction} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="on" value={on ? "no" : "yes"} />
      <SubmitButton size="sm" variant={on ? "outline" : "default"} pendingText="…">{on ? "Turn off" : "Turn on"}</SubmitButton>
      <Status state={state} />
    </form>
  );
}

export function RetryForm({ taskId }: { taskId: number }) {
  const [state, formAction] = useActionState(decideTask, idleState);
  return (
    <form action={formAction} className="flex items-center gap-2">
      <input type="hidden" name="taskId" value={taskId} />
      <input type="hidden" name="decision" value="retry" />
      <SubmitButton size="sm" variant="outline" pendingText="…">Try again</SubmitButton>
      <Status state={state} />
    </form>
  );
}

/** Yes or no to a draft shown whole on the list. */
export function WaitingForm({ kind, id, stamp, canReject }: { kind: string; id: string; stamp: string; canReject: boolean }) {
  const [state, formAction] = useActionState(decideWaiting, idleState);
  if (state.status === "ok") return <Status state={state} />;
  return (
    <form action={formAction} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="stamp" value={stamp} />
      <SubmitButton size="sm" name="decision" value="approve" pendingText="…">Approve</SubmitButton>
      {canReject && <SubmitButton size="sm" variant="outline" name="decision" value="reject" pendingText="…">Reject</SubmitButton>}
      <Status state={state} />
    </form>
  );
}
