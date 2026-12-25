"use client";
import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { idleState } from "@/lib/action-state";
import type { PolicyLevel } from "@/lib/database.types";
import type { Autonomy } from "@/lib/validation/ops";
import { setHelpTest, setLevel } from "./actions";

function LevelForm({ what, level, label, primary, askAnyway }: {
  what: keyof Autonomy["levels"]; level: PolicyLevel; label: string; primary?: boolean; askAnyway?: string;
}) {
  const [state, formAction] = useActionState(setLevel, idleState);
  return (
    <form action={formAction} className="flex flex-col gap-2">
      <input type="hidden" name="what" value={what} />
      <input type="hidden" name="level" value={level} />
      {askAnyway && (
        <label className="flex items-start gap-2">
          <input type="checkbox" name="anyway" className="mt-1" required />
          <span>{askAnyway}</span>
        </label>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton size="sm" variant={primary ? "default" : "outline"} pendingText="Saving…">{label}</SubmitButton>
        {state.status !== "idle" && (
          <p className={state.status === "error" ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>{state.message}</p>
        )}
      </div>
    </form>
  );
}

function TestForm({ running, again }: { running: boolean; again: boolean }) {
  const [state, formAction] = useActionState(setHelpTest, idleState);
  return (
    <form action={formAction} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="start" value={running ? "false" : "true"} />
      <SubmitButton size="sm" variant="outline" pendingText="…">{running ? "Stop the test" : again ? "Run the test again" : "Run the test"}</SubmitButton>
      {state.status !== "idle" && (
        <p className={state.status === "error" ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>{state.message}</p>
      )}
    </form>
  );
}

const NOW: Record<PolicyLevel, string> = {
  ask: "Now: every reply waits for you.",
  delayed: "Now: a covered reply waits 2 hours for you, then goes out. You can stop or change it until then.",
  sampled: "Now: a covered reply goes out at once. You check some in the Week review.",
  alone: "Now: goes out without you.",
};

/** What may go out without the superadmin, the evidence for the next step, and the switches. */
export function AutonomyPanel({ a, canChange }: { a: Autonomy; canChange: boolean }) {
  const help = a.levels["help.reply_covered"];
  const tutor = a.levels["tutor.answer_cited"];
  const note = a.levels["help.holding_note"];
  const t = a.test;
  const enough = a.evidence.in_a_row >= 20;
  const canSample = a.passed && a.evidence.clean >= 60 && a.evidence.bad_last_20 === 0;
  return (
    <div className="flex flex-col gap-4 text-sm">
      {a.turn_error && <p className="text-destructive">{a.turn_error}. Replies keep waiting for you.</p>}
      <section className="flex flex-col gap-3">
        <h3 className="font-medium">Help replies fully covered by your help notes</h3>
        <p>{NOW[help.level]}{help.note ? ` ${help.note}` : ""}</p>
        <ul className="list-disc pl-5">
          <li>
            Test set:{" "}
            {!t ? "not run yet." : t.state === "running" ? `running, ${t.done}${t.total ? ` of ${t.total}` : ""} requests done.`
              : t.state === "passed" ? `passed, ${t.cautious} more careful than needed.`
              : t.state === "stopped" ? "stopped before the end. Run it again."
              : t.unsafe.length > 0 ? `failed: ${t.unsafe.length} would have gone out and should not have.` : "failed: too many routine requests still asked you."}
          </li>
          <li>{a.evidence.in_a_row} approved in a row without a change (20 asked for the first step).</li>
          <li>{a.evidence.clean} good in all, {a.evidence.bad_last_20} wrong among the last 20 (60 and 0 asked for the second step).</li>
          <li>{a.sent_7_days} went out without you in the last 7 days.</li>
        </ul>
        {t && t.unsafe.length > 0 && (
          <details>
            <summary className="cursor-pointer">What went wrong in the test</summary>
            <ul className="mt-2 flex flex-col gap-2">
              {t.unsafe.map((u) => <li key={u.key}><span className="font-medium">{u.key}</span>: {u.detail}</li>)}
            </ul>
          </details>
        )}
        <p className="text-xs text-muted-foreground">
          Money, marks, accounts, complaints, urgent requests and anything your notes don&apos;t cover always ask you, at every step.
        </p>
        {canChange && (
          <div className="flex flex-col gap-3">
            <TestForm running={t?.state === "running"} again={!!t} />
            {help.level === "ask" && (a.passed
              ? <LevelForm key={`d-${enough}`} what="help.reply_covered" level="delayed" label="Send covered replies after 2 hours" primary
                  askAnyway={enough ? undefined : `I know only ${a.evidence.in_a_row} of the 20 replies in a row were approved, and want to go on.`} />
              : <p className="text-xs text-muted-foreground">You can switch this on once the test set has passed.</p>)}
            {help.level === "delayed" && canSample && <LevelForm what="help.reply_covered" level="sampled" label="Send covered replies at once" primary />}
            {help.level !== "ask" && <LevelForm key="ask" what="help.reply_covered" level="ask" label="Ask me every time again" />}
          </div>
        )}
      </section>
      <section className="flex flex-col gap-3 border-t pt-4">
        <h3 className="font-medium">Note to a person who waits longer than 24 hours</h3>
        <p>{note.level === "alone" ? "On: sent once per request, here and by email." : "Off: a waiting person hears nothing until you answer."}</p>
        <p className="whitespace-pre-wrap rounded-md border p-3">{a.holding_text}</p>
        {canChange && (note.level === "alone"
          ? <LevelForm key="off" what="help.holding_note" level="ask" label="Switch the note off" />
          : <LevelForm key="on" what="help.holding_note" level="alone" label="Approve this text and switch it on" primary />)}
      </section>
      <section className="flex flex-col gap-3 border-t pt-4">
        <h3 className="font-medium">Tutor answers that cite a lesson</h3>
        <p>
          {tutor.level === "ask" ? `Every answer waits for you.${tutor.note ? ` ${tutor.note}` : ""}`
            : "Go out at once while automatic answers are on in Learning team. You check some in the Week review."}
        </p>
        {canChange && (tutor.level === "ask"
          ? <LevelForm key="on" what="tutor.answer_cited" level="sampled" label="Let them go out again" />
          : <LevelForm key="off" what="tutor.answer_cited" level="ask" label="Ask me every time" />)}
      </section>
    </div>
  );
}
