/**
 * In-browser Python for live classes: Pyodide (CPython compiled to WebAssembly) in a Web Worker.
 * Nothing runs on our servers, so it costs nothing on Vercel and can't touch the database.
 * Pyodide loads from the jsDelivr CDN only when someone presses Run (about 10 MB the first time, then cached).
 * One Python session per page: notebook cells and the scratch pad share variables, like one Jupyter kernel.
 * Stop ends the worker, which is the only way to halt a runaway loop; the next Run starts a fresh session.
 */

import { WorkerSession } from "@/lib/code/session";

export const PYODIDE_VERSION = "314.0.8";
export const PYODIDE_INDEX = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`;

export type { RunEvent, RunResult, RunStatus } from "@/lib/code/session";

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
      // Our browser's matplotlib warns about its own chart drawing; nothing in the learner's code is wrong.
      "warnings.filterwarnings('ignore', message='The [xy] parameter as float was deprecated')",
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

let session: WorkerSession | null = null;
/** The page's one Python session (browser only). */
export function pythonSession(): WorkerSession {
  // Pyodide 314 needs a module worker (classic workers are refused).
  session ??= new WorkerSession(WORKER_SOURCE, "module", "academy-python");
  return session;
}
