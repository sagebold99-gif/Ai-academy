# Coding playground

_Added 2026-12-26 (Rishi: "Integrate IDE and coding playground", built in one PR). JavaScript, TypeScript and SQL
added 2026-12-27 (Rishi: "add few more languages"). PostgreSQL added 2026-12-27 for the database course._

Learners write and run Python, JavaScript, TypeScript, SQL and PostgreSQL inside the academy, with the editor from VS Code. Everything runs in the learner's
own browser, so it costs nothing on Vercel or Supabase and the code can't reach our database or servers. There is no
database change.

## What learners see

| Where | What it does |
|---|---|
| `/playground` (header link "Playground", app sidebar "Code playground", lesson page header) | A full editor beside the output, with a language picker (Python, JavaScript, TypeScript, SQL, PostgreSQL). Run, Stop, Download, Clear output, eleven examples grouped by language, and Open a file: `.py`, `.js`, `.ts` or `.sql` loads into the editor in its language, a `.ipynb` notebook opens in the Notebook tab with every cell runnable. Code is saved in this browser, separately for each language. `/playground?lang=sql` opens on that language. Public, no sign-in. |
| A `playground` block in lesson Markdown | Task text, starter code in the editor, Run, Stop, Reset code, and an optional output check. See [interactive-lessons.md](interactive-lessons.md#playground). |
| Live class scratch pad | The teaching console and learner class page now use the same editor ([live-class-toolkit.md](live-class-toolkit.md)). Notebook cells keep the plain box. |

## How it works

- **Editor:** Monaco 0.55.1 through `@monaco-editor/react` 4.7.0
  (`apps/web/src/components/code/code-editor.tsx`). Monaco loads from jsDelivr the first time an editor shows (about
  3 MB, then cached), so it adds nothing to our bundle. Ctrl/Cmd+Enter runs. It follows the site's light or dark theme.
- **Fallback:** on phones and tablets, while Monaco loads, and if jsDelivr can't be reached within 20 seconds, the
  plain code box from the live class toolkit is shown instead (`code-box.tsx`). The text is the same, so nothing is lost.
- **Sessions:** every language runs in a Web Worker through one small protocol (`apps/web/src/lib/code/session.ts`;
  `sessions.ts` picks the worker for a language). Stop ends the worker.
- **JavaScript:** a classic Web Worker (`lib/code/js-runner.ts`). `console.log` and `console.table` print as text,
  top-level `await` works, each run starts with a fresh scope, and the code can't touch the page.
- **TypeScript:** the same worker after the official TypeScript 6.0.3 compiler (from jsDelivr on the first
  TypeScript run, about 2 MB compressed) removes the types. It does not type-check, so a wrong type still runs;
  syntax errors are shown with their line.
- **SQL:** SQLite through sql.js 1.17.0 in a classic worker (`lib/code/sql-runner.ts`, about 700 KB from jsDelivr on
  the first run). The database lives in memory for the page, so tables made in one run are there for the next, until
  Stop. Each result set prints as a text table ending in `(n rows)`, which lesson output checks can match.
- **PostgreSQL:** PostgreSQL 19 through PGlite 0.6.4 with pgvector 1.0 (`@electric-sql/pglite-pgvector` 0.2.0), both
  Apache-2.0, in a module worker (`lib/code/pg-runner.ts`, about 6 MB from jsDelivr on the first run, then cached). It
  behaves like psql with one connection: statements run one by one, an error prints as `ERROR:` with its detail and hint
  and the next statement still runs, and an open transaction stays open for the next run. Results print in the same
  text table as SQL; INSERT, UPDATE and DELETE print psql's tag (`INSERT 0 1`). The time zone is Asia/Kolkata.
  `CREATE EXTENSION` works for `vector`, `btree_gist`, `pg_trgm`, `pageinspect` and `pg_stat_statements`. Lesson checks
  can match an expected error, so a lab can show a refused insert. A `.sql` file opened from disk still opens as SQL.
- **Python:** the existing Pyodide 314.0.8 runner in a Web Worker (`apps/web/src/lib/python/runner.ts`), loaded from
  jsDelivr on the first Run (about 10 MB, then cached). numpy, pandas, matplotlib and the other Pyodide packages load
  when imported. Stop ends the worker, which halts any loop. All editors and notebooks on one page share one session.
- **Package note:** `monaco-editor` is a dev dependency for its types only. It pins `dompurify` 3.2.7, which has a high
  advisory, so `pnpm-workspace.yaml` overrides it to 3.5.2. The editor that runs comes from the CDN, not from npm.
- **Saving:** in the learner's browser only (`localStorage`), per page and block title. Nothing is sent to the server.

## Limits

- No GPU, and long jobs are slow. A run that takes more than a few minutes belongs in Colab.
- Packages that need native code outside Pyodide's set (PyTorch, most CUDA libraries) don't run.
- JavaScript and TypeScript can't `import` packages; TypeScript types are removed, not checked.
- SQL is SQLite: no pgvector, and a few functions differ. Pick PostgreSQL for the real thing.
- PostgreSQL has one connection, so two sessions blocking each other can't be shown. No psql backslash commands, no
  `COPY` from a file, no replication, and no background autovacuum (`VACUUM` by hand works).
- Code can't call the LLM hub. That would need a rate-limited student key and is left out on purpose.
- The output check compares printed text only. It is a hint for the learner, not a grade, and the expected output is in
  the page, so never use it for marks.
- Both CDNs are needed the first time. If a school network blocks jsDelivr, learners get the plain box and Python
  won't start.

## In the courses

Rishi asked for playground exercises in every course (2026-12-26). There were 44, one per module or week: 8 in Intro to
LLM Engineering, 6 in Shipping RAG to Production (8 once the 2026-12-27 refresh in [courses.md](courses.md) is applied), 6 in Agentic System Design and 24 in the Forward Deployed AI Engineer
course. Each was run against a reference answer before it went in. See [courses.md](courses.md).

For problems to solve on outside sites, see [coding-practice.md](coding-practice.md).

## Possible next steps (not built)

- R (webR), an LLM call with a student key, saving code to the learner's account.
