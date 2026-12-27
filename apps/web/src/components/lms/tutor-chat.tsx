"use client";
import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { ArrowUp, Check, Link2, UserRound } from "lucide-react";
import { AgentAvatar } from "@/components/agent-avatar";
import { DraftIndicator, useDraft } from "@/components/autosave";
import { Button } from "@/components/ui/button";
import { InfoTip } from "@/components/ui/tooltip";
import { idleState, type ActionState } from "@/lib/action-state";
import type { MyQuestion } from "@/lib/database.types";
import { thinkingLine, type TutorPersona } from "@/lib/tutor-persona";
import { cn, formatShortDateTime } from "@/lib/utils";
import { copyText } from "@/components/copy-link-button";
import { askTutor, shareTutorAnswer, stopSharingAnswer } from "@/app/learn/actions";


function TutorAvatar({ size = "md" }: { size?: "sm" | "md" }) {
  return <AgentAvatar agent="tutor" icon={size === "sm"} className={size === "md" ? "size-14" : "size-8"} />;
}

function TeacherAvatar() {
  return (
    <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-muted text-foreground ring-1 ring-border">
      <UserRound className="size-4" />
    </span>
  );
}

/** Three bouncing dots and a status line that changes while the tutor works. Still dots when motion is reduced. */
export function ThinkingBubble({ persona }: { persona: TutorPersona }) {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const t = setInterval(() => setElapsed(Date.now() - start), 600);
    return () => clearInterval(t);
  }, []);
  return (
    <li className="flex animate-fade-up items-end gap-2">
      <TutorAvatar size="sm" />
      <div className="flex flex-col gap-1 rounded-2xl rounded-bl-sm border border-primary/20 bg-primary/5 px-3.5 py-2.5">
        <span className="flex h-4 items-center gap-1" aria-hidden>
          {[0, 1, 2].map((i) => (
            <span key={i} className="size-1.5 rounded-full bg-primary/70 motion-safe:animate-tutor-dot" style={{ animationDelay: `${i * 160}ms` }} />
          ))}
        </span>
        <span className="text-xs text-muted-foreground" role="status">{thinkingLine(persona, elapsed)}</span>
      </div>
    </li>
  );
}

function Message({ who, children, meta, persona, fresh, footer }: {
  who: "learner" | "tutor" | "teacher"; children: React.ReactNode; meta?: string; persona: TutorPersona; fresh?: boolean;
  footer?: React.ReactNode;
}) {
  if (who === "learner") {
    return (
      <li className={cn("flex justify-end", fresh && "animate-fade-up")}>
        <div className="flex max-w-[85%] flex-col items-end gap-1">
          <p className="whitespace-pre-wrap rounded-2xl rounded-br-sm bg-primary px-3.5 py-2.5 text-sm text-primary-foreground">{children}</p>
          {meta && <span className="text-[11px] text-muted-foreground">{meta}</span>}
        </div>
      </li>
    );
  }
  return (
    <li className={cn("flex items-end gap-2", fresh && "animate-fade-up")}>
      {who === "tutor" ? <TutorAvatar size="sm" /> : <TeacherAvatar />}
      <div className="flex max-w-[85%] flex-col gap-1">
        <span className="text-[11px] font-medium text-muted-foreground">
          {who === "tutor" ? `${persona.name} · ${persona.role}` : "Your teacher"}
        </span>
        <div className="whitespace-pre-wrap rounded-2xl rounded-bl-sm border border-border bg-card px-3.5 py-2.5 text-sm">{children}</div>
        {meta && <span className="text-[11px] text-muted-foreground">{meta}</span>}
        {footer}
      </div>
    </li>
  );
}

/**
 * The tutor chat under a lesson: the learner's questions and the answers as a conversation, oldest first, with a
 * thinking animation while an answer is being written. Questions still go through the askTutor action unchanged.
 */
export function TutorChat({ lessonId, userId, persona, questions, note }: {
  lessonId: string;
  /** For the draft kept in this browser; null keeps no draft. */
  userId: string | null;
  persona: TutorPersona;
  /** Newest first, as learn_my_questions returns them. */
  questions: MyQuestion[];
  /** How answers arrive (instant or within hours), shown under the box. */
  note: string;
}) {
  const [draft, setDraft] = useState("");
  // The question being typed is kept in this browser (800 ms after the last key) until it is sent.
  const saved = useDraft(userId ? { userId, page: `/learn/lesson/${lessonId}`, field: "tutor-question" } : null, draft);
  const { read: readSaved, clear: clearSaved } = saved;
  useEffect(() => {
    const d = readSaved();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the draft is only known in the browser
    if (d) setDraft((cur) => cur || d);
  }, [readSaved]);
  // Clear the box once a question goes through; keep it if the tutor refused it, so nothing typed is lost.
  const [state, formAction, pending] = useActionState(async (prev: ActionState, fd: FormData) => {
    const r = await askTutor(prev, fd);
    if (r.status === "ok") { setDraft(""); clearSaved(); }
    return r;
  }, idleState);
  const [sent, setSent] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const logRef = useRef<HTMLOListElement>(null);
  const thread = [...questions].reverse();
  const newestId = questions[0]?.id;

  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [questions.length, pending]);

  return (
    <section aria-labelledby="tutor-heading" className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
      <header className="flex items-center gap-3 border-b border-border bg-gradient-to-r from-primary/[0.08] via-transparent to-transparent px-4 py-3">
        <TutorAvatar />
        <div className="min-w-0 flex-1">
          <h2 id="tutor-heading" className="flex flex-wrap items-center gap-2 text-base font-semibold">
            Ask {persona.name}
            <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">{persona.role}</span>
            <InfoTip label={`how ${persona.name} answers`} content={<>{persona.smallPrint} {note}</>} side="bottom" />
          </h2>
          <p className="text-xs text-muted-foreground">{persona.tagline}</p>
        </div>
      </header>

      <ol ref={logRef} role="log" aria-live="polite" aria-label={`Your conversation with ${persona.name}`}
        className="flex max-h-[28rem] flex-col gap-4 overflow-y-auto px-4 py-4">
        <Message who="tutor" persona={persona}>{persona.greeting}</Message>
        {thread.map((q) => (
          <QuestionAndAnswer key={q.id} q={q} persona={persona} fresh={q.id === newestId} />
        ))}
        {pending && sent && <Message who="learner" persona={persona} fresh>{sent}</Message>}
        {pending && <ThinkingBubble persona={persona} />}
      </ol>

      <div className="flex flex-col gap-2 border-t border-border p-3">
        {thread.length === 0 && !pending && (
          <div className="flex flex-wrap gap-2">
            {persona.starters.map((s) => (
              <button key={s} type="button" onClick={() => setDraft(s)}
                className="rounded-full border border-border bg-background px-3 py-1 text-xs transition-colors hover:border-primary/50 hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                {s}
              </button>
            ))}
          </div>
        )}
        <form ref={formRef} action={formAction} onSubmit={() => setSent(draft.trim())} className="flex items-end gap-2">
          <input type="hidden" name="lessonId" value={lessonId} />
          <label htmlFor="tutor-question" className="sr-only">Your question for {persona.name}</label>
          <textarea id="tutor-question" name="question" required minLength={5} maxLength={1000} rows={2}
            value={draft} onChange={(e) => setDraft(e.target.value)} disabled={pending}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); formRef.current?.requestSubmit(); }
            }}
            placeholder={`Ask ${persona.name} about this lesson…`}
            className="min-h-11 flex-1 resize-none rounded-xl border border-input bg-background px-3 py-2.5 text-sm shadow-xs outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-60" />
          <Button type="submit" size="icon" disabled={pending || draft.trim().length < 5} aria-label={`Send to ${persona.name}`} className="size-11 shrink-0 rounded-xl">
            <ArrowUp />
          </Button>
        </form>
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
          <span>{note}</span>
          <span className="flex flex-wrap items-center gap-2">
            <DraftIndicator status={saved.status} />
            <span className="tabular-nums">{draft.length}/1000 · Ctrl + Enter to send</span>
          </span>
        </div>
        <p className="text-[11px] text-muted-foreground">{persona.smallPrint}</p>
        {!pending && state.status === "ok" && <p className="text-xs text-muted-foreground" role="status">{state.message}</p>}
        {!pending && state.status === "error" && <p className="text-xs text-destructive" role="alert">{state.message}</p>}
      </div>
    </section>
  );
}

function QuestionAndAnswer({ q, persona, fresh }: { q: MyQuestion; persona: TutorPersona; fresh: boolean }) {
  return (
    <>
      <Message who="learner" persona={persona} meta={formatShortDateTime(q.created_at)}>{q.question}</Message>
      {q.status === "answered" && q.answer ? (
        <Message who={q.answered_by === "staff" ? "teacher" : "tutor"} persona={persona} fresh={fresh}
          footer={<ShareAnswer questionId={q.id} />}>{q.answer}</Message>
      ) : q.status === "closed" ? (
        <li className="pl-10 text-xs text-muted-foreground">Closed without an answer.</li>
      ) : (
        <li className="flex items-center gap-2 pl-10 text-xs text-muted-foreground">
          <span className="size-1.5 rounded-full bg-amber-500 motion-safe:animate-pulse" aria-hidden />
          Waiting for an answer. We&apos;ll email you when it&apos;s ready.
        </li>
      )}
    </>
  );
}

/**
 * "Copy link" under an answer: makes a share link (a copy of this question and answer only, on a page anyone with the
 * link can open) and copies it. "Stop sharing" turns the link off.
 */
function ShareAnswer({ questionId }: { questionId: string }) {
  const [pending, start] = useTransition();
  const [shared, setShared] = useState<{ url: string; token: string; copied: boolean } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const share = () => start(async () => {
    const fd = new FormData();
    fd.set("questionId", questionId);
    const r = await shareTutorAnswer(idleState, fd);
    if (r.status !== "ok" || !r.data) { setMsg(r.status === "error" ? r.message : "Something went wrong"); return; }
    const copied = await copyText(r.data.url);
    setShared({ ...r.data, copied });
    setMsg(copied ? "Link copied. Anyone with it can read this question and answer." : "Copy this link. Anyone with it can read this question and answer.");
  });

  const stop = () => start(async () => {
    if (!shared) return;
    const fd = new FormData();
    fd.set("token", shared.token);
    const r = await stopSharingAnswer(idleState, fd);
    if (r.status === "ok") { setShared(null); setMsg("Link turned off."); } else setMsg(r.status === "error" ? r.message : "Something went wrong");
  });

  const btn = "inline-flex items-center gap-1 rounded px-1 text-[11px] font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60";
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={share} disabled={pending} className={btn}>
          {shared?.copied ? <Check className="size-3 text-success" aria-hidden /> : <Link2 className="size-3" aria-hidden />}
          {shared ? "Copy link again" : "Copy link to this answer"}
        </button>
        {shared && <button type="button" onClick={stop} disabled={pending} className={btn}>Stop sharing</button>}
      </div>
      {shared && !shared.copied && (
        <input readOnly value={shared.url} aria-label="Share link" onFocus={(e) => e.currentTarget.select()}
          className="h-7 w-full max-w-sm rounded-md border border-input bg-background px-2 text-[11px]" />
      )}
      {msg && <span className="text-[11px] text-muted-foreground" role="status">{msg}</span>}
    </div>
  );
}
