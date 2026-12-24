# Interactive lessons

_Last updated 2026-12-25._

A lesson is Markdown in `lesson_content.body_md`. Four fenced code blocks become interactive when the lesson is
shown. Nothing else changes: no new table, no new API, and the text stays readable as plain Markdown.

| Block | What the learner does | Saved |
|---|---|---|
| `scenario` | Picks what they would do and reads what follows from each choice | No |
| `practice` | Writes an answer, then compares it with a model answer | In this browser |
| `calc` | Moves sliders and sees the numbers change | No |
| `checklist` | Ticks off habits or steps | In this browser |

Nothing here is graded or sent to the server. Marks come only from quizzes, assignments and exams, so never put a
question here whose answer must stay private: the page contains the feedback and the model answer from the start.

## Syntax

The first line of every block is `title: ...`. A block that doesn't parse is shown as plain text, so a typo never
hides content. The body, feedback, answers and checklist items are Markdown. Code inside a block uses `~~~` fences.

````markdown
```scenario
title: The demo is in ten minutes
The data feed is down. The sponsor is already in the room.
? What do you do?
- [best] Show yesterday's data and say so
  > Honest, and the demo still works.
- [ok] Postpone
  > Safe, but you lose the room.
- [poor] Show yesterday's data and say nothing
  > Someone will notice.
```

```practice
title: Write the update
Two sentences to the sponsor.
---
The model answer goes under the line.
```

```calc
title: Cost of a delay
input: orders | Orders a day | 10 | 1000 | 10 | 200
input: fine | Fine for each, rupees | 0 | 500 | 50 | 100
output: day = orders * fine | Cost a day | inr
output: year = day * 365 | Cost a year | inr
```

```checklist
title: Before you leave today
- I sent the notes
- I know the next step
```
````

- `scenario`: at least two options, at least one `[best]`, and feedback under every option.
- `calc` input: `name | label | min | max | step | start`. Output: `name = expression | label | unit`, where the unit is
  `inr`, `usd`, `number`, `pct` or `hours`. An output can use the ones above it. Expressions allow `+ - * / ( )`,
  numbers, names and `min max ceil floor round`. They go through a small parser and never through `eval`.

## Code

- `apps/web/src/lib/lms/blocks.ts`: parsing and the calculator (tests: `apps/web/tests/lesson-blocks.test.ts`)
- `apps/web/src/components/lms/lesson-blocks.tsx`: the four components
- `apps/web/src/components/markdown.tsx`: swaps a block in wherever Markdown is shown

Publish a lesson that uses these blocks only after this code is live. Before that, learners see the raw text.
