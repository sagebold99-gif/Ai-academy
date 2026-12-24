"use client";
import { useRef, useState, useSyncExternalStore } from "react";
import { Loader2, Play, RotateCcw, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { pythonSession, type RunStatus } from "@/lib/python/runner";
import { cn } from "@/lib/utils";

export type OutputLine = { kind: "out" | "err" | "info" | "result"; text: string } | { kind: "image"; src: string };

/** Live status of the page's Python session. */
export function usePythonStatus(): RunStatus {
  const s = pythonSession();
  return useSyncExternalStore(s.subscribe, s.getStatus, () => "off" as RunStatus);
}

export function statusLabel(s: RunStatus): string {
  return s === "loading" ? "Starting Python…" : s === "running" ? "Running…" : s === "ready" ? "Python ready" : "Python starts on first run";
}

/** Runs code in the page's session and collects what it prints. */
export function useRun() {
  const [lines, setLines] = useState<OutputLine[]>([]);
  const [busy, setBusy] = useState(false);
  async function run(code: string) {
    setBusy(true);
    setLines([]);
    const add = (l: OutputLine) => setLines((prev) => [...prev, l].slice(-500));
    const r = await pythonSession().run(code, (e) => {
      if (e.type === "status") add({ kind: "info", text: e.text });
      else add({ kind: e.type === "stderr" ? "err" : "out", text: e.text });
    });
    if (r.result != null) add({ kind: "result", text: r.result });
    for (const src of r.images) add({ kind: "image", src: `data:image/png;base64,${src}` });
    setBusy(false);
    return r;
  }
  return { lines, setLines, busy, run };
}

export function OutputPanel({ lines, className }: { lines: OutputLine[]; className?: string }) {
  if (lines.length === 0) return null;
  return (
    <div className={cn("flex flex-col gap-2 rounded-md border border-border bg-muted/40 p-3", className)} aria-live="polite">
      {lines.map((l, i) =>
        l.kind === "image" ? (
          // eslint-disable-next-line @next/next/no-img-element -- a chart the code just drew, as a data URL
          <img key={i} src={l.src} alt="Chart drawn by the code" className="max-w-full rounded bg-white" />
        ) : (
          <pre
            key={i}
            className={cn(
              "whitespace-pre-wrap break-words font-mono text-[13px] leading-relaxed",
              l.kind === "err" && "text-destructive",
              l.kind === "info" && "text-xs text-muted-foreground",
            )}
          >
            {l.text}
          </pre>
        ),
      )}
    </div>
  );
}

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

/** Scratch pad: write Python, run it in the browser, see output and charts. */
export function PythonRunner({ initialCode, title = "Python scratch pad" }: { initialCode?: string | null; title?: string }) {
  const start = initialCode?.trim() ? initialCode : 'print("Hello from Python in your browser")\n';
  const [code, setCode] = useState(start);
  const status = usePythonStatus();
  const { lines, setLines, busy, run } = useRun();

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium">{title}</p>
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          {(status === "loading" || status === "running") && <Loader2 className="size-3.5 animate-spin" />}
          {statusLabel(status)}
        </p>
      </div>
      <CodeBox label={title} value={code} onChange={setCode} onRun={() => void run(code)} rows={12} />
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={() => void run(code)} disabled={busy}>
          {busy ? <Loader2 className="animate-spin" /> : <Play />} Run
        </Button>
        <Button size="sm" variant="outline" onClick={() => pythonSession().stop()} disabled={status === "off"}>
          <Square /> Stop
        </Button>
        <Button size="sm" variant="ghost" onClick={() => { setCode(start); setLines([]); }}>
          <RotateCcw /> Reset code
        </Button>
        <span className="text-xs text-muted-foreground">Ctrl+Enter runs. numpy, pandas and matplotlib load when you import them.</span>
      </div>
      <OutputPanel lines={lines} />
    </div>
  );
}
