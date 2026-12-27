/**
 * How a coding answer is turned into programs, run, and compared (docs/coding-tests.md). Nothing here talks to a
 * sandbox or the database, so the tests can run the same files on their own machine.
 *
 * Expected outputs never go into the sandbox: the learner's code can read every file next to it. The sandbox prints
 * what each program printed, and the comparison happens here.
 */
import type { LanguageId } from "@/lib/code/languages";
import { programFor } from "@/lib/coding/program";
import type { CodingOutcome, CodingTestCase } from "@/lib/database.types";
import { sameOutput } from "@/lib/lms/blocks";

export type Marked = { passed: number; total: number; outcome: CodingOutcome };

/** Longest one test may run, and the longest output kept from it. */
export const TEST_SECONDS = 5;
const MAX_OUTPUT = 20_000;

const COMMAND: Record<LanguageId, { ext: string; run: string }> = {
  python: { ext: "py", run: "python3 -I" },
  javascript: { ext: "mjs", run: "node" },
  // Node drops the types by itself; the flag adds enums and constructor shorthands, which the browser's run accepts.
  typescript: { ext: "mts", run: "node $TS" },
  sql: { ext: "sql", run: "python3 -I sqlrun.py" },
};

/** Prints result sets in the same table the browser's SQL runner prints (lib/code/sql-runner.ts). */
const SQL_RUNNER = String.raw`import sqlite3, sys
def cell(v):
    if v is None: return "NULL"
    if isinstance(v, bytes): return "<%d bytes>" % len(v)
    if isinstance(v, float) and v.is_integer() and abs(v) < 1e21: return str(int(v))
    return str(v)
def table(cols, values):
    rows = [[cell(v) for v in r] for r in values]
    w = [max([len(c)] + [len(r[i]) for r in rows]) for i, c in enumerate(cols)]
    fmt = lambda cells: " | ".join(x.ljust(w[i]) for i, x in enumerate(cells)).rstrip()
    out = [fmt(cols), "-+-".join("-" * n for n in w)] + [fmt(r) for r in rows]
    out.append("(%d row%s)" % (len(rows), "" if len(rows) == 1 else "s"))
    return "\n".join(out)
db = sqlite3.connect(":memory:", isolation_level=None)
sets, part = [], ""
def run(sql):
    cur = db.execute(sql)
    rows = cur.fetchall() if cur.description else []
    if rows: sets.append(table([d[0] for d in cur.description], rows))
for ch in open(sys.argv[1], encoding="utf-8").read():
    part += ch
    if ch == ";" and sqlite3.complete_statement(part):
        run(part)
        part = ""
if part.strip(): run(part)
print("\n\n".join(sets) if sets else "Done.")
`;

/** Runs every program with a time limit and prints one line for each: its number, exit code and output in base64. */
const runScript = (run: string, ext: string, count: number) => `#!/bin/bash
TS=--experimental-transform-types
node $TS -e 0 2>/dev/null || TS=
i=0
while [ $i -lt ${count} ]; do
  timeout -k 1 ${TEST_SECONDS} ${run} t$i.${ext} </dev/null 2>/dev/null | head -c ${MAX_OUTPUT} >o$i
  code=\${PIPESTATUS[0]}
  echo "test $i $code $(base64 <o$i | tr -d '\\n')"
  i=$((i+1))
done
`;

export type RunFile = { path: string; content: string };

/** The files for one answer. Run `bash run.sh` in their folder. */
export function runFiles(language: LanguageId, code: string, tests: CodingTestCase[]): RunFile[] {
  const { ext, run } = COMMAND[language];
  return [
    { path: "run.sh", content: runScript(run, ext, tests.length) },
    ...(language === "sql" ? [{ path: "sqlrun.py", content: SQL_RUNNER }] : []),
    ...tests.map((t, i) => ({ path: `t${i}.${ext}`, content: programFor(t, code) })),
  ];
}

/** Longest the whole script may take: every test at its limit, plus starting up. */
export const runLimitMs = (tests: number) => (tests * (TEST_SECONDS + 1) + 10) * 1000;

/** Compares what the script printed with the expected outputs. A test with no line was cut off, so it was too slow. */
export function markOutput(stdout: string, tests: CodingTestCase[]): Marked {
  const got = new Map<number, { code: number; out: string }>();
  for (const line of stdout.split("\n")) {
    const m = /^test (\d+) (\d+) ?([A-Za-z0-9+/=]*)$/.exec(line.trim());
    if (m && !got.has(Number(m[1]))) got.set(Number(m[1]), { code: Number(m[2]), out: Buffer.from(m[3], "base64").toString("utf8") });
  }
  const each = tests.map((t, i): CodingOutcome => {
    const r = got.get(i);
    // 124 and 137 are what `timeout` returns when it had to stop a program.
    if (!r || r.code === 124 || r.code === 137) return "slow";
    if (r.code !== 0) return "error";
    return sameOutput(t.expect, r.out) ? "ok" : "wrong";
  });
  const outcome = (["slow", "error", "wrong"] as const).find((o) => each.includes(o)) ?? "ok";
  return { passed: each.filter((o) => o === "ok").length, total: tests.length, outcome };
}
