/**
 * PostgreSQL in the learner's browser (docs/coding-playground.md): PGlite, Postgres compiled to WebAssembly, in a
 * module Web Worker, loaded from jsDelivr on the first run (about 6 MB, then cached). pgvector and four small contrib
 * extensions are ready for `CREATE EXTENSION`. The database lives in memory for the page; Stop clears it.
 *
 * It behaves like psql with one connection: statements run one by one, an error is printed and the next statement
 * still runs, and an open transaction stays open for the next run.
 */
import { WorkerSession } from "@/lib/code/session";
import { TABLE_SOURCE } from "@/lib/code/sql-runner";

export const PGLITE_VERSION = "0.6.4";
export const PGLITE_VECTOR_VERSION = "0.2.0";
const PGLITE_BASE = `https://cdn.jsdelivr.net/npm/@electric-sql/pglite@${PGLITE_VERSION}/dist/`;
const VECTOR_BASE = `https://cdn.jsdelivr.net/npm/@electric-sql/pglite-pgvector@${PGLITE_VECTOR_VERSION}/dist/`;

/** Splits a script into statements, leaving quotes, dollar quotes and comments whole. Shared by the worker and the tests. */
export const SPLIT_SOURCE = String.raw`
function splitSql(text) {
  const out = [];
  let start = 0, i = 0, code = false;
  const push = (end) => { if (code) out.push(text.slice(start, end).trim()); start = end + 1; code = false; };
  while (i < text.length) {
    const c = text[i], two = text.slice(i, i + 2);
    if (two === "--") { const e = text.indexOf("\n", i); i = e < 0 ? text.length : e; continue; }
    if (two === "/*") {
      let depth = 1; i += 2;
      while (i < text.length && depth) {
        const t = text.slice(i, i + 2);
        if (t === "/*") { depth++; i += 2; } else if (t === "*/") { depth--; i += 2; } else i++;
      }
      continue;
    }
    if (c === "'" || c === '"') {
      const escapes = c === "'" && /(^|[^A-Za-z0-9_])[eE]$/.test(text.slice(Math.max(0, i - 2), i));
      code = true; i++;
      while (i < text.length) {
        if (escapes && text[i] === "\\") { i += 2; continue; }
        if (text[i] === c) { if (text[i + 1] === c) { i += 2; continue; } break; }
        i++;
      }
      i++; continue;
    }
    if (c === "$" && !/[A-Za-z0-9_]/.test(text[i - 1] || " ")) {
      const tag = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(text.slice(i, i + 70));
      if (tag) { code = true; const e = text.indexOf(tag[0], i + tag[0].length); i = e < 0 ? text.length : e + tag[0].length; continue; }
    }
    if (c === ";") { push(i); i++; continue; }
    // A psql command such as \d ends at the end of its line.
    if (c === "\\" && !code) { const e = text.indexOf("\n", i); code = true; i = e < 0 ? text.length : e; push(i); i++; continue; }
    if (!/\s/.test(c)) code = true;
    i++;
  }
  push(text.length);
  return out;
}`;

/** The worker's code. `load` is the JavaScript that sets PGlite and the extensions; the tests load them from npm. */
export function pgWorkerSource(load: string): string {
  return `
"use strict";
${TABLE_SOURCE}
${SPLIT_SOURCE}
let db = null;
let booting = null;
let say = () => {};
// Every value as the text Postgres sent, so numbers, dates and vectors look the way they do in psql.
const asText = new Proxy({}, { get: () => (v) => v, has: () => true });
const notice = (n) => say((n.severity || "NOTICE") + ":  " + n.message + "\\n");
function boot() {
  if (!booting) booting = (async () => {
    ${load}
    db = await PGlite.create({ extensions, onNotice: notice });
    await db.exec("SET TIME ZONE 'Asia/Kolkata'");
  })();
  return booting;
}
function problem(err) {
  let s = "ERROR:  " + (err && err.message || err);
  if (err && err.detail) s += "\\nDETAIL:  " + err.detail;
  if (err && err.hint) s += "\\nHINT:  " + err.hint;
  return s + "\\n";
}
self.onmessage = async (e) => {
  const { id, type, code } = e.data || {};
  let printed = false;
  const post = (t, text) => self.postMessage({ id, type: t, text });
  say = (text) => { printed = true; post("stdout", text); };
  try {
    await boot();
  } catch (err) {
    booting = null;
    self.postMessage({ id, type: "done", ok: false, error: "PostgreSQL could not load: " + (err && err.message || err) });
    return;
  }
  const done = () => self.postMessage({ id, type: "done", ok: true, result: null, images: [] });
  if (type === "boot") { done(); return; }
  for (const statement of splitSql(code)) {
    if (/^\\\\/.test(statement)) {
      say("psql commands that start with \\\\ don't work here. Use a SELECT on information_schema or pg_catalog instead.\\n");
      continue;
    }
    try {
      for (const r of await db.exec(statement, { rowMode: "array", parsers: asText, onNotice: notice })) {
        if (r.fields.length) { say((printed ? "\\n" : "") + textTable(r.fields.map((f) => f.name), r.rows) + "\\n"); continue; }
        const word = /^(?:\\s|--.*\\n|\\/\\*[^]*?\\*\\/)*([a-z]+)/i.exec(statement);
        const verb = word ? word[1].toUpperCase() : "";
        if (verb === "INSERT") say("INSERT 0 " + (r.affectedRows || 0) + "\\n");
        else if (verb === "UPDATE" || verb === "DELETE" || verb === "MERGE") say(verb + " " + (r.affectedRows || 0) + "\\n");
      }
    } catch (err) {
      say(problem(err));
    }
  }
  if (!printed) say("Done.\\n");
  done();
};
`;
}

const LOAD = `
    const base = ${JSON.stringify(PGLITE_BASE)};
    const [{ PGlite }, { vector }, { pg_trgm }, { btree_gist }, { pageinspect }, { pg_stat_statements }] = await Promise.all([
      import(base + "index.js"), import(${JSON.stringify(`${VECTOR_BASE}index.js`)}), import(base + "contrib/pg_trgm.js"),
      import(base + "contrib/btree_gist.js"), import(base + "contrib/pageinspect.js"), import(base + "contrib/pg_stat_statements.js"),
    ]);
    const extensions = { vector, pg_trgm, btree_gist, pageinspect, pg_stat_statements };`;

let session: WorkerSession | null = null;
/** The page's one PostgreSQL database (browser only). */
export function pgSession(): WorkerSession {
  session ??= new WorkerSession(pgWorkerSource(LOAD), "module", "academy-postgres");
  return session;
}
