"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ArrowUp, RotateCcw, Square, X } from "lucide-react";
import { LearnMore } from "@/components/lms/learn-more";
import { ADA, greeting, LESSON_STARTERS, STARTERS } from "@/lib/ada/persona";
import { ADA_MAX_INPUT } from "@/lib/ada/types";
import { AgentAvatar } from "@/components/agent-avatar";
import { raisedOn as onLesson } from "./ada-launcher";
import { HandoffCard } from "./handoff-card";
import { RichText } from "./rich-text";
import { ticketLookups, ticketTurns, useAdaChat, type AdaMessage } from "./use-ada-chat";

const TOOL_LABEL: Record<string, string> = {
  my_learning: "your courses",
  my_orders: "your orders",
  my_certificates: "your certificates",
  my_help_requests: "your help requests",
  my_teaching: "the courses you teach",
  catalog: "the course list",
};

function AdaAvatar({ small }: { small?: boolean }) {
  return <AgentAvatar agent={ADA.avatar} icon className={small ? "size-7" : "size-10"} />;
}

/** Who Ada is, shown until the conversation starts: her picture and what she can sort out. */
function AdaProfile({ live }: { live: boolean }) {
  return (
    <li className="flex items-center gap-3 rounded-2xl border border-border bg-gradient-to-br from-primary/10 to-transparent p-3">
      <AgentAvatar agent={ADA.avatar} className="size-20 shadow-md shadow-primary/25 ring-4 ring-background" />
      <div className="flex min-w-0 flex-col gap-1.5">
        <p className="text-sm font-semibold">{ADA.tagline}</p>
        <ul aria-label="What Ada helps with" className="flex flex-wrap gap-1">
          {ADA.helpsWith.map((t) => (
            <li key={t} className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">{t}</li>
          ))}
        </ul>
        <p className="text-[11px] leading-snug text-muted-foreground">{live ? ADA.hours : ADA.hoursOffline}</p>
      </div>
    </li>
  );
}

function Thinking() {
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI((n) => Math.min(n + 1, ADA.thinking.length - 1)), 2200);
    return () => clearInterval(t);
  }, []);
  return (
    <span className="flex items-center gap-2 text-xs text-muted-foreground">
      <span className="flex gap-1" aria-hidden>
        {[0, 1, 2].map((d) => (
          <span key={d} className="size-1.5 rounded-full bg-primary/70 motion-safe:animate-tutor-dot" style={{ animationDelay: `${d * 160}ms` }} />
        ))}
      </span>
      <span role="status">{ADA.thinking[i]}</span>
    </span>
  );
}

function Bubble({ m, before, onLink }: { m: AdaMessage; before: AdaMessage[]; onLink: () => void }) {
  if (m.role === "user") {
    return (
      <li className="flex justify-end">
        <p className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-sm bg-primary px-3 py-2 text-sm text-primary-foreground">{m.content}</p>
      </li>
    );
  }
  const used = m.tools?.map((t) => TOOL_LABEL[t]).filter(Boolean) ?? [];
  return (
    <li className="flex items-start gap-2">
      <AdaAvatar small />
      <div className="flex min-w-0 max-w-[88%] flex-col gap-1.5">
        {used.length > 0 && <span className="text-[11px] text-muted-foreground">Checked {used.join(", ")}</span>}
        {(m.content || m.streaming) && (
          <div className="rounded-2xl rounded-tl-sm border border-border bg-card px-3 py-2 text-sm leading-relaxed">
            {m.content ? <RichText text={m.content} onLink={onLink} /> : <Thinking />}
          </div>
        )}
        {m.error && <p role="alert" className="text-xs text-destructive">{m.error}</p>}
        {!m.streaming && m.sources && m.sources.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {m.sources.map((s) => (
              <Link key={s.id} href={s.href} onClick={onLink}
                className="rounded-full border border-border px-2 py-0.5 text-[11px] text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground">
                {s.title}
              </Link>
            ))}
          </div>
        )}
        {!m.streaming && m.learn && <LearnMore lessonId={m.learn.lessonId} kinds={m.learn.kinds} compact />}
        {!m.streaming && m.handoff && <HandoffCard handoff={m.handoff} turns={ticketTurns([...before, m])} checked={ticketLookups([...before, m])} onLink={onLink} />}
      </div>
    </li>
  );
}

/**
 * The open assistant. Loaded only when the person first opens Ada (ada-launcher.tsx), so pages don't pay for it.
 * A dialog that doesn't trap the page: Escape closes it and focus returns to the launcher.
 */
export default function AdaPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { status, messages, busy, send, stop, clear } = useAdaChat();
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const logRef = useRef<HTMLOListElement>(null);
  const audience = status?.audience ?? "visitor";
  const path = usePathname() ?? "/";
  const starters = onLesson(path) && status?.llm ? LESSON_STARTERS : STARTERS[audience];
  const lastContent = messages.at(-1)?.content.length ?? 0;

  useEffect(() => { if (open) inputRef.current?.focus(); }, [open]);
  useEffect(() => {
    const el = logRef.current;
    // An empty chat stays at the top, where Ada's profile is.
    if (el && messages.length > 0) el.scrollTop = el.scrollHeight;
  }, [messages.length, lastContent]);

  const submit = (text: string) => {
    if (!text.trim() || busy) return;
    void send(text);
    setDraft("");
  };

  return (
    <section role="dialog" aria-modal="false" aria-labelledby="ada-title"
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }}
      className="fixed inset-x-2 bottom-2 z-50 flex h-[min(38rem,calc(100dvh-1rem))] flex-col overflow-hidden rounded-2xl border border-border bg-background shadow-2xl shadow-black/20 motion-safe:animate-fade-up sm:inset-x-auto sm:bottom-5 sm:right-5 sm:w-[25rem] print:hidden">
      <header className="flex items-center gap-2.5 border-b border-border bg-gradient-to-r from-primary/[0.08] via-transparent to-transparent px-3 py-2.5">
        <AdaAvatar />
        <div className="min-w-0 flex-1">
          <h2 id="ada-title" className="text-sm font-semibold">{ADA.label}</h2>
          <p className="truncate text-[11px] text-muted-foreground">
            {status && !status.llm ? "Answers from our help pages" : "Help with lessons, courses, orders and more"}
          </p>
        </div>
        {messages.length > 0 && (
          <button type="button" onClick={clear} aria-label="Start a new chat" title="New chat"
            className="grid size-8 place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <RotateCcw className="size-4" />
          </button>
        )}
        <button type="button" onClick={onClose} aria-label="Close Ada"
          className="grid size-8 place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <X className="size-4" />
        </button>
      </header>

      <ol ref={logRef} role="log" aria-live="polite" aria-label="Your conversation with Ada" className="flex flex-1 flex-col gap-3 overflow-y-auto px-3 py-3">
        {messages.length === 0 && <AdaProfile live={status?.llm ?? true} />}
        <li className="flex items-start gap-2">
          <AdaAvatar small />
          <p className="max-w-[88%] rounded-2xl rounded-tl-sm border border-border bg-card px-3 py-2 text-sm leading-relaxed">
            {greeting(audience, status?.firstName ?? null)}
          </p>
        </li>
        {messages.map((m, i) => <Bubble key={m.id} m={m} before={messages.slice(0, i)} onLink={onClose} />)}
      </ol>

      <div className="flex flex-col gap-2 border-t border-border p-2.5">
        {messages.length === 0 && (
          <div className="flex flex-wrap gap-1.5">
            {starters.map((s) => (
              <button key={s} type="button" onClick={() => submit(s)}
                className="rounded-full border border-border bg-background px-2.5 py-1 text-xs transition-colors hover:border-primary/50 hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                {s}
              </button>
            ))}
          </div>
        )}
        <form onSubmit={(e) => { e.preventDefault(); submit(draft); }} className="flex items-end gap-2">
          <label htmlFor="ada-input" className="sr-only">Your message for Ada</label>
          <textarea id="ada-input" ref={inputRef} rows={1} value={draft} maxLength={ADA_MAX_INPUT}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(draft); } }}
            placeholder="Ask Ada anything about the academy…"
            className="field-sizing-content max-h-32 min-h-10 flex-1 resize-none rounded-xl border border-input bg-background px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40" />
          {busy ? (
            <button type="button" onClick={stop} aria-label="Stop the answer"
              className="grid size-10 shrink-0 place-items-center rounded-xl border border-border hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <Square className="size-4" />
            </button>
          ) : (
            <button type="submit" disabled={!draft.trim()} aria-label="Send to Ada"
              className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground transition-opacity disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <ArrowUp className="size-4" />
            </button>
          )}
        </form>
        <p className="text-[10.5px] leading-snug text-muted-foreground">{ADA.smallPrint}</p>
      </div>
    </section>
  );
}
