"use client";
import { useRef, useState, useSyncExternalStore } from "react";
import { Download, FolderOpen, Loader2, NotebookPen, Play, RotateCcw, Square, SquareTerminal, X } from "lucide-react";
import { CodeEditor } from "@/components/code/code-editor";
import { NotebookView } from "@/components/live/notebook-view";
import { OutputPanel, statusLabel, useRun, useRunStatus } from "@/components/live/python-runner";
import { Button } from "@/components/ui/button";
import { LANGUAGES, findLanguage, language, type LanguageId } from "@/lib/code/languages";
import { EXAMPLES } from "@/lib/code/examples";
import { sessionFor } from "@/lib/code/sessions";
import { cn } from "@/lib/utils";

/** The editor's text for each language, kept in this browser. Python keeps its first key so earlier code survives. */
const keyFor = (lang: LanguageId) => (lang === "python" ? "academy:ide:code" : `academy:ide:code:${lang}`);
const LANG_KEY = "academy:ide:lang";
const startFor = (lang: LanguageId) => EXAMPLES.find((e) => e.lang === lang)!.code;

// Storage can be blocked (private windows), so everything falls back to memory.
const held = new Map<string, string>();
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
function read(key: string): string | null {
  if (held.has(key)) return held.get(key)!;
  let v: string | null = null;
  try { v = window.localStorage.getItem(key); } catch { /* blocked storage */ }
  if (v !== null) held.set(key, v);
  return v;
}
function write(key: string, v: string) {
  held.set(key, v);
  try { window.localStorage.setItem(key, v); } catch { /* blocked storage */ }
  listeners.forEach((fn) => fn());
}

/** The language shown: ?lang= in the address on first load (as lesson links use), then the last one picked. */
let fromUrl: LanguageId | null | undefined;
function readLang(): LanguageId {
  if (fromUrl === undefined) {
    const q = new URLSearchParams(window.location.search).get("lang");
    fromUrl = q ? findLanguage(q)?.id ?? null : null;
    // Remember it without notifying: this runs while React reads the value.
    if (fromUrl) {
      held.set(LANG_KEY, fromUrl);
      try { window.localStorage.setItem(LANG_KEY, fromUrl); } catch { /* blocked storage */ }
    }
  }
  return findLanguage(read(LANG_KEY) ?? "")?.id ?? "python";
}
function useLang(): [LanguageId, (l: LanguageId) => void] {
  return [useSyncExternalStore(subscribe, readLang, () => "python" as LanguageId), (l) => write(LANG_KEY, l)];
}
function useCode(lang: LanguageId): [string, (v: string) => void] {
  const code = useSyncExternalStore(subscribe, () => read(keyFor(lang)) ?? startFor(lang), () => startFor(lang));
  return [code, (v) => write(keyFor(lang), v)];
}

const FIRST_RUN: Record<LanguageId, string> = {
  python: "The first run downloads Python into your browser (about 10 MB), then it is quick.",
  javascript: "JavaScript runs straight away. Use console.log to print, and await works at the top level.",
  typescript: "The first run downloads the TypeScript compiler (about 2 MB). Types are removed, not checked.",
  sql: "SQLite runs in your browser (the first run downloads about 1 MB). Tables stay until you press Stop.",
  postgres: "PostgreSQL 19 with pgvector runs in your browser (the first run downloads about 6 MB). Tables stay until you press Stop.",
};

type OpenNotebook = { text: string; name: string };

export function PlaygroundIde() {
  const [lang, setLang] = useLang();
  const info = language(lang);
  const [code, setCode] = useCode(lang);
  const status = useRunStatus(lang);
  // One output list per language, so switching back shows what that language printed.
  const runners = {
    python: useRun("python"),
    javascript: useRun("javascript"),
    typescript: useRun("typescript"),
    sql: useRun("sql"),
    postgres: useRun("postgres"),
  };
  const { lines, setLines, busy, run } = runners[lang];
  const [tab, setTab] = useState<"code" | "notebook">("code");
  const [notebook, setNotebook] = useState<OpenNotebook | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  async function openFile(file: File) {
    setError(null);
    const name = file.name.toLowerCase();
    if (file.size > 5 * 1024 * 1024) return setError("That file is over 5 MB. Open a smaller code file or notebook.");
    const byExt = LANGUAGES.find((l) => name.endsWith(`.${l.ext}`));
    if (byExt || name.endsWith(".txt")) {
      const target = byExt?.id ?? lang;
      const text = await file.text();
      setLang(target);
      write(keyFor(target), text);
      runners[target].setLines([]);
      setTab("code");
    } else if (name.endsWith(".ipynb")) {
      setNotebook({ text: await file.text(), name: file.name });
      setTab("notebook");
    } else {
      setError("Open a .py, .js, .ts or .sql file, or a Jupyter notebook (.ipynb).");
    }
  }

  function download() {
    const url = URL.createObjectURL(new Blob([code], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `playground.${info.ext}`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function loadExample(id: string) {
    const ex = EXAMPLES.find((e) => e.id === id);
    if (!ex) return;
    const current = read(keyFor(ex.lang)) ?? startFor(ex.lang);
    const known = EXAMPLES.some((e) => e.code === current);
    if (!known && !window.confirm(`Replace your ${language(ex.lang).label} code with this example? Download it first if you want to keep it.`)) return;
    setLang(ex.lang);
    write(keyFor(ex.lang), ex.code);
    runners[ex.lang].setLines([]);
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
            <SquareTerminal /> Code
          </button>
          <button type="button" role="tab" aria-selected={tab === "notebook"} className={tabClass(tab === "notebook")} onClick={() => setTab("notebook")}>
            <NotebookPen /> Notebook
          </button>
        </div>
        {tab === "code" && (
          <>
            <label className="sr-only" htmlFor="playground-language">Language</label>
            <select id="playground-language" value={lang} onChange={(e) => setLang(e.target.value as LanguageId)}
              className="h-8 rounded-md border border-input bg-background px-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              {LANGUAGES.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
            </select>
          </>
        )}
        <input ref={fileRef} type="file" accept=".py,.js,.ts,.sql,.ipynb,.txt" className="hidden"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) void openFile(f); e.target.value = ""; }} />
        <Button type="button" size="sm" variant="outline" onClick={() => fileRef.current?.click()}>
          <FolderOpen /> Open a file
        </Button>
        <label className="sr-only" htmlFor="playground-example">Load an example</label>
        <select id="playground-example" value="" onChange={(e) => loadExample(e.target.value)}
          className="h-8 rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <option value="" disabled>Load an example…</option>
          {LANGUAGES.map((l) => (
            <optgroup key={l.id} label={l.label}>
              {EXAMPLES.filter((e) => e.lang === l.id).map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}
            </optgroup>
          ))}
        </select>
        <span className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground">
          {(status === "loading" || status === "running") && <Loader2 className="size-3.5 animate-spin" />}
          {tab === "code" ? statusLabel(status, lang) : "Notebooks run Python"}
        </span>
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}

      {tab === "code" ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-2">
            <CodeEditor key={lang} language={info.monaco} label={`${info.label} code`} value={code} onChange={setCode} onRun={() => void run(code)} height="min(62vh, 560px)" />
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" size="sm" onClick={() => void run(code)} disabled={busy}>
                {busy ? <Loader2 className="animate-spin" /> : <Play />} Run
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => sessionFor(lang).stop()} disabled={status === "off"}>
                <Square /> Stop
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={download}>
                <Download /> Download .{info.ext}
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
                Press Run or Ctrl+Enter. {FIRST_RUN[lang]}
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
          <NotebookView key={`${notebook.name}:${notebook.text.length}`} text={notebook.text} fileName={notebook.name} />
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
