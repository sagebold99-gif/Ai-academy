"use client";
import { createContext, useContext, useEffect, useState } from "react";
import { FormStatus } from "@/components/form-status";
import { SubmitButton } from "@/components/submit-button";
import { FieldError, Input, Label } from "@/components/ui/input";
import type { ActionState } from "@/lib/action-state";
import { useActionForm } from "@/lib/use-action-form";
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
  // Keeps typed values after an error (and after a save, unless resetOnOk); React's own reset clears "add" forms.
  const [state, formAction, ref] = useActionForm(action, { resetOnOk });
  return (
    <ErrorsCtx.Provider value={state.status === "error" ? state.fieldErrors : undefined}>
      <form ref={ref} action={formAction} className={cn("flex flex-col gap-4", className)}>
        {children}
        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton size={size} pendingText={pendingText ?? "Saving…"}>{submitLabel}</SubmitButton>
          {extraButtons}
          <FormStatus state={state} />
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

/**
 * Renders an ISO time in IST, like every other time on the site (bug B33: these used to switch to the browser's zone
 * after loading). A viewer whose browser is in another zone sees "IST" after it, so the time can't be misread.
 */
export function LocalTime({ iso, className }: { iso: string; className?: string }) {
  const text = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(new Date(iso));
  const [suffix, setSuffix] = useState("");
  useEffect(() => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the browser's zone is only known after hydration
    setSuffix(zone === "Asia/Kolkata" || zone === "Asia/Calcutta" ? "" : " IST");
  }, []);
  return <time dateTime={iso} className={className}>{text}{suffix}</time>;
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
