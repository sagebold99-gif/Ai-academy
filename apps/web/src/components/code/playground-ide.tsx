"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Download, FolderOpen, Loader2, NotebookPen, Play, RotateCcw, Square, SquareTerminal, X } from "lucide-react";
import { CodeEditor } from "@/components/code/code-editor";
import { NotebookView } from "@/components/live/notebook-view";
import { OutputPanel, statusLabel, usePythonStatus, useRun } from "@/components/live/python-runner";
import { Button } from "@/components/ui/button";
import { pythonSession } from "@/lib/python/runner";
import { cn } from "@/lib/utils";

/** Small programs to start from. Each runs as it is, with nothing to install. */
export const EXAMPLES = [
  {
    id: "hello",
    label: "Hello, Python",
    code: `# Write Python here and press Run (or Ctrl+Enter).
# It runs in your browser, so nothing is sent to a server.

def greet(name: str) -> str:
    return f"Hello, {name}!"

for name in ["Asha", "Ravi", "Meera"]:
    print(greet(name))
`,
  },
  {
    id: "similarity",
    label: "Cosine similarity with numpy",
    code: `# How retrieval scores a match: cosine similarity between vectors.
import numpy as np

docs = {
    "refund policy": np.array([0.9, 0.1, 0.0]),
    "shipping times": np.array([0.1, 0.8, 0.2]),
    "return a product": np.array([0.8, 0.2, 0.1]),
}
query = np.array([0.85, 0.15, 0.05])  # "how do I get my money back?"

def cosine(a, b):
    return float(a @ b / (np.linalg.norm(a) * np.linalg.norm(b)))

for title, vec in sorted(docs.items(), key=lambda kv: -cosine(query, kv[1])):
    print(f"{cosine(query, vec):.3f}  {title}")
`,
  },
  {
    id: "pandas",
    label: "Eval results with pandas",
    code: `# A tiny eval report: accuracy and latency per model.
import pandas as pd

runs = pd.DataFrame({
    "model": ["small", "small", "large", "large", "large"],
    "correct": [1, 0, 1, 1, 1],
    "latency_ms": [120, 140, 480, 510, 460],
})
report = runs.groupby("model").agg(accuracy=("correct", "mean"), p50_ms=("latency_ms", "median"))
print(report)
`,
  },
  {
    id: "chart",
    label: "A chart with matplotlib",
    code: `# Charts appear under the output.
import matplotlib.pyplot as plt

chunk_sizes = [128, 256, 512, 1024]
recall = [0.61, 0.72, 0.78, 0.74]

plt.plot(chunk_sizes, recall, marker="o")
plt.xlabel("Chunk size (tokens)")
plt.ylabel("Recall@5")
plt.title("Retrieval recall by chunk size")
`,
  },
] as const;

const KEY = "academy:ide:code";
const START = EXAMPLES[0].code;

/** The editor's text, kept in this browser. Storage can be blocked (private windows), so it falls back to memory. */
let held: string | null = null;
const listeners = new Set<() => void>();
function readCode(): string {
  if (held !== null) return held;
  try { held = window.localStorage.getItem(KEY); } catch { /* blocked storage */ }
  held ??= START;
  return held;
}
function writeCode(v: string) {
  held = v;
  try { window.localStorage.setItem(KEY, v); } catch { /* blocked storage */ }
  listeners.forEach((fn) => fn());
}
function useCode(): [string, (v: string) => void] {
  const code = useSyncExternalStore((fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; }, readCode, () => START);
  return [code, writeCode];
}

type OpenNotebook = { url: string; name: string };

export function PlaygroundIde() {
  const [code, setCode] = useCode();
  const status = usePythonStatus();
  const { lines, setLines, busy, run } = useRun();
  const [tab, setTab] = useState<"code" | "notebook">("code");
  const [notebook, setNotebook] = useState<OpenNotebook | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // A notebook opened from the computer lives in a blob URL; free it when another is opened or the page closes.
  useEffect(() => () => { if (notebook) URL.revokeObjectURL(notebook.url); }, [notebook]);

  async function openFile(file: File) {
    setError(null);
    const name = file.name.toLowerCase();
    if (file.size > 5 * 1024 * 1024) return setError("That file is over 5 MB. Open a smaller .py or .ipynb file.");
    if (name.endsWith(".py") || name.endsWith(".txt")) {
      setCode(await file.text());
      setLines([]);
      setTab("code");
    } else if (name.endsWith(".ipynb")) {
      setNotebook({ url: URL.createObjectURL(file), name: file.name });
      setTab("notebook");
    } else {
      setError("Open a Python file (.py) or a Jupyter notebook (.ipynb).");
    }
  }

  function download() {
    const url = URL.createObjectURL(new Blob([code], { type: "text/x-python" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "playground.py";
    a.click();
    URL.revokeObjectURL(url);
  }

  function loadExample(id: string) {
    const ex = EXAMPLES.find((e) => e.id === id);
    if (!ex) return;
    const known = EXAMPLES.some((e) => e.code === code);
    if (!known && !window.confirm("Replace your code with this example? Download it first if you want to keep it.")) return;
    setCode(ex.code);
    setLines([]);
    setTab("code");
  }

  const tabClass = (on: boolean) =>
    cn("inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium [&_svg]:size-4",
      on ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground");

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <div role="tablist" aria-label="Playground view" className="inline-flex rounded-lg bg-muted p-1">
          <button type="button" role="tab" aria-selected={tab === "code"} className={tabClass(tab === "code")} onClick={() => setTab("code")}>
            <SquareTerminal /> Python file
          </button>
          <button type="button" role="tab" aria-selected={tab === "notebook"} className={tabClass(tab === "notebook")} onClick={() => setTab("notebook")}>
            <NotebookPen /> Notebook
          </button>
        </div>
        <input ref={fileRef} type="file" accept=".py,.ipynb,.txt" className="hidden"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) void openFile(f); e.target.value = ""; }} />
        <Button type="button" size="sm" variant="outline" onClick={() => fileRef.current?.click()}>
          <FolderOpen /> Open a file
        </Button>
        <label className="sr-only" htmlFor="playground-example">Load an example</label>
        <select id="playground-example" value="" onChange={(e) => loadExample(e.target.value)}
          className="h-8 rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <option value="" disabled>Load an example…</option>
          {EXAMPLES.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}
        </select>
        <span className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground">
          {(status === "loading" || status === "running") && <Loader2 className="size-3.5 animate-spin" />}
          {statusLabel(status)}
        </span>
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}

      {tab === "code" ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-2">
            <CodeEditor label="Python code" value={code} onChange={setCode} onRun={() => void run(code)} height="min(62vh, 560px)" />
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" size="sm" onClick={() => void run(code)} disabled={busy}>
                {busy ? <Loader2 className="animate-spin" /> : <Play />} Run
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => pythonSession().stop()} disabled={status === "off"}>
                <Square /> Stop
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={download}>
                <Download /> Download .py
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setLines([])} disabled={lines.length === 0}>
                <RotateCcw /> Clear output
              </Button>
            </div>
          </div>
          <div className="flex min-w-0 flex-col gap-2">
            <p className="text-sm font-medium">Output</p>
            {lines.length === 0 ? (
              <p className="rounded-md border border-dashed border-border p-4 text-sm text-muted-foreground">
                Press Run or Ctrl+Enter. The first run downloads Python into your browser (about 10 MB), then it is quick.
              </p>
            ) : (
              <OutputPanel lines={lines} className="max-h-[62vh] overflow-auto" />
            )}
          </div>
        </div>
      ) : notebook ? (
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-2 text-sm">
            <NotebookPen className="size-4 text-muted-foreground" />
            <span className="font-medium">{notebook.name}</span>
            <Button type="button" size="sm" variant="ghost" onClick={() => { setNotebook(null); }} aria-label="Close the notebook">
              <X />
            </Button>
          </div>
          <NotebookView key={notebook.url} src={notebook.url} fileName={notebook.name} />
        </div>
      ) : (
        <div className="rounded-lg border border-dashed border-border p-8 text-center">
          <p className="font-medium">Open a Jupyter notebook from your computer</p>
          <p className="mt-1 text-sm text-muted-foreground">It opens here and every cell runs in your browser. The file never leaves your computer.</p>
          <Button type="button" className="mt-4" onClick={() => fileRef.current?.click()}><FolderOpen /> Open a .ipynb file</Button>
        </div>
      )}
    </div>
  );
}
