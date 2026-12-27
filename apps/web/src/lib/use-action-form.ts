"use client";
import { unstable_isUnrecognizedActionError as isStaleAction } from "next/navigation";
import { useActionState, useCallback, useLayoutEffect, useRef } from "react";
import { idleState, type ActionState } from "@/lib/action-state";

type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
type Snapshot = { el: Control; value: string; checked: boolean; selected: boolean[] }[];

/** Shown when the site was deployed after this page was opened. */
export const STALE_PAGE = "Not saved: the site was updated after you opened this page. Copy any long text, reload the page and save again.";

/** Sent on the <form> after its action succeeds, so parts of the form can react (autosave clears its draft). */
export const ACTION_OK_EVENT = "action-ok";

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
      try {
        return await action(prev, fd);
      } catch (e) {
        // The tab was opened before a deploy, so the server no longer knows this form. Nothing was saved; keep the
        // typed values on screen instead of replacing the page with the error screen.
        if (isStaleAction(e)) return { status: "error", message: STALE_PAGE } satisfies ActionState;
        throw e;
      }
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
    if (state.status === "ok") ref.current?.dispatchEvent(new Event(ACTION_OK_EVENT));
  }, [state, resetOnOk]);
  return [state, formAction, ref, pending] as const;
}
