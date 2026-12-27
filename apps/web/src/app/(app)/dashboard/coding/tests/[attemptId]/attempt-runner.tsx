"use client";
import { useActionState, useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, CircleCheck, CircleX, Clock, Loader2, Play, RotateCcw, Send } from "lucide-react";
import { CodeEditor } from "@/components/code/code-editor";
import { statusLabel, useRunStatus } from "@/components/live/python-runner";
import { useSaved } from "@/components/lms/lesson-blocks";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { idleState } from "@/lib/action-state";
import { language as languageInfo } from "@/lib/code/languages";
import { sessionFor } from "@/lib/code/sessions";
import { programFor } from "@/lib/coding/program";
import type { CodingAnswer, CodingAttemptQuestion, CodingAttemptView, CodingOutcome } from "@/lib/database.types";
import { sameOutput } from "@/lib/lms/blocks";
import { cn } from "@/lib/utils";
import { finishCodingTest, submitCode } from "../actions";

/** Answers allowed for each question, as in coding_submit(). */
const MAX_ANSWERS = 10;
/** Check for a result every 3 seconds, for up to 2 minutes. */
const POLL_MS = 3000;
const POLLS = 40;

const WHY: Record<Exclude<CodingOutcome, "ok">, string> = {
  wrong: "Some outputs were different from what we expected. Think about empty, repeated and very large inputs.",
  error: "The code stopped with an error on at least one test.",
  slow: "At least one test took more than 5 seconds.",
};
const marking = (a: CodingAnswer) => a.status === "waiting" || a.status === "running";

function clock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const two = (n: number) => String(n).padStart(2, "0");
  return `${s >= 3600 ? `${Math.floor(s / 3600)}:` : ""}${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}`;
}

/** The best marked answer to a question, as in coding_attempt_score(). */
function best(q: CodingAttemptQuestion): CodingAnswer | null {
  return q.answers.filter((a) => a.status === "done").reduce<CodingAnswer | null>(
    (top, a) => (!top || a.passed! / a.total! > top.passed! / top.total! ? a : top), null);
}

function Result({ answer, paused }: { answer: CodingAnswer; paused: boolean }) {
  if (answer.status === "failed") {
    return <p className="flex items-center gap-2 text-sm text-destructive"><CircleX className="size-4" /> We couldn&apos;t mark this answer. That&apos;s on our side: hand it in again.</p>;
  }
  if (marking(answer)) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        {paused ? <Clock className="size-4" /> : <Loader2 className="size-4 animate-spin" />}
        {paused ? "Your answer is saved. Marking is paused for now, and we'll mark it later." : "Marking your answer…"}
      </p>
    );
  }
  const ok = answer.outcome === "ok";
  return (
    <div className={cn("rounded-xl border p-4 text-sm", ok ? "border-success/50 bg-success/10" : "border-warning/50 bg-warning/10")}>
      <p className={cn("flex items-center gap-2 font-semibold [&_svg]:size-4", ok && "text-success")}>
        {ok ? <CircleCheck /> : <CircleAlert />} {answer.passed} of {answer.total} tests passed
      </p>
      {answer.outcome && answer.outcome !== "ok" && <p className="mt-1">{WHY[answer.outcome]}</p>}
    </div>
  );
}

type SampleRun = { ok: boolean; out: string; err: string };

function Question({ attemptId, q, prompt, live, paused }: { attemptId: string; q: CodingAttemptQuestion; prompt: ReactNode; live: boolean; paused: boolean }) {
  const info = languageInfo(q.language);
  const status = useRunStatus(q.language);
  const last = q.answers.at(0);
  // Kept in this browser as it's typed. The prefix tells an emptied editor from one never touched.
  const [saved, setSaved] = useSaved("coding-test", q.id);
  const code = saved.startsWith("code:") ? saved.slice(5) : last?.code ?? q.starter;
  const [runs, setRuns] = useState<SampleRun[] | null>(null);
  const [running, setRunning] = useState(false);
  const [state, formAction, sending] = useActionState(submitCode, idleState);
  const left = MAX_ANSWERS - q.answers.length;
  const busy = !!last && marking(last);

  async function runSamples() {
    setRunning(true);
    setRuns(null);
    const results: SampleRun[] = [];
    for (const t of q.samples) {
      let out = "";
      let err = "";
      const r = await sessionFor(q.language).run(programFor(t, code), (e) => {
        if (e.type === "stdout") out += e.text;
        else if (e.type === "stderr") err += e.text;
      });
      results.push({ ok: r.ok && sameOutput(t.expect, out), out, err });
      if (!r.ok) break;
    }
    setRuns(results);
    setRunning(false);
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-xl font-semibold tracking-tight">{q.title}</h2>
        <Badge variant="secondary">{info.label}</Badge>
        <span className="text-xs text-muted-foreground">{q.points} points</span>
      </div>
      {prompt}
      <CodeEditor language={info.monaco} label={`Your ${info.label} answer`} value={code} height={360}
        onChange={(v) => { if (live) { setSaved(`code:${v}`); setRuns(null); } }} onRun={() => { if (!running) void runSamples(); }} />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="outline" onClick={() => void runSamples()} disabled={running}>
          {running ? <Loader2 className="animate-spin" /> : <Play />} Run the sample tests
        </Button>
        {live && (
          <>
            <form action={formAction}>
              <input type="hidden" name="attemptId" value={attemptId} />
              <input type="hidden" name="questionId" value={q.id} />
              <input type="hidden" name="code" value={code} />
              <Button type="submit" size="sm" disabled={sending || busy || left <= 0 || !code.trim()}>
                {sending || (busy && !paused) ? <Loader2 className="animate-spin" /> : <Send />} Hand in this answer
              </Button>
            </form>
            <Button type="button" size="sm" variant="ghost" onClick={() => { setSaved(`code:${q.starter}`); setRuns(null); }}><RotateCcw /> Starter code</Button>
          </>
        )}
        <span className="text-xs text-muted-foreground">
          {running || status === "loading" ? statusLabel(status, q.language) : live ? `${left} of ${MAX_ANSWERS} answers left. Your best one counts.` : "Time is up, so answers are closed."}
        </span>
      </div>
      {state.status === "error" && <p role="alert" className="text-sm text-destructive">{state.fieldErrors?.code?.[0] ?? state.message}</p>}
      <div aria-live="polite" className="flex flex-col gap-3">{last && <Result answer={last} paused={paused} />}</div>
      <section className="flex flex-col gap-3">
        <h3 className="text-sm font-semibold">Sample tests</h3>
        <ul className="flex flex-col gap-3">
          {q.samples.map((t, i) => {
            const r = runs?.[i];
            return (
              <li key={i} className="flex flex-col gap-2 rounded-lg border border-border p-3 text-sm">
                <p className="flex items-center gap-2 font-medium">
                  {r && (r.ok ? <CircleCheck className="size-4 text-success" /> : <CircleX className="size-4 text-destructive" />)} {t.name}
                  {r && <span className="sr-only">{r.ok ? "passed" : "not passed"}</span>}
                </p>
                {[t.before, t.after].filter((c) => c?.trim()).map((c, n) => <pre key={n} className="overflow-x-auto rounded-md bg-muted/50 p-2 font-mono text-[13px]">{c}</pre>)}
                <p className="text-xs text-muted-foreground">Expected output</p>
                <pre className="overflow-x-auto rounded-md bg-muted/50 p-2 font-mono text-[13px]">{t.expect}</pre>
                {r && !r.ok && (
                  <>
                    <p className="text-xs text-muted-foreground">Your output</p>
                    <pre className="overflow-x-auto whitespace-pre-wrap rounded-md bg-destructive/10 p-2 font-mono text-[13px]">{[r.out, r.err].filter(Boolean).join("\n") || "(nothing)"}</pre>
                  </>
                )}
              </li>
            );
          })}
        </ul>
        <p className="text-xs text-muted-foreground">Sample tests run in your browser and are free to repeat. Handing in runs them again with the hidden tests, on our side.</p>
      </section>
    </div>
  );
}

/**
 * One coding attempt. The deadline comes from the database; the browser only counts down to it. `prompts` are the
 * question texts, already rendered on the server.
 */
export function AttemptRunner({ view, prompts }: { view: CodingAttemptView; prompts: Record<string, ReactNode> }) {
  const router = useRouter();
  const [active, setActive] = useState(view.questions[0].id);
  const [, startRefresh] = useTransition();
  const [finish, finishAction, finishing] = useActionState(finishCodingTest, idleState);
  const deadline = new Date(view.deadline_at).getTime();
  const serverNow = new Date(view.server_now).getTime();
  const [remaining, setRemaining] = useState(deadline - serverNow);
  const live = view.live && remaining > 0;
  const q = view.questions.find((x) => x.id === active) ?? view.questions[0];

  // Countdown against the server clock, so a wrong clock on the learner's computer changes nothing.
  useEffect(() => {
    if (!view.live) return;
    const skew = serverNow - Date.now();
    const t = window.setInterval(() => setRemaining(deadline - (Date.now() + skew)), 1000);
    return () => window.clearInterval(t);
  }, [view.live, deadline, serverNow]);

  // While an answer is being marked, look for the result.
  const polling = view.waiting > 0 && !view.marking_paused;
  const polls = useRef(0);
  useEffect(() => {
    if (!polling) return;
    polls.current = 0;
    const t = window.setInterval(() => {
      if (++polls.current > POLLS) window.clearInterval(t);
      else startRefresh(() => router.refresh());
    }, POLL_MS);
    return () => window.clearInterval(t);
  }, [polling, router]);

  return (
    <div className="flex flex-col gap-6">
      {live ? (
        <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-background/95 px-4 py-3 backdrop-blur">
          <p role="timer" aria-live="off" className={cn("flex items-center gap-2 font-mono text-lg font-semibold tabular-nums", remaining <= 60_000 && "text-destructive")}>
            <Clock className="size-5" aria-hidden /> {clock(remaining)}
          </p>
          <p className="text-sm text-muted-foreground">{view.questions.filter((x) => x.answers.length).length} of {view.questions.length} answered · {view.pct}% so far</p>
          <form action={finishAction} onSubmit={(e) => { if (!window.confirm("Finish the test? You can't hand in more answers after this.")) e.preventDefault(); }}>
            <input type="hidden" name="attemptId" value={view.id} />
            <Button type="submit" variant="outline" disabled={finishing}>{finishing ? "Finishing…" : "Finish"}</Button>
          </form>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/30 bg-primary/5 p-5">
          <div>
            <p className="text-3xl font-semibold tabular-nums">{view.pct}%</p>
            <p className="text-sm text-muted-foreground">
              {view.waiting ? `${view.waiting} answer${view.waiting === 1 ? " is" : "s are"} still being marked, so this can go up.` : "Your best answer to each question counts."}
            </p>
          </div>
          {!view.waiting && <Badge variant={view.pct >= view.pass_pct ? "default" : "secondary"} className="text-sm">{view.pct >= view.pass_pct ? "Passed" : "Not passed yet"}</Badge>}
        </div>
      )}
      {finish.status === "error" && <p role="alert" className="text-sm text-destructive">{finish.message}</p>}
      <nav aria-label="Questions" className="flex flex-wrap gap-2">
        {view.questions.map((x, i) => {
          const b = best(x);
          return (
            <button key={x.id} type="button" aria-current={x.id === q.id ? "true" : undefined} onClick={() => setActive(x.id)}
              className={cn("flex items-center gap-2 rounded-lg border px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                x.id === q.id ? "border-primary bg-primary/10 font-medium text-primary" : "border-border hover:bg-accent")}>
              {i + 1}. {x.title}
              {b && <span className={cn("text-xs tabular-nums", b.outcome === "ok" ? "text-success" : "text-muted-foreground")}>{b.passed}/{b.total}</span>}
            </button>
          );
        })}
      </nav>
      <Question key={q.id} attemptId={view.id} q={q} prompt={prompts[q.id]} live={live} paused={view.marking_paused} />
    </div>
  );
}
