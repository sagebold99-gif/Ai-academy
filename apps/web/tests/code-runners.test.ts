import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { EXAMPLES } from "@/lib/code/examples";
import { findLanguage } from "@/lib/code/languages";
import { SPLIT_SOURCE, pgWorkerSource } from "@/lib/code/pg-runner";
import { TABLE_SOURCE } from "@/lib/code/sql-runner";
import { parseBlock } from "@/lib/lms/blocks";

const require = createRequire(import.meta.url);

type Msg = { id: number; type: string; text?: string; ok?: boolean; error?: string };

/** Runs the real JavaScript/TypeScript worker source in Node with a stand-in `self`. */
async function runWorker(lang: "javascript" | "typescript", code: string): Promise<{ out: string; err: string; ok: boolean }> {
  const { workerSourceForTest } = await import("@/lib/code/js-runner");
  const msgs: Msg[] = [];
  const self: { postMessage: (m: Msg) => void; onmessage?: (e: { data: unknown }) => Promise<void> } = { postMessage: (m) => msgs.push(m) };
  const importScripts = () => { (globalThis as Record<string, unknown>).ts = require("typescript"); };
  new Function("self", "importScripts", workerSourceForTest(lang))(self, importScripts);
  await self.onmessage!({ data: { id: 1, type: "boot", code: "" } });
  await self.onmessage!({ data: { id: 2, type: "run", code } });
  const run = msgs.filter((m) => m.id === 2);
  return {
    out: run.filter((m) => m.type === "stdout").map((m) => m.text).join(""),
    err: run.filter((m) => m.type === "stderr").map((m) => m.text).join(""),
    ok: !!run.find((m) => m.type === "done")?.ok,
  };
}

describe("playground languages", () => {
  it("knows each language by name and short name", () => {
    expect(findLanguage("JS")?.id).toBe("javascript");
    expect(findLanguage("ts")?.id).toBe("typescript");
    expect(findLanguage("sqlite")?.id).toBe("sql");
    expect(findLanguage("postgresql")?.id).toBe("postgres");
    expect(findLanguage("cobol")).toBeNull();
  });

  it("reads a playground's language line, and refuses an unknown one", () => {
    expect(parseBlock("playground", "title: Sum\nlanguage: js\nAdd them.\n---\nconsole.log(1 + 1)\n---\n2")).toMatchObject({ language: "javascript", body: "Add them.", expect: "2" });
    expect(parseBlock("playground", "title: Sum\n---\nprint(2)")).toMatchObject({ language: "python" });
    expect(parseBlock("playground", "title: Sum\nlanguage: cobol\n---\nx")).toBeNull();
  });

  it("prints JavaScript values the way Node does", async () => {
    const r = await runWorker("javascript", 'console.log("hi", 2, [1, "a"], { a: 1, "b c": null }); console.log(await Promise.resolve(new Set([1])));');
    expect(r).toEqual({ out: "hi 2 [ 1, 'a' ] { a: 1, 'b c': null }\nSet(1) { 1 }\n", err: "", ok: true });
  });

  it("reports a JavaScript error without crashing the worker", async () => {
    const r = await runWorker("javascript", "null.x");
    expect(r.ok).toBe(false);
    expect(r.err).toMatch(/^TypeError: /);
  });

  it("strips TypeScript types and reports syntax errors with a line", async () => {
    expect(await runWorker("typescript", "const n: number = 2; type T = { a: string }; const t: T = { a: 'x' }; console.log(n * 2, t.a);")).toEqual({ out: "4 x\n", err: "", ok: true });
    const bad = await runWorker("typescript", "const a = 1;\nconst = 2;");
    expect(bad.ok).toBe(false);
    expect(bad.err).toMatch(/^Line 2: /);
  });

  it("formats SQL results as a stable text table", () => {
    const textTable = new Function(`${TABLE_SOURCE}; return textTable;`)() as (c: string[], v: unknown[][]) => string;
    expect(textTable(["course", "n"], [["RAG", 2], ["Agents", null]])).toBe("course | n\n-------+-----\nRAG    | 2\nAgents | NULL\n(2 rows)");
  });

  it("splits a PostgreSQL script without breaking quotes, functions or comments", () => {
    const split = new Function(`${SPLIT_SOURCE}; return splitSql;`)() as (t: string) => string[];
    expect(split("SELECT 'a;b', 'it''s'; -- not; here\nSELECT 2")).toEqual(["SELECT 'a;b', 'it''s'", "-- not; here\nSELECT 2"]);
    expect(split("DO $$ BEGIN PERFORM 1; END $$; SELECT $q$;$q$;")).toEqual(["DO $$ BEGIN PERFORM 1; END $$", "SELECT $q$;$q$"]);
    expect(split("/* a; /* b; */ */ SELECT E'\\';' ; ;\n-- end")).toEqual(["/* a; /* b; */ */ SELECT E'\\';'"]);
    expect(split("\\d rooms\nSELECT 1;")).toEqual(["\\d rooms", "SELECT 1"]);
  });

  it("runs PostgreSQL statements one by one, like psql: an error prints and the next one still runs", async () => {
    const msgs: Msg[] = [];
    const self: { postMessage: (m: Msg) => void; onmessage?: (e: { data: unknown }) => Promise<void> } = { postMessage: (m) => msgs.push(m) };
    // A stand-in for PGlite: the worker's own logic is what is tested here.
    const exec = async (sql: string) => {
      if (sql.startsWith("SELECT")) return [{ fields: [{ name: "n" }], rows: [["1"], [null]] }];
      if (sql.startsWith("INSERT bad")) throw Object.assign(new Error("no room"), { detail: "Key (7) is taken.", hint: "Pick another." });
      return [{ fields: [], rows: [], affectedRows: 2 }];
    };
    const PGlite = { create: async () => ({ exec }) };
    new Function("self", "PGlite", pgWorkerSource("const extensions = {};"))(self, PGlite);
    await self.onmessage!({ data: { id: 1, type: "run", code: "INSERT ok; INSERT bad; UPDATE x; SELECT n;" } });
    expect(msgs.filter((m) => m.type === "stdout").map((m) => m.text).join("")).toBe(
      "INSERT 0 2\nERROR:  no room\nDETAIL:  Key (7) is taken.\nHINT:  Pick another.\nUPDATE 2\n\nn\n----\n1\nNULL\n(2 rows)\n",
    );
    expect(msgs.at(-1)).toMatchObject({ type: "done", ok: true });
  });

  it("runs every JavaScript and TypeScript example", async () => {
    for (const ex of EXAMPLES.filter((e) => e.lang === "javascript" || e.lang === "typescript")) {
      const r = await runWorker(ex.lang as "javascript" | "typescript", ex.code);
      expect(r.err, ex.id).toBe("");
      expect(r.ok, ex.id).toBe(true);
      expect(r.out.length, ex.id).toBeGreaterThan(10);
    }
  }, 30_000);
});
