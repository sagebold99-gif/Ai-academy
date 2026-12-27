"use client";
import { useEffect, useMemo, useState } from "react";
import { Download, ExternalLink, Loader2, Play, PlayCircle } from "lucide-react";
import { Markdown } from "@/components/markdown";
import { Button, buttonVariants } from "@/components/ui/button";
import { parseNotebook, type Notebook, type NotebookCell } from "@/lib/lms/live-materials";
import { CodeBox, OutputPanel, useRun, type OutputLine } from "./python-runner";

function savedOutputs(cell: NotebookCell): OutputLine[] {
  return cell.outputs.map((o) => (o.kind === "image" ? { kind: "image", src: o.src } : { kind: o.error ? "err" : "out", text: o.text }));
}

/** `index` is the cell's place in the notebook; `number` counts code cells only, which is what people say out loud. */
function CodeCell({ cell, index, number, runAllTick }: { cell: NotebookCell; index: number; number: number; runAllTick: { n: number; done: (i: number) => void } | null }) {
  const [code, setCode] = useState(cell.source);
  const { lines, busy, run } = useRun();
  const [ran, setRan] = useState(false);

  // "Run all" asks each cell in turn.
  useEffect(() => {
    if (!runAllTick || runAllTick.n !== index) return;
    let live = true;
    void (async () => {
      setRan(true);
      await run(code);
      if (live) runAllTick.done(index);
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per "Run all" turn
  }, [runAllTick?.n]);

  const shown = ran ? lines : savedOutputs(cell);
  return (
    <div className="flex gap-2">
      <span className="w-10 shrink-0 pt-2 text-right font-mono text-xs text-muted-foreground">[{number}]</span>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <CodeBox label={`Code cell ${number}`} value={code} onChange={setCode} onRun={() => { setRan(true); void run(code); }} rows={2} grow />
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => { setRan(true); void run(code); }} disabled={busy}>
            {busy ? <Loader2 className="animate-spin" /> : <Play />} Run
          </Button>
          {!ran && cell.outputs.length > 0 && <span className="text-xs text-muted-foreground">Saved output from the notebook</span>}
        </div>
        <OutputPanel lines={shown} />
      </div>
    </div>
  );
}

/**
 * Shows a Jupyter notebook inside the page; every code cell runs in the browser's Python session.
 * Give `src` to load it from a URL, or `text` for a file the learner opened from their own computer.
 */
export function NotebookView({ src, text, fileName, colabUrl, downloadName }: { src?: string; text?: string; fileName?: string | null; colabUrl?: string | null; downloadName?: string | null }) {
  const [fetched, setNb] = useState<Notebook | null>(null);
  const opened = useMemo(() => (text != null ? parseNotebook(text, fileName ?? "notebook.ipynb") : null), [text, fileName]);
  const nb = opened ?? fetched;
  const [error, setError] = useState<string | null>(null);
  const [turn, setTurn] = useState<number | null>(null);

  useEffect(() => {
    if (text != null || !src) return;
    let live = true;
    fetch(src)
      .then(async (r) => {
        if (!r.ok) throw new Error("The notebook could not be loaded. Refresh the page and try again.");
        const body = await r.text();
        if (live) setNb(parseNotebook(body, fileName ?? "notebook.ipynb"));
      })
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : "The notebook could not be loaded"));
    return () => { live = false; };
  }, [src, text, fileName]);

  const codeIdx = nb ? nb.cells.map((c, i) => (c.type === "code" ? i : -1)).filter((i) => i >= 0) : [];
  const runAll = () => setTurn(codeIdx[0] ?? null);
  const tick = turn == null ? null : {
    n: turn,
    done: (i: number) => setTurn(codeIdx[codeIdx.indexOf(i) + 1] ?? null),
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={runAll} disabled={!nb || turn != null || codeIdx.length === 0}>
          {turn != null ? <Loader2 className="animate-spin" /> : <PlayCircle />} Run all
        </Button>
        {colabUrl && (
          <a href={colabUrl} target="_blank" rel="noopener noreferrer" className={buttonVariants({ size: "sm", variant: "outline" })}>
            Open in Colab <ExternalLink />
          </a>
        )}
        {downloadName && src && (
          <a href={src} download={downloadName} className={buttonVariants({ size: "sm", variant: "ghost" })}>
            <Download /> Download .ipynb
          </a>
        )}
        {downloadName && !colabUrl && <span className="text-xs text-muted-foreground">To use Colab, download it, then File, Upload notebook in Colab.</span>}
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      {!nb && !error && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Loading the notebook…</p>}
      {nb && nb.language !== "python" && <p className="text-sm text-muted-foreground">This notebook is written in {nb.language}. Only Python cells can run here.</p>}
      {nb?.cells.map((c, i) =>
        c.type === "markdown" ? (
          <div key={i} className="pl-12"><Markdown>{c.source}</Markdown></div>
        ) : c.type === "code" ? (
          <CodeCell key={i} cell={c} index={i} number={codeIdx.indexOf(i) + 1} runAllTick={tick} />
        ) : (
          <pre key={i} className="ml-12 whitespace-pre-wrap rounded-md bg-muted/40 p-3 text-sm">{c.source}</pre>
        ),
      )}
    </div>
  );
}
