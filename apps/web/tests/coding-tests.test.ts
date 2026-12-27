import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { LanguageId } from "@/lib/code/languages";
import { TABLE_SOURCE } from "@/lib/code/sql-runner";
import { markOutput, runFiles } from "@/lib/coding/marking";
import { programFor } from "@/lib/coding/program";
import { pauseFor } from "@/lib/coding/sandbox";
import type { CodingTestCase } from "@/lib/database.types";
import { submitCodeSchema } from "@/lib/validation/coding-tests";

/** Runs an answer the way the sandbox does, on this machine. Only code written in this file runs here. */
function mark(language: LanguageId, code: string, tests: CodingTestCase[]) {
  const dir = mkdtempSync(path.join(tmpdir(), "coding-"));
  try {
    for (const f of runFiles(language, code, tests)) writeFileSync(path.join(dir, f.path), f.content);
    return markOutput(execFileSync("bash", ["run.sh"], { cwd: dir, encoding: "utf8" }), tests);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("marking coding answers", () => {
  const double: CodingTestCase[] = [
    { name: "two", after: "print(double(2))", expect: "4" },
    { name: "zero", after: "print(double(0))", expect: "0" },
  ];

  it("counts the tests that pass in Python", () => {
    expect(mark("python", "def double(n):\n    return n * 2", double)).toEqual({ passed: 2, total: 2, outcome: "ok" });
    expect(mark("python", "def double(n):\n    return 4", double)).toEqual({ passed: 1, total: 2, outcome: "wrong" });
    expect(mark("python", "def double(n):\n    return 4 / n", double)).toEqual({ passed: 0, total: 2, outcome: "error" });
    expect(mark("python", "def double(n:", double)).toEqual({ passed: 0, total: 2, outcome: "error" });
  });

  it("stops a program that never ends", () => {
    expect(mark("python", "def double(n):\n    while n == 2: pass\n    return 0", double)).toEqual({ passed: 1, total: 2, outcome: "slow" });
  }, 20_000);

  it("runs JavaScript and TypeScript", () => {
    const tests: CodingTestCase[] = [{ name: "a", after: "console.log(JSON.stringify(up(['a', 'b'])));", expect: '["A","B"]' }];
    expect(mark("javascript", "function up(xs) { return xs.map((x) => x.toUpperCase()); }", tests).outcome).toBe("ok");
    expect(mark("typescript", "function up(xs: string[]): string[] { return xs.map((x) => x.toUpperCase()); }", tests).outcome).toBe("ok");
    const shorthand = "class Up { constructor(private xs: string[]) {} go() { return this.xs.map((x) => x.toUpperCase()); } }\nconst up = (xs: string[]) => new Up(xs).go();";
    expect(mark("typescript", shorthand, tests).outcome).toBe("ok");
    expect(mark("javascript", "function up(xs) { return nothing; }", tests).outcome).toBe("error");
  });

  it("prints SQL results exactly as the browser does", () => {
    const table = new Function(`${TABLE_SOURCE}\nreturn textTable;`)() as (c: string[], v: unknown[][]) => string;
    const before = "CREATE TABLE t (city TEXT, n REAL);\nINSERT INTO t VALUES ('Kochi; south', 2.0), ('Indore', 1.5), (NULL, 3);";
    const expect1 = table(["city", "n"], [["Kochi; south", 2], ["Indore", 1.5], [null, 3]]);
    expect(mark("sql", "SELECT city, n FROM t", [{ name: "all", before, expect: expect1 }])).toEqual({ passed: 1, total: 1, outcome: "ok" });
    expect(mark("sql", "SELECT city FROM t;", [{ name: "all", before, expect: expect1 }]).outcome).toBe("wrong");
    expect(mark("sql", "SELEC city", [{ name: "all", before, expect: expect1 }]).outcome).toBe("error");
  });

  it("never puts an expected output in the sandbox", () => {
    const files = runFiles("python", "x = 1", [{ name: "SECRETNAME", after: "print(x)", expect: "SECRETOUT" }]);
    expect(JSON.stringify(files)).not.toMatch(/SECRET/);
  });

  it("treats a cut-off run as too slow and takes the first line for a test", () => {
    const b = (s: string) => Buffer.from(s).toString("base64");
    expect(markOutput(`test 0 0 ${b("4\n")}\n`, double)).toEqual({ passed: 1, total: 2, outcome: "slow" });
    expect(markOutput(`test 0 0 ${b("5")}\ntest 0 0 ${b("4")}\ntest 1 0 ${b("0")}`, double).passed).toBe(1);
    expect(markOutput("", double)).toEqual({ passed: 0, total: 2, outcome: "slow" });
  });

  it("joins the setup, the answer and the check", () => {
    expect(programFor({ name: "a", before: "x = 1", after: "print(x)", expect: "1" }, "x += 1")).toBe("x = 1\nx += 1\nprint(x)\n");
    expect(programFor({ name: "a", expect: "1" }, "print(1)")).toBe("print(1)\n");
  });

  it("takes back the line ends that a form adds", () => {
    const id = "6f9619ff-8b86-4d01-b42d-00cf4fc964ff";
    expect(submitCodeSchema.parse({ attemptId: id, questionId: id, code: "a = 1\r\nb = 2\r\n" }).code).toBe("a = 1\nb = 2\n");
    expect(submitCodeSchema.safeParse({ attemptId: id, questionId: id, code: " \r\n" }).success).toBe(false);
  });

  it("waits longest when the month's allowance is used up", () => {
    expect(pauseFor(402).minutes).toBeGreaterThan(pauseFor(403).minutes);
    expect(pauseFor(undefined).minutes).toBeLessThan(10);
  });
});
