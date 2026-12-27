"use client";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { ADA_MAX_INPUT, ADA_MAX_TURNS, type AdaEvent, type AdaHandoff, type AdaLearn, type AdaSource, type AdaStatus, type AdaTurn } from "@/lib/ada/types";

export type AdaMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources?: AdaSource[];
  tools?: string[];
  handoff?: AdaHandoff;
  learn?: AdaLearn;
  error?: string;
  streaming?: boolean;
};

type State = { messages: AdaMessage[]; busy: boolean };
type Action =
  | { t: "load"; messages: AdaMessage[] }
  | { t: "ask"; user: AdaMessage; reply: AdaMessage }
  | { t: "event"; id: string; e: AdaEvent }
  | { t: "end"; id: string }
  | { t: "clear" };

const STORE_KEY = "ada:chat:v1";
const KEEP = 30;

function patch(messages: AdaMessage[], id: string, f: (m: AdaMessage) => AdaMessage): AdaMessage[] {
  return messages.map((m) => (m.id === id ? f(m) : m));
}

/** Applies one stream event to the assistant message it belongs to. Exported for tests. */
export function applyEvent(m: AdaMessage, e: AdaEvent): AdaMessage {
  switch (e.type) {
    case "tools": return { ...m, tools: e.used };
    case "sources": return { ...m, sources: e.sources };
    case "delta": return { ...m, content: m.content + e.text };
    case "handoff": return { ...m, handoff: e.handoff };
    case "learn": return { ...m, learn: e.learn };
    case "done": return { ...m, streaming: false, content: m.content.trimEnd() };
    case "error": return { ...m, streaming: false, error: e.message, handoff: e.handoff ?? m.handoff };
  }
}

/** The conversation up to the answer that offers a ticket, for its summary. An answer that failed says nothing. */
export function ticketTurns(messages: AdaMessage[]): AdaTurn[] {
  return messages.filter((m) => m.content.trim()).slice(-ADA_MAX_TURNS).map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));
}

/** What Ada looked at on the way, each once. */
export const ticketLookups = (messages: AdaMessage[]): string[] => [...new Set(messages.flatMap((m) => m.tools ?? []))];

function reducer(s: State, a: Action): State {
  switch (a.t) {
    case "load": return { ...s, messages: a.messages };
    case "ask": return { busy: true, messages: [...s.messages, a.user, a.reply].slice(-KEEP) };
    case "event": return { ...s, messages: patch(s.messages, a.id, (m) => applyEvent(m, a.e)) };
    case "end": return { busy: false, messages: patch(s.messages, a.id, (m) => ({ ...m, streaming: false })) };
    case "clear": return { busy: false, messages: [] };
  }
}

const newId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Date.now() + Math.random()));

/** Reads newline-delimited JSON from a streamed response body. */
async function* ndjson(body: ReadableStream<Uint8Array>): AsyncGenerator<AdaEvent> {
  const reader = body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl);
      buf = buf.slice(nl + 1);
      if (line.trim()) yield JSON.parse(line) as AdaEvent;
    }
  }
}

/**
 * The floating assistant's state: the person's status (loaded when the panel opens), the conversation (kept in
 * this browser tab only, in sessionStorage) and sending a message with a streamed answer.
 */
export function useAdaChat() {
  const [state, dispatch] = useReducer(reducer, { messages: [], busy: false });
  const statusRef = useRef<Promise<AdaStatus | null> | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [status, setStatus] = useState<AdaStatus | null>(null);

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(STORE_KEY);
      if (saved) dispatch({ t: "load", messages: (JSON.parse(saved) as AdaMessage[]).map((m) => ({ ...m, streaming: false })) });
    } catch { /* storage off or bad JSON: start empty */ }
    statusRef.current ??= fetch("/api/ada", { cache: "no-store" }).then((r) => (r.ok ? (r.json() as Promise<AdaStatus>) : null)).catch(() => null);
    void statusRef.current.then(setStatus);
    return () => abortRef.current?.abort();
  }, []);

  useEffect(() => {
    if (state.busy) return;
    try { sessionStorage.setItem(STORE_KEY, JSON.stringify(state.messages)); } catch { /* full or off */ }
  }, [state.messages, state.busy]);

  const send = useCallback(async (text: string) => {
    const message = text.trim().slice(0, ADA_MAX_INPUT);
    if (!message || state.busy) return;
    const history = state.messages
      .filter((m) => !m.error && m.content)
      .slice(-ADA_MAX_TURNS)
      .map((m) => ({ role: m.role, content: m.content }));
    const user: AdaMessage = { id: newId(), role: "user", content: message };
    const reply: AdaMessage = { id: newId(), role: "assistant", content: "", streaming: true };
    dispatch({ t: "ask", user, reply });
    const ac = new AbortController();
    abortRef.current = ac;
    try {
      const res = await fetch("/api/ada", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message, history, page: window.location.pathname.slice(0, 200) }),
        signal: ac.signal,
      });
      if (!res.ok || !res.body) {
        dispatch({ t: "event", id: reply.id, e: { type: "error", message: res.status === 403 ? "Your account can't use Ada right now." : "Ada couldn't answer just now. Please try again." } });
      } else {
        for await (const e of ndjson(res.body)) dispatch({ t: "event", id: reply.id, e });
      }
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) {
        dispatch({ t: "event", id: reply.id, e: { type: "error", message: "The connection dropped. Please try again." } });
      }
    } finally {
      abortRef.current = null;
      dispatch({ t: "end", id: reply.id });
    }
  }, [state.busy, state.messages]);

  const stop = useCallback(() => abortRef.current?.abort(), []);
  const clear = useCallback(() => {
    abortRef.current?.abort();
    dispatch({ t: "clear" });
  }, []);

  return { status, messages: state.messages, busy: state.busy, send, stop, clear };
}
