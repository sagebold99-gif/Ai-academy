/**
 * JavaScript and TypeScript in the learner's browser (docs/coding-playground.md). The code runs in a classic Web
 * Worker, so it can't touch the page, and `console.log` output comes back as text. TypeScript is turned into
 * JavaScript first by the official compiler (loaded from jsDelivr on the first TypeScript run, about 2 MB compressed),
 * which strips types but does not type-check. Each run gets a fresh scope; top-level `await` works.
 */
import { WorkerSession } from "@/lib/code/session";

export const TYPESCRIPT_VERSION = "6.0.3";
export const TYPESCRIPT_URL = `https://cdn.jsdelivr.net/npm/typescript@${TYPESCRIPT_VERSION}/lib/typescript.js`;

/** Turns any value into readable text, close to what Node prints. Shared by the worker and the tests. */
export const SHOW_SOURCE = String.raw`
function show(v, depth, inside) {
  depth = depth || 0;
  if (typeof v === "string") return inside ? "'" + v + "'" : v;
  if (v === null || v === undefined || typeof v === "number" || typeof v === "boolean") return String(v);
  if (typeof v === "bigint") return v + "n";
  if (typeof v === "function") return "[Function" + (v.name ? ": " + v.name : " (anonymous)") + "]";
  if (typeof v === "symbol") return v.toString();
  if (v instanceof Error) return v.name + ": " + v.message;
  if (v instanceof Date) return v.toISOString();
  if (depth > 3) return Array.isArray(v) ? "[Array]" : "[Object]";
  if (Array.isArray(v)) return v.length ? "[ " + v.map((x) => show(x, depth + 1, true)).join(", ") + " ]" : "[]";
  if (v instanceof Map) return "Map(" + v.size + ") { " + [...v].map(([k, x]) => show(k, depth + 1, true) + " => " + show(x, depth + 1, true)).join(", ") + " }";
  if (v instanceof Set) return "Set(" + v.size + ") { " + [...v].map((x) => show(x, depth + 1, true)).join(", ") + " }";
  const keys = Object.keys(v);
  if (!keys.length) return "{}";
  return "{ " + keys.map((k) => (/^[A-Za-z_$][\w$]*$/.test(k) ? k : "'" + k + "'") + ": " + show(v[k], depth + 1, true)).join(", ") + " }";
}`;

function workerSource(lang: "javascript" | "typescript"): string {
  return `
"use strict";
const LANG = ${JSON.stringify(lang)};
const TS_URL = ${JSON.stringify(TYPESCRIPT_URL)};
${SHOW_SOURCE}
function line(args) { return args.map((a) => show(a)).join(" ") + "\\n"; }
function table(data) {
  const rows = Array.isArray(data) ? data : Object.values(data || {});
  const cols = [...new Set(rows.flatMap((r) => (r && typeof r === "object" ? Object.keys(r) : ["Values"])))];
  const cell = (r, c) => (r && typeof r === "object" ? (c in r ? show(r[c], 1, true) : "") : show(r, 1, true));
  const head = ["(index)", ...cols];
  const body = rows.map((r, i) => [String(i), ...cols.map((c) => cell(r, c))]);
  const w = head.map((h, i) => Math.max(h.length, ...body.map((b) => b[i].length)));
  const fmt = (cells) => cells.map((x, i) => x.padEnd(w[i])).join(" | ").trimEnd();
  return [fmt(head), w.map((n) => "-".repeat(n)).join("-+-"), ...body.map(fmt)].join("\\n") + "\\n";
}
self.onmessage = async (e) => {
  const { id, type, code } = e.data || {};
  const post = (t, text) => self.postMessage({ id, type: t, text });
  const done = (ok, result) => self.postMessage({ id, type: "done", ok, result: result ?? null, images: [] });
  if (type === "boot") {
    if (LANG === "typescript" && typeof ts === "undefined") {
      post("status", "Loading TypeScript");
      try { importScripts(TS_URL); } catch (err) {
        self.postMessage({ id, type: "done", ok: false, error: "TypeScript could not load: " + (err && err.message || err) });
        return;
      }
    }
    done(true);
    return;
  }
  let src = code;
  if (LANG === "typescript") {
    const out = ts.transpileModule(code, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
      reportDiagnostics: true,
    });
    if (out.diagnostics && out.diagnostics.length) {
      for (const d of out.diagnostics) {
        const where = d.file && d.start != null ? d.file.getLineAndCharacterOfPosition(d.start) : null;
        post("stderr", (where ? "Line " + (where.line + 1) + ": " : "") + ts.flattenDiagnosticMessageText(d.messageText, "\\n") + "\\n");
      }
      done(false);
      return;
    }
    src = out.outputText.replace(/^export \\{\\};?\\s*$/m, "");
  }
  const say = (kind) => (...args) => post(kind, line(args));
  const fakeConsole = {
    log: say("stdout"), info: say("stdout"), debug: say("stdout"), warn: say("stderr"), error: say("stderr"),
    table: (d) => post("stdout", table(d)),
  };
  try {
    const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
    await new AsyncFunction("console", src)(fakeConsole);
    done(true);
  } catch (err) {
    post("stderr", (err && err.name ? err.name + ": " + err.message : String(err)) + "\\n");
    done(false);
  }
};
`;
}

/** The worker's code, for tests that run it outside a browser. */
export const workerSourceForTest = workerSource;

const sessions = new Map<string, WorkerSession>();
/** The page's JavaScript or TypeScript session (browser only). */
export function jsSession(lang: "javascript" | "typescript"): WorkerSession {
  let s = sessions.get(lang);
  if (!s) {
    s = new WorkerSession(workerSource(lang), "classic", `academy-${lang}`);
    sessions.set(lang, s);
  }
  return s;
}
