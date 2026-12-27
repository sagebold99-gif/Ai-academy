"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import { Textarea } from "@/components/ui/input";
import { ACTION_OK_EVENT } from "@/lib/use-action-form";
import { clearDraft, DRAFT_DEBOUNCE_MS, draftKey, readDraft, writeDraft, type DraftRef } from "@/lib/drafts";
import { cn } from "@/lib/utils";

export type DraftStatus = "idle" | "saving" | "saved" | "off";

/**
 * Saves `value` to this browser 800 ms after the last change. Returns the status for a "Saved" line, the draft found
 * when the page loaded (null if none) and `clear` for after a successful submit.
 */
export function useDraft(ref: DraftRef | null, value: string, baseline = "") {
  const key = ref ? draftKey(ref) : null;
  const [status, setStatus] = useState<DraftStatus>("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const first = useRef(true); // the first value is what the page loaded with, not typing

  useEffect(() => {
    if (!key) return;
    if (first.current) { first.current = false; return; }
    if (timer.current) clearTimeout(timer.current);
    // Back to what the server has (or empty): nothing to keep.
    if (value === baseline || !value.trim()) {
      clearDraft(key);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the indicator follows the text
      setStatus("idle");
      return;
    }
    setStatus("saving");
    timer.current = setTimeout(() => setStatus(writeDraft(key, value) ? "saved" : "off"), DRAFT_DEBOUNCE_MS);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [key, value, baseline]);

  const clear = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    if (key) clearDraft(key);
    setStatus("idle");
  }, [key]);

  const read = useCallback(() => (key ? readDraft(key) : null), [key]);
  return { status, clear, read };
}

/** The small line beside a box: "Draft saved in this browser". Says nothing while idle. */
export function DraftIndicator({ status, className }: { status: DraftStatus; className?: string }) {
  return (
    <span aria-live="polite" className={cn("inline-flex items-center gap-1 text-[11px] text-muted-foreground", className)}>
      {status === "saving" && "Saving draft…"}
      {status === "saved" && <><Check className="size-3 text-success" aria-hidden /> Draft saved in this browser</>}
      {status === "off" && "This browser won't keep a draft"}
    </span>
  );
}

/**
 * A textarea in a server-action form that keeps unsent text in this browser. On load, a draft that differs from the
 * saved text is put back with a note and a Discard button. The draft is removed once the form saves (the form's
 * useActionForm sends ACTION_OK_EVENT), or when the text goes back to what was saved.
 */
export function AutosaveTextarea({ draft, defaultValue = "", className, ...props }: Omit<React.ComponentProps<"textarea">, "defaultValue"> & {
  draft: DraftRef;
  defaultValue?: string;
}) {
  const el = useRef<HTMLTextAreaElement>(null);
  const [value, setValue] = useState(defaultValue);
  const [baseline, setBaseline] = useState(defaultValue);
  const [restored, setRestored] = useState(false);
  const { status, clear, read } = useDraft(draft, value, baseline);

  // Put back a draft from this browser once, after hydration.
  useEffect(() => {
    const d = read();
    if (d !== null && d !== defaultValue && el.current) {
      el.current.value = d;
      setValue(d);
      setRestored(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per mount
  }, []);

  // Clear after a successful save of the form this box is in.
  useEffect(() => {
    const form = el.current?.form;
    if (!form) return;
    const onOk = () => { clear(); setBaseline(el.current?.value ?? ""); setRestored(false); };
    form.addEventListener(ACTION_OK_EVENT, onOk);
    return () => form.removeEventListener(ACTION_OK_EVENT, onOk);
  }, [clear]);

  const discard = () => {
    if (el.current) el.current.value = baseline;
    clear();
    setValue(baseline);
    setRestored(false);
  };

  return (
    <>
      {restored && (
        <p className="flex flex-wrap items-center gap-2 rounded-md border border-warning/40 bg-warning/10 px-3 py-1.5 text-xs" role="status">
          Your unsaved draft from this browser is back in the box. Save to keep it.
          <button type="button" onClick={discard} className="font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            Discard draft
          </button>
        </p>
      )}
      <Textarea ref={el} defaultValue={defaultValue} className={className} {...props}
        onChange={(e) => { props.onChange?.(e); setValue(e.target.value); }} />
      <DraftIndicator status={status} />
    </>
  );
}
