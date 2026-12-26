"use client";
import { useRef } from "react";

/** A plain code box: Tab indents, Ctrl/Cmd+Enter runs. */
export function CodeBox({
  value,
  onChange,
  onRun,
  rows = 10,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  onRun?: () => void;
  rows?: number;
  label: string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  return (
    <textarea
      ref={ref}
      aria-label={label}
      value={value}
      rows={rows}
      spellCheck={false}
      autoCapitalize="off"
      autoCorrect="off"
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
          e.preventDefault();
          onRun?.();
        } else if (e.key === "Tab" && !e.shiftKey) {
          e.preventDefault();
          const t = e.currentTarget;
          const { selectionStart: a, selectionEnd: b } = t;
          const next = `${value.slice(0, a)}    ${value.slice(b)}`;
          onChange(next);
          requestAnimationFrame(() => ref.current?.setSelectionRange(a + 4, a + 4));
        }
      }}
      className="w-full resize-y rounded-md border border-input bg-background p-3 font-mono text-[13px] leading-relaxed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    />
  );
}
