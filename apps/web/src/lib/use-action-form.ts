"use client";
import { useActionState, useCallback, useLayoutEffect, useRef } from "react";
import { idleState, type ActionState } from "@/lib/action-state";

type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
type Snapshot = { el: Control; value: string; checked: boolean; selected: boolean[] }[];

const SKIP = new Set(["hidden", "file", "submit", "button", "reset", "image"]);

function take(form: HTMLFormElement | null): Snapshot | null {
  if (!form) return null;
  const out: Snapshot = [];
  for (const el of Array.from(form.elements)) {
    if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement)) continue;
    if (el instanceof HTMLInputElement && SKIP.has(el.type)) continue;
    out.push({
      el,
      value: el.value,
      checked: el instanceof HTMLInputElement ? el.checked : false,
      selected: el instanceof HTMLSelectElement ? Array.from(el.options, (o) => o.selected) : [],
    });
  }
  return out;
}

function restore(snap: Snapshot) {
  for (const { el, value, checked, selected } of snap) {
    if (!el.isConnected) continue; // the form was re-mounted (for example keyed to start fresh)
    if (el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio")) el.checked = checked;
    else if (el instanceof HTMLSelectElement && el.multiple) Array.from(el.options).forEach((o, i) => (o.selected = selected[i] ?? false));
    else el.value = value;
  }
}

/**
 * useActionState for a <form action>, without losing what the person typed.
 *
 * React resets a form after its action finishes, which wipes typed text when the server answers with a
 * validation error (bug B3) and clears controlled ticks and radios that a reset can't see (bug B21). This takes a
 * snapshot of the form's controls when it is submitted and puts it back after an error, and after a success too
 * unless `resetOnOk` asks for a cleared form (for "add" forms).
 */
export function useActionForm<T = unknown>(
  action: (prev: ActionState, fd: FormData) => Promise<ActionState<T>>,
  { resetOnOk = false }: { resetOnOk?: boolean } = {},
) {
  const ref = useRef<HTMLFormElement>(null);
  const snap = useRef<Snapshot | null>(null);
  const wrapped = useCallback(
    async (prev: ActionState, fd: FormData) => {
      snap.current = take(ref.current);
      return action(prev, fd);
    },
    [action],
  );
  const [state, formAction, pending] = useActionState(wrapped, idleState as ActionState);
  // Layout effect: runs after React's reset in the same commit, before the browser paints.
  useLayoutEffect(() => {
    const s = snap.current;
    if (!s || state.status === "idle") return;
    snap.current = null;
    if (state.status === "error" || !resetOnOk) restore(s);
  }, [state, resetOnOk]);
  return [state, formAction, ref, pending] as const;
}
