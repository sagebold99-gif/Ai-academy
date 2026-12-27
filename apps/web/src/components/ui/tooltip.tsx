"use client";
import { cloneElement, isValidElement, useCallback, useEffect, useId, useRef, useState } from "react";
import { Info } from "lucide-react";
import { cn } from "@/lib/utils";

type Side = "top" | "bottom";

type TriggerProps = { "aria-describedby"?: string };

/**
 * A small accessible tooltip. The child must be one focusable element (a button or link); it gets
 * aria-describedby pointing at the tip, so screen readers read the tip after the element's own name.
 * Opens on mouse hover, on keyboard focus and on a tap (touch screens have no hover); Escape, a second tap or a tap
 * elsewhere closes it. No portal and no positioning library: the tip sits above (or below) the trigger.
 */
export function Tooltip({ content, children, side = "top", className }: {
  content: React.ReactNode;
  children: React.ReactElement<TriggerProps>;
  side?: Side;
  className?: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);
  const touched = useRef(false);
  const focusedByTap = useRef(false);

  // A tap outside closes a tip opened by a tap.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const onPointerEnter = useCallback((e: React.PointerEvent) => { if (e.pointerType === "mouse") setOpen(true); }, []);
  const onPointerLeave = useCallback((e: React.PointerEvent) => { if (e.pointerType === "mouse") setOpen(false); }, []);
  const onPointerDown = useCallback((e: React.PointerEvent) => { touched.current = e.pointerType !== "mouse"; }, []);
  const onFocus = useCallback(() => { if (touched.current) focusedByTap.current = true; setOpen(true); }, []);
  const onBlur = useCallback(() => setOpen(false), []);
  const onKeyDown = useCallback((e: React.KeyboardEvent) => { if (e.key === "Escape") setOpen(false); }, []);
  // A tap toggles. When the same tap also focused the button, focus already opened the tip, so keep it open.
  const onClick = useCallback(() => {
    if (!touched.current) return;
    touched.current = false;
    if (focusedByTap.current) { focusedByTap.current = false; return; }
    setOpen((o) => !o);
  }, []);

  if (!isValidElement(children)) return children;
  const own = children.props;
  // Only the description goes on the child; the events bubble up to the wrapper below.
  const trigger = cloneElement(children, { "aria-describedby": [own["aria-describedby"], id].filter(Boolean).join(" ") });

  return (
    <span ref={wrap} className={cn("relative inline-flex", className)}
      onPointerEnter={onPointerEnter} onPointerLeave={onPointerLeave} onPointerDownCapture={onPointerDown}
      onFocus={onFocus} onBlur={onBlur} onClick={onClick} onKeyDown={onKeyDown}>
      {trigger}
      <span id={id} role="tooltip" hidden={!open}
        className={cn(
          "pointer-events-none absolute left-1/2 z-50 w-max max-w-[min(18rem,calc(100vw-2rem))] -translate-x-1/2 rounded-md border border-border bg-card px-2.5 py-1.5 text-left text-xs font-normal normal-case leading-snug tracking-normal text-card-foreground shadow-md",
          side === "top" ? "bottom-full mb-2" : "top-full mt-2",
        )}>
        {content}
      </span>
    </span>
  );
}

/** A small "i" button that explains the thing next to it. `label` names what it explains, for screen readers. */
export function InfoTip({ label, content, side, className }: { label: string; content: React.ReactNode; side?: Side; className?: string }) {
  return (
    <Tooltip content={content} side={side}>
      <button type="button" aria-label={`About ${label}`}
        className={cn("inline-grid size-5 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", className)}>
        <Info className="size-3.5" aria-hidden />
      </button>
    </Tooltip>
  );
}

/** A term with a dotted underline that explains itself on hover, focus or tap, like "GST". */
export function TermTip({ children, content, side, className }: { children: React.ReactNode; content: React.ReactNode; side?: Side; className?: string }) {
  return (
    <Tooltip content={content} side={side}>
      <button type="button"
        className={cn("cursor-help rounded-sm underline decoration-dotted decoration-muted-foreground/60 underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", className)}>
        {children}
      </button>
    </Tooltip>
  );
}
