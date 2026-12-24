"use client";
import { useMemo } from "react";
import { CheckCircle2, CircleAlert } from "lucide-react";
import type { ActionState } from "@/lib/action-state";
import { cn } from "@/lib/utils";

const clock = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", second: "2-digit" });

/**
 * The result line next to a form's submit button. A success shows a green tick and the time, so it stands out and
 * changes on every save, also when the message is the same as last time.
 */
export function FormStatus({ state, message }: { state: ActionState; message?: string }) {
  // One time per result: every submit returns a new state object. "idle" renders nothing, so the server never formats it.
  const at = useMemo(() => (state.status === "ok" ? clock.format(new Date()) : null), [state]);
  const text = state.status === "idle" ? "" : (message ?? state.message);
  const Icon = state.status === "ok" ? CheckCircle2 : CircleAlert;
  return (
    <p
      aria-live="polite"
      className={cn(
        "flex items-center gap-2 text-sm",
        text && "rounded-md border px-3 py-1.5 font-medium",
        text && state.status === "ok" && "border-success/40 bg-success/10",
        text && state.status === "error" && "border-destructive/40 bg-destructive/5 text-destructive",
      )}
    >
      {text && (
        <>
          <Icon aria-hidden className={cn("size-4 shrink-0", state.status === "ok" && "text-success")} />
          <span>
            {text}
            {at && <span className="font-normal text-muted-foreground"> · {at}</span>}
          </span>
        </>
      )}
    </p>
  );
}
