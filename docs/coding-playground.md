# Coding playground

_Added 2026-12-26 (Rishi: "Integrate IDE and coding playground", built in one PR)._

Learners write and run Python inside the academy, with the editor from VS Code. Everything runs in the learner's
own browser, so it costs nothing on Vercel or Supabase and the code can't reach our database or servers. There is no
database change.

## What learners see

| Where | What it does |
|---|---|
| `/playground` (header link "Playground", app sidebar "Code playground", lesson page header) | A full editor beside the output. Run, Stop, Download .py, Clear output, four examples (Hello, cosine similarity with numpy, an eval report with pandas, a matplotlib chart), and Open a file: a `.py` file loads into the editor, a `.ipynb` notebook opens in the Notebook tab with every cell runnable. The code is saved in this browser. Public, no sign-in. |
| A `playground` block in lesson Markdown | Task text, starter code in the editor, Run, Stop, Reset code, and an optional output check. See [interactive-lessons.md](interactive-lessons.md#playground). |
| Live class scratch pad | The teaching console and learner class page now use the same editor ([live-class-toolkit.md](live-class-toolkit.md)). Notebook cells keep the plain box. |

## How it works

- **Editor:** Monaco 0.55.1 through `@monaco-editor/react` 4.7.0
  (`apps/web/src/components/code/code-editor.tsx`). Monaco loads from jsDelivr the first time an editor shows (about
  3 MB, then cached), so it adds nothing to our bundle. Ctrl/Cmd+Enter runs. It follows the site's light or dark theme.
- **Fallback:** on phones and tablets, while Monaco loads, and if jsDelivr can't be reached within 20 seconds, the
  plain code box from the live class toolkit is shown instead (`code-box.tsx`). The text is the same, so nothing is lost.
- **Python:** the existing Pyodide 314.0.8 runner in a Web Worker (`apps/web/src/lib/python/runner.ts`), loaded from
  jsDelivr on the first Run (about 10 MB, then cached). numpy, pandas, matplotlib and the other Pyodide packages load
  when imported. Stop ends the worker, which halts any loop. All editors and notebooks on one page share one session.
- **Package note:** `monaco-editor` is a dev dependency for its types only. It pins `dompurify` 3.2.7, which has a high
  advisory, so `pnpm-workspace.yaml` overrides it to 3.5.2. The editor that runs comes from the CDN, not from npm.
- **Saving:** in the learner's browser only (`localStorage`), per page and block title. Nothing is sent to the server.

## Limits

- No GPU, and long jobs are slow. A run that takes more than a few minutes belongs in Colab.
- Packages that need native code outside Pyodide's set (PyTorch, most CUDA libraries) don't run.
- Code can't call the LLM hub. That would need a rate-limited student key and is left out on purpose.
- The output check compares printed text only. It is a hint for the learner, not a grade, and the expected output is in
  the page, so never use it for marks.
- Both CDNs are needed the first time. If a school network blocks jsDelivr, learners get the plain box and Python
  won't start.

## In the courses

Rishi asked for playground exercises in every course (2026-12-26). There were 44, one per module or week: 8 in Intro to
LLM Engineering, 6 in Shipping RAG to Production (8 once the 2026-12-27 refresh in [courses.md](courses.md) is applied), 6 in Agentic System Design and 24 in the Forward Deployed AI Engineer
course. Each was run against a reference answer before it went in. See [courses.md](courses.md).

## Possible next steps (not built)

- JavaScript or SQL runners (SQL through sql.js), an LLM call with a student key, saving code to the learner's account.
