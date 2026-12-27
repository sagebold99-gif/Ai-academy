"use client";
import { useLayoutEffect, useRef } from "react";

/** A plain code box: Tab indents, Ctrl/Cmd+Enter runs. With `grow` it is always as tall as its code, so no line hides. */
export function CodeBox({
  value,
  onChange,
  onRun,
  rows = 10,
  label,
  grow = false,
}: {
  value: string;
  onChange: (v: string) => void;
  onRun?: () => void;
  rows?: number;
  label: string;
  grow?: boolean;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const t = ref.current;
    if (!grow || !t) return;
    let width = -1;
    const fit = () => {
      width = t.clientWidth;
      t.style.height = "auto";
      t.style.height = `${t.scrollHeight + t.offsetHeight - t.clientHeight}px`;
    };
    fit();
    // Lines wrap differently at another width, and a box in a closed tab has no size until it opens.
    const seen = new ResizeObserver(() => { if (t.clientWidth !== width) fit(); });
    seen.observe(t);
    return () => seen.disconnect();
  }, [grow, value]);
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
      className={`w-full ${grow ? "resize-none overflow-hidden" : "resize-y"} rounded-md border border-input bg-background p-3 font-mono text-[13px] leading-relaxed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`}
    />
  );
}
