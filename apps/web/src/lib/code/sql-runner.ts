/**
 * SQL in the learner's browser (docs/coding-playground.md): SQLite compiled to WebAssembly (sql.js), in a classic Web
 * Worker, loaded from jsDelivr on the first run (about 700 KB). The database lives in memory for the page, so tables
 * made in one run are there for the next; Stop clears it. Each statement that returns rows prints a text table.
 */
import { WorkerSession } from "@/lib/code/session";

export const SQLJS_VERSION = "1.17.0";
export const SQLJS_BASE = `https://cdn.jsdelivr.net/npm/sql.js@${SQLJS_VERSION}/dist/`;

/** A result set as a plain text table. Shared by the worker and the tests, so lesson checks can rely on the layout. */
export const TABLE_SOURCE = String.raw`
function textTable(columns, values) {
  const cell = (v) => (v === null ? "NULL" : v instanceof Uint8Array ? "<" + v.length + " bytes>" : String(v));
  const rows = values.map((r) => r.map(cell));
  const w = columns.map((c, i) => Math.max(c.length, ...rows.map((r) => r[i].length)));
  const fmt = (cells) => cells.map((x, i) => x.padEnd(w[i])).join(" | ").trimEnd();
  const out = [fmt(columns), w.map((n) => "-".repeat(n)).join("-+-"), ...rows.map(fmt)];
  out.push("(" + rows.length + (rows.length === 1 ? " row)" : " rows)"));
  return out.join("\n");
}`;

const WORKER_SOURCE = `
"use strict";
const BASE = ${JSON.stringify(SQLJS_BASE)};
${TABLE_SOURCE}
let db = null;
let booting = null;
function boot() {
  if (!booting) booting = (async () => {
    importScripts(BASE + "sql-wasm.js");
    const SQL = await initSqlJs({ locateFile: (f) => BASE + f });
    db = new SQL.Database();
  })();
  return booting;
}
self.onmessage = async (e) => {
  const { id, type, code } = e.data || {};
  const post = (t, text) => self.postMessage({ id, type: t, text });
  try {
    await boot();
  } catch (err) {
    self.postMessage({ id, type: "done", ok: false, error: "SQL could not load: " + (err && err.message || err) });
    return;
  }
  if (type === "boot") { self.postMessage({ id, type: "done", ok: true, result: null, images: [] }); return; }
  try {
    const sets = db.exec(code);
    if (sets.length === 0) post("stdout", "Done. " + db.getRowsModified() + " row(s) changed by the last statement.\\n");
    else post("stdout", sets.map((s) => textTable(s.columns, s.values)).join("\\n\\n") + "\\n");
    self.postMessage({ id, type: "done", ok: true, result: null, images: [] });
  } catch (err) {
    post("stderr", "SQL error: " + (err && err.message || err) + "\\n");
    self.postMessage({ id, type: "done", ok: false, result: null, images: [] });
  }
};
`;

let session: WorkerSession | null = null;
/** The page's one SQL database (browser only). */
export function sqlSession(): WorkerSession {
  session ??= new WorkerSession(WORKER_SOURCE, "classic", "academy-sql");
  return session;
}
