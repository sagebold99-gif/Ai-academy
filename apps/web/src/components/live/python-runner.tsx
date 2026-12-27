"use client";
import { useState, useSyncExternalStore } from "react";
import { Loader2, Play, RotateCcw, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CodeEditor } from "@/components/code/code-editor";
import { language, type LanguageId } from "@/lib/code/languages";
import type { RunStatus } from "@/lib/code/session";
import { sessionFor } from "@/lib/code/sessions";
import { pythonSession } from "@/lib/python/runner";
import { cn } from "@/lib/utils";

/** Kept here too so existing imports from this file still work. */
export { CodeBox } from "@/components/code/code-box";

export type OutputLine = { kind: "out" | "err" | "info" | "result"; text: string } | { kind: "image"; src: string };

/** Live status of the page's session for a language (Python unless told otherwise). */
export function useRunStatus(lang: LanguageId = "python"): RunStatus {
  const s = sessionFor(lang);
  return useSyncExternalStore(s.subscribe, s.getStatus, () => "off" as RunStatus);
}

/** Kept for existing callers: the Python session's status. */
export function usePythonStatus(): RunStatus {
  return useRunStatus("python");
}

export function statusLabel(s: RunStatus, lang: LanguageId = "python"): string {
  const name = language(lang).label;
  return s === "loading" ? `Starting ${name}…` : s === "running" ? "Running…" : s === "ready" ? `${name} ready` : `${name} starts on first run`;
}

/** Runs code in the page's session for a language and collects what it prints. */
export function useRun(lang: LanguageId = "python") {
  const [lines, setLines] = useState<OutputLine[]>([]);
  const [busy, setBusy] = useState(false);
  async function run(code: string) {
    setBusy(true);
    setLines([]);
    const add = (l: OutputLine) => setLines((prev) => [...prev, l].slice(-500));
    let stdout = "";
    const r = await sessionFor(lang).run(code, (e) => {
      if (e.type === "status") add({ kind: "info", text: e.text });
      else add({ kind: e.type === "stderr" ? "err" : "out", text: e.text });
      if (e.type === "stdout") stdout += e.text;
    });
    if (r.result != null) add({ kind: "result", text: r.result });
    // "Loading numpy", "Loaded numpy" help while you wait; once the run ends only what the code printed stays.
    setLines((prev) => prev.filter((l) => l.kind !== "info"));
    for (const src of r.images) add({ kind: "image", src: `data:image/png;base64,${src}` });
    setBusy(false);
    return { ...r, stdout };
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
      <CodeEditor label={title} value={code} onChange={setCode} onRun={() => void run(code)} height={280} />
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
