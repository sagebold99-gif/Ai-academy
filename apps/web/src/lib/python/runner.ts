/**
 * In-browser Python for live classes: Pyodide (CPython compiled to WebAssembly) in a Web Worker.
 * Nothing runs on our servers, so it costs nothing on Vercel and can't touch the database.
 * Pyodide loads from the jsDelivr CDN only when someone presses Run (about 10 MB the first time, then cached).
 * One Python session per page: notebook cells and the scratch pad share variables, like one Jupyter kernel.
 * Stop ends the worker, which is the only way to halt a runaway loop; the next Run starts a fresh session.
 */

export const PYODIDE_VERSION = "314.0.8";
export const PYODIDE_INDEX = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`;

export type RunStatus = "off" | "loading" | "ready" | "running";
export type RunEvent = { type: "stdout" | "stderr" | "status"; text: string };
export type RunResult = { ok: boolean; result: string | null; images: string[] };

/** The worker's code. Pyodide 314 needs a module worker (classic workers are refused). */
export const WORKER_SOURCE = `
const INDEX = ${JSON.stringify(PYODIDE_INDEX)};
let booting = null;
function boot() {
  if (!booting) booting = (async () => {
    const mod = await import(INDEX + "pyodide.mjs");
    const py = await mod.loadPyodide({ indexURL: INDEX });
    py.runPython([
      "import os, warnings",
      "os.environ['MPLBACKEND'] = 'AGG'",
      "warnings.filterwarnings('ignore', message='.*non-interactive.*')",
    ].join("\\n"));
    return py;
  })();
  return booting;
}
const FIGS = [
  "def __academy_figs():",
  "    import sys, json",
  "    if 'matplotlib.pyplot' not in sys.modules: return '[]'",
  "    import matplotlib.pyplot as plt, io, base64",
  "    out = []",
  "    for n in plt.get_fignums():",
  "        b = io.BytesIO(); plt.figure(n).savefig(b, format='png', bbox_inches='tight')",
  "        out.append(base64.b64encode(b.getvalue()).decode())",
  "    plt.close('all')",
  "    return json.dumps(out)",
  "__academy_figs()",
].join("\\n");
const RUN = [
  "from pyodide.code import eval_code_async as __academy_eval",
  "__academy_r = await __academy_eval(__academy_src, globals())",
  "None if __academy_r is None else repr(__academy_r)",
].join("\\n");
// Keep the learner's own frames: drop Pyodide's internal ones above the last "<exec>" frame.
function tidy(msg) {
  const lines = msg.split("\\n");
  let last = -1;
  lines.forEach((l, i) => { if (l.includes('File "<exec>"')) last = i; });
  return last > 0 ? ["Traceback (most recent call last):", ...lines.slice(last)].join("\\n").trimEnd() : msg.trimEnd();
}
self.onmessage = async (e) => {
  const { id, type, code } = e.data || {};
  let py;
  try {
    py = await boot();
  } catch (err) {
    self.postMessage({ id, type: "done", ok: false, error: "Python could not load: " + String(err && err.message || err) });
    return;
  }
  if (type === "boot") { self.postMessage({ id, type: "done", ok: true, result: null, images: [] }); return; }
  py.setStdout({ batched: (s) => self.postMessage({ id, type: "stdout", text: s + "\\n" }) });
  py.setStderr({ batched: (s) => self.postMessage({ id, type: "stderr", text: s + "\\n" }) });
  try {
    await py.loadPackagesFromImports(code, {
      messageCallback: (m) => self.postMessage({ id, type: "status", text: m }),
      errorCallback: (m) => self.postMessage({ id, type: "stderr", text: m + "\\n" }),
    });
    py.globals.set("__academy_src", code);
    const result = await py.runPythonAsync(RUN);
    const images = JSON.parse(py.runPython(FIGS));
    self.postMessage({ id, type: "done", ok: true, result: result ?? null, images });
  } catch (err) {
    self.postMessage({ id, type: "stderr", text: tidy(String(err && err.message || err)) + "\\n" });
    let images = [];
    try { images = JSON.parse(py.runPython(FIGS)); } catch {}
    self.postMessage({ id, type: "done", ok: false, result: null, images });
  }
};
`;

type Pending = { onEvent: (e: RunEvent) => void; resolve: (r: RunResult) => void };

class PythonSession {
  private worker: Worker | null = null;
  private seq = 0;
  private pending = new Map<number, Pending>();
  private queue: Promise<unknown> = Promise.resolve();
  private listeners = new Set<() => void>();
  private generation = 0;
  status: RunStatus = "off";
  booted = false;

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getStatus = () => this.status;

  private set(s: RunStatus) {
    this.status = s;
    this.listeners.forEach((fn) => fn());
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    const url = URL.createObjectURL(new Blob([WORKER_SOURCE], { type: "text/javascript" }));
    const w = new Worker(url, { type: "module", name: "academy-python" });
    URL.revokeObjectURL(url);
    w.onmessage = (e: MessageEvent) => {
      const msg = e.data as { id: number; type: string; text?: string; ok?: boolean; result?: string | null; images?: string[]; error?: string };
      const p = this.pending.get(msg.id);
      if (!p) return;
      if (msg.type === "done") {
        this.pending.delete(msg.id);
        if (msg.error) p.onEvent({ type: "stderr", text: `${msg.error}\n` });
        p.resolve({ ok: !!msg.ok, result: msg.result ?? null, images: msg.images ?? [] });
      } else {
        p.onEvent({ type: msg.type as RunEvent["type"], text: msg.text ?? "" });
      }
    };
    w.onerror = (e) => {
      for (const [id, p] of this.pending) {
        p.onEvent({ type: "stderr", text: `Python stopped: ${e.message || "the worker failed"}\n` });
        p.resolve({ ok: false, result: null, images: [] });
        this.pending.delete(id);
      }
      this.reset();
    };
    this.worker = w;
    return w;
  }

  private send(type: "boot" | "run", code: string, onEvent: (e: RunEvent) => void): Promise<RunResult> {
    const id = ++this.seq;
    const w = this.ensureWorker();
    return new Promise<RunResult>((resolve) => {
      this.pending.set(id, { onEvent, resolve });
      w.postMessage({ id, type, code });
    });
  }

  /** Runs code after anything already queued. Loads Python first if needed. */
  run(code: string, onEvent: (e: RunEvent) => void): Promise<RunResult> {
    const gen = this.generation;
    const job = this.queue.then(async (): Promise<RunResult> => {
      // Stop pressed after this was queued (for example during "Run all"): skip it.
      if (gen !== this.generation) return { ok: false, result: null, images: [] };
      if (!this.booted) {
        this.set("loading");
        const boot = await this.send("boot", "", onEvent);
        if (!boot.ok) {
          this.reset();
          return boot;
        }
        this.booted = true;
      }
      this.set("running");
      const r = await this.send("run", code, onEvent);
      if (this.worker) this.set("ready");
      return r;
    });
    this.queue = job.catch(() => undefined);
    return job;
  }

  /** Ends the worker: halts any running code and clears every variable. */
  stop() {
    const waiting = [...this.pending.values()];
    this.pending.clear();
    this.reset();
    for (const p of waiting) {
      p.onEvent({ type: "stderr", text: "Stopped. Python will start fresh on the next run.\n" });
      p.resolve({ ok: false, result: null, images: [] });
    }
  }

  private reset() {
    this.generation++;
    this.worker?.terminate();
    this.worker = null;
    this.booted = false;
    this.queue = Promise.resolve();
    this.set("off");
  }
}

let session: PythonSession | null = null;
/** The page's one Python session (browser only). */
export function pythonSession(): PythonSession {
  session ??= new PythonSession();
  return session;
}
