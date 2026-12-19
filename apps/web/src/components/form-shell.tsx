"use client";
import { createContext, useActionState, useContext, useEffect, useRef, useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { FieldError, Input, Label } from "@/components/ui/input";
import { idleState, type ActionState } from "@/lib/action-state";
import { cn } from "@/lib/utils";

type Errors = Record<string, string[] | undefined> | undefined;
const ErrorsCtx = createContext<Errors>(undefined);

type Props = {
  action: (prev: ActionState, fd: FormData) => Promise<ActionState>;
  children: React.ReactNode;
  submitLabel: string;
  pendingText?: string;
  className?: string;
  /** Clear the inputs after a successful submit (for "add" forms). */
  resetOnOk?: boolean;
  extraButtons?: React.ReactNode;
  size?: React.ComponentProps<typeof SubmitButton>["size"];
};

/** A form bound to a server action, with field errors and a status line. */
export function FormShell({ action, children, submitLabel, pendingText, className, resetOnOk, extraButtons, size }: Props) {
  const [state, formAction] = useActionState(action, idleState);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (resetOnOk && state.status === "ok") ref.current?.reset();
  }, [state, resetOnOk]);
  return (
    <ErrorsCtx.Provider value={state.status === "error" ? state.fieldErrors : undefined}>
      <form ref={ref} action={formAction} className={cn("flex flex-col gap-4", className)}>
        {children}
        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton size={size} pendingText={pendingText ?? "Saving…"}>{submitLabel}</SubmitButton>
          {extraButtons}
          <p aria-live="polite" className={state.status === "error" ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>
            {state.status !== "idle" ? state.message : ""}
          </p>
        </div>
      </form>
    </ErrorsCtx.Provider>
  );
}

export function Field({ name, id, label, hint, children, className }: { name: string; id?: string; label: string; hint?: string; children: React.ReactNode; className?: string }) {
  const errors = useContext(ErrorsCtx)?.[name];
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <Label htmlFor={id ?? name}>{label}</Label>
      {children}
      {hint && !errors?.length && <p className="text-xs text-muted-foreground">{hint}</p>}
      <FieldError errors={errors} />
    </div>
  );
}

/** Browser's UTC offset, so datetime-local inputs are stored as the time the instructor meant. */
export function TzField() {
  const [tz, setTz] = useState("-330"); // IST until hydrated
  // eslint-disable-next-line react-hooks/set-state-in-effect -- read the browser clock after hydration
  useEffect(() => setTz(String(new Date().getTimezoneOffset())), []);
  return <input type="hidden" name="tz" value={tz} />;
}

/** Renders an ISO time in the viewer's own time zone (server renders IST first). */
export function LocalTime({ iso, className }: { iso: string; className?: string }) {
  const fmt = (tz?: string) =>
    new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: tz }).format(new Date(iso));
  const [text, setText] = useState(() => fmt("Asia/Kolkata"));
  // eslint-disable-next-line react-hooks/set-state-in-effect, react-hooks/exhaustive-deps -- browser zone after hydration
  useEffect(() => setText(fmt()), [iso]);
  return <time dateTime={iso} className={className}>{text}</time>;
}

/** <input type="datetime-local"> prefilled from an ISO time, shown in the viewer's own zone (IST until hydrated). */
export function IsoDateTimeInput({ id, name, iso, className }: { id: string; name: string; iso: string | null; className?: string }) {
  const toLocal = (tz?: string) => {
    if (!iso) return "";
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(new Date(iso));
    const v = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
    return `${v("year")}-${v("month")}-${v("day")}T${v("hour")}:${v("minute")}`;
  };
  const [value, setValue] = useState(() => toLocal("Asia/Kolkata"));
  // eslint-disable-next-line react-hooks/set-state-in-effect, react-hooks/exhaustive-deps -- browser zone after hydration
  useEffect(() => setValue(toLocal()), [iso]);
  return (
    <Input id={id} name={name} type="datetime-local" value={value} onChange={(e) => setValue(e.target.value)} className={className} />
  );
}
