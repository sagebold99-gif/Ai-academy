/**
 * One code-running session in a Web Worker (docs/coding-playground.md). Every language uses the same small protocol:
 * the page sends `{ id, type: "boot" | "run", code }`, the worker answers with `stdout`, `stderr` and `status`
 * messages, then one `done` message. Nothing runs on our servers. Stop ends the worker, the only sure way to halt an
 * endless loop; the next Run starts a fresh worker.
 */

export type RunStatus = "off" | "loading" | "ready" | "running";
export type RunEvent = { type: "stdout" | "stderr" | "status"; text: string };
export type RunResult = { ok: boolean; result: string | null; images: string[] };

type Pending = { onEvent: (e: RunEvent) => void; resolve: (r: RunResult) => void };

export class WorkerSession {
  private worker: Worker | null = null;
  private seq = 0;
  private pending = new Map<number, Pending>();
  private queue: Promise<unknown> = Promise.resolve();
  private listeners = new Set<() => void>();
  private generation = 0;
  status: RunStatus = "off";
  booted = false;

  /** `source` is the worker's code; `module` workers can `import()`, classic workers can `importScripts()`. */
  constructor(private source: string, private kind: "module" | "classic", private name: string) {}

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
    const url = URL.createObjectURL(new Blob([this.source], { type: "text/javascript" }));
    const w = new Worker(url, { type: this.kind, name: this.name });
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
        p.onEvent({ type: "stderr", text: `Stopped: ${e.message || "the worker failed"}\n` });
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

  /** Runs code after anything already queued. Loads the language first if needed. */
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

  /** Ends the worker: halts any running code and clears every variable or table. */
  stop() {
    const waiting = [...this.pending.values()];
    this.pending.clear();
    this.reset();
    for (const p of waiting) {
      p.onEvent({ type: "stderr", text: "Stopped. The next run starts fresh.\n" });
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
