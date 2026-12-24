// node --test scripts/readiness/readiness.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildDbQuery, newestMigration, summarize, toMarkdown } from "./readiness.mjs";

const SQL = readFileSync(new URL("./db-checks.sql", import.meta.url), "utf8");

test("db checks become one read-only UNION ALL query", () => {
  const q = buildDbQuery(SQL, "20261226300000");
  assert.match(q, /^\(select /);
  assert.ok(q.endsWith(");"));
  assert.ok(!q.includes(":'newest'"));
  assert.ok(!/\b(insert|update|delete|alter|drop|create|grant|truncate)\b\s/i.test(q.replace(/'[^']*'/g, "''")));
  assert.equal(q.split("\nunion all\n").length, SQL.match(/^select /gm).length);
});

test("anything but SELECT is refused", () => {
  assert.throws(() => buildDbQuery("select 1;\ndelete from public.orders;", "20261226300000"), /only SELECT/);
  assert.throws(() => buildDbQuery("select 1;", "1; drop table x"), /bad migration version/);
});

test("newest migration is a 14-digit version", () => {
  assert.match(newestMigration(), /^\d{14}$/);
});

test("summary and report", () => {
  const rows = [
    { area: "A", check: "x", status: "pass", detail: "", owner: "C", fix: "" },
    { area: "B", check: "y", status: "todo", detail: "a|b", owner: "R", fix: "do it" },
    { area: "C", check: "z", status: "fail", detail: "", owner: "C", fix: "" },
  ];
  assert.deepEqual(summarize(rows), { fail: 1, todo: 1, skip: 0, info: 0, pass: 1 });
  const md = toMarkdown(rows, { at: "now", site: "https://x" });
  assert.ok(md.indexOf("| C | z | FAIL") < md.indexOf("| B | y | TODO"));
  assert.ok(md.includes("a/b"));
});
