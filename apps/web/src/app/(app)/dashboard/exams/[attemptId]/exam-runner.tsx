"use client";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { saveExamAnswer, submitExam } from "../actions";
import type { AttemptView } from "../types";

type SaveState = "saving" | "saved" | "error";

function clock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(sec).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/**
 * Runs one exam attempt. The deadline comes from the database; the browser only
 * counts down to it (corrected for clock skew) and hands in when it reaches zero.
 * Every change autosaves, and hand-in sends all answers once more.
 */
export function ExamRunner({ view }: { view: AttemptView }) {
  const router = useRouter();
  const deadline = new Date(view.deadline_at).getTime();
  const serverNow = new Date(view.server_now).getTime();
  const [remaining, setRemaining] = useState(deadline - serverNow);
  const [answers, setAnswers] = useState<Record<string, string[]>>(() =>
    Object.fromEntries(view.questions.map((q) => [q.id, q.selected ?? []])),
  );
  const [saves, setSaves] = useState<Record<string, SaveState>>({});
  const [error, setError] = useState<string | null>(null);
  const [submitting, startSubmit] = useTransition();
  const handedIn = useRef(false);
  const answersRef = useRef(answers);
  const seq = useRef<Record<string, number>>({});

  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);

  const handIn = useCallback(
    (reason: "manual" | "time") => {
      if (handedIn.current) return;
      handedIn.current = true;
      startSubmit(async () => {
        const res = await submitExam({ attemptId: view.attempt_id, answers: answersRef.current });
        if (!res.ok) {
          handedIn.current = reason === "time"; // after time-out the server closes it anyway
          setError(res.message ?? "Your answers could not be sent. Try again.");
        }
        router.refresh();
      });
    },
    [router, view.attempt_id],
  );

  // Countdown against the server clock.
  useEffect(() => {
    const skew = serverNow - Date.now();
    const tick = () => {
      const left = deadline - (Date.now() + skew);
      setRemaining(left);
      if (left <= 0) handIn("time");
    };
    const t = window.setInterval(tick, 1000);
    return () => window.clearInterval(t);
  }, [deadline, serverNow, handIn]);

  // Warn before leaving with the exam open (the attempt keeps running on the server).
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (!handedIn.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  const choose = (qid: string, multi: boolean, optionId: string, checked: boolean) => {
    if (handedIn.current) return;
    const cur = answersRef.current[qid] ?? [];
    const next = multi ? (checked ? [...new Set([...cur, optionId])] : cur.filter((x) => x !== optionId)) : [optionId];
    setAnswers((a) => ({ ...a, [qid]: next }));
    const n = (seq.current[qid] = (seq.current[qid] ?? 0) + 1);
    setSaves((s) => ({ ...s, [qid]: "saving" }));
    void saveExamAnswer({ attemptId: view.attempt_id, questionId: qid, optionIds: next }).then((res) => {
      if (seq.current[qid] !== n) return; // a newer save for this question is on its way
      if (res.ok) setSaves((s) => ({ ...s, [qid]: "saved" }));
      else if (res.closed) {
        handedIn.current = true;
        router.refresh();
      } else {
        setSaves((s) => ({ ...s, [qid]: "error" }));
        setError(res.message);
      }
    });
  };

  const answered = view.questions.filter((q) => (answers[q.id] ?? []).length > 0).length;
  const low = remaining <= 60_000;
  const timeUp = remaining <= 0;

  return (
    <div className="flex flex-col gap-5">
      <div className="sticky top-0 z-10 -mx-1 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-background/95 px-4 py-3 backdrop-blur">
        <p role="timer" aria-live="off" className={cn("flex items-center gap-2 font-mono text-lg font-semibold tabular-nums", low && "text-destructive")}>
          <Clock className="size-5" aria-hidden /> {timeUp ? "Time is up" : clock(remaining)}
        </p>
        <p className="text-sm text-muted-foreground">{answered} of {view.questions.length} answered</p>
        <Button
          disabled={submitting || timeUp}
          onClick={() => {
            const left = view.questions.length - answered;
            if (left > 0 && !window.confirm(`${left} question${left === 1 ? " is" : "s are"} unanswered. Hand in anyway?`)) return;
            handIn("manual");
          }}
        >
          {submitting ? "Handing in…" : "Hand in"}
        </Button>
      </div>
      {low && !timeUp && <p role="status" className="text-sm text-destructive">Less than a minute left. Your answers are saved as you go and handed in automatically.</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

      <ol className="flex flex-col gap-4">
        {view.questions.map((q, i) => (
          <li key={q.id}>
            <fieldset className="flex flex-col gap-3 rounded-lg border border-border p-4" disabled={submitting || timeUp}>
              <legend className="sr-only">Question {i + 1}</legend>
              <div className="flex items-start justify-between gap-3">
                <p className="whitespace-pre-wrap font-medium">
                  <span className="text-muted-foreground">{i + 1}. </span>{q.prompt}
                </p>
                <span className="shrink-0 text-xs text-muted-foreground">{q.points} pt{q.points === 1 ? "" : "s"}</span>
              </div>
              {q.multi && <p className="text-xs text-muted-foreground">Pick every correct answer.</p>}
              <div className="flex flex-col gap-2">
                {q.options.map((o) => (
                  <label key={o.id} className="flex cursor-pointer items-start gap-3 rounded-md border border-border p-3 text-sm has-[:checked]:border-primary has-[:checked]:bg-primary/5">
                    <input
                      type={q.multi ? "checkbox" : "radio"}
                      name={`q-${q.id}`}
                      className="mt-0.5"
                      checked={(answers[q.id] ?? []).includes(o.id)}
                      onChange={(e) => choose(q.id, q.multi, o.id, e.target.checked)}
                    />
                    <span className="whitespace-pre-wrap">{o.text}</span>
                  </label>
                ))}
              </div>
              <p aria-live="polite" className={cn("h-4 text-xs", saves[q.id] === "error" ? "text-destructive" : "text-muted-foreground")}>
                {saves[q.id] === "saving" ? "Saving…" : saves[q.id] === "saved" ? "Saved" : saves[q.id] === "error" ? "Not saved, pick again" : ""}
              </p>
            </fieldset>
          </li>
        ))}
      </ol>
    </div>
  );
}
