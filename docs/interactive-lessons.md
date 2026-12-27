# Interactive lessons

_Last updated 2026-12-27._

A lesson is Markdown in `lesson_content.body_md`. Six fenced code blocks become interactive when the lesson is
shown. Nothing else changes: no new table, no new API, and the text stays readable as plain Markdown.

| Block | What the learner does | Saved |
|---|---|---|
| `scenario` | Picks what they would do and reads what follows from each choice | No |
| `scene` | Watches a short video, chooses a reply when it stops, then sees a strong one | No |
| `practice` | Writes an answer, then compares it with a model answer | In this browser |
| `calc` | Moves sliders and sees the numbers change | No |
| `checklist` | Ticks off habits or steps | In this browser |
| `playground` | Edits starter code (Python, JavaScript, TypeScript, SQL or PostgreSQL) and runs it in the browser, with an optional output check | In this browser |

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

```scene
title: Giving bad news early
src: /scenes/giving-bad-news-early.mp4
ask: 35.2
reply: 36.87
Vikram: The client loves the 92%.
? What do you say next?
- [best] "The 92 is wrong. It's 78. Here's my plan."
  > He gets the news, its size and the next step.
- [poor] "All good."
  > He repeats a wrong number to the client.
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

```playground
title: Count the words
Finish `count_words` so it returns how many words a sentence has.
---
def count_words(text):
    return 0  # your code here

print(count_words("ship the demo on friday"))
---
5
```
````

- `scenario`: at least two options, at least one `[best]`, and feedback under every option.
- `scene`: options as in `scenario`; the text above the question is the transcript. `src` must be a file in `apps/web/public/scenes/`, with a poster of the same name.
  `ask` and `reply` are seconds. See [career-skills.md](career-skills.md).
- `calc` input: `name | label | min | max | step | start`. Output: `name = expression | label | unit`, where the unit is
  `inr`, `usd`, `number`, `pct` or `hours`. An output can use the ones above it. Expressions allow `+ - * / ( )`,
  numbers, names and `min max ceil floor round`. They go through a small parser and never through `eval`.

## Playground

An optional `language:` line right under the title (`python`, `js`, `ts`, `sql` or `postgres`; Python when left out), then task
text (Markdown), then a line `---`, then the starter code, then optionally another `---` and the output a correct
answer prints. The starter code is written plainly, not in a `~~~` fence, and keeps its indentation; it can be empty
for free play. Without the second `---` there is no check. The check ignores spaces at line ends and blank lines at the
end. It is a hint, not a grade: the expected output is in the page. A line that is exactly `---` can't appear inside
the code. Playgrounds of one language on a page share one session, like notebook cells: a later Python block can use
a variable an earlier one made, and a later SQL block can query a table an earlier one created, once both have run.
JavaScript and TypeScript runs start fresh each time. `sql` is SQLite and `postgres` is PostgreSQL 19 with pgvector;
they are separate databases. For SQL, the check matches the printed table, which ends in a
line such as `(3 rows)`.

````markdown
```playground
title: Revenue by course
language: sql
Finish the query so it adds up `paid_inr` for each course.
---
CREATE TABLE IF NOT EXISTS orders (course TEXT, paid_inr INTEGER);
DELETE FROM orders;
INSERT INTO orders VALUES ('RAG', 49999), ('RAG', 49999), ('Intro', 0);
SELECT course FROM orders GROUP BY course ORDER BY course;
---
course | revenue
-------+--------
Intro  | 0
RAG    | 99998
(2 rows)
```
```` More: [coding-playground.md](coding-playground.md).

## Code

- `apps/web/src/lib/lms/blocks.ts`: parsing and the calculator (tests: `apps/web/tests/lesson-blocks.test.ts`)
- `apps/web/src/components/lms/lesson-blocks.tsx`: the components (`scene.tsx` beside it holds the player,
  `playground.tsx` the code block)
- `apps/web/src/components/markdown.tsx`: swaps a block in wherever Markdown is shown

Publish a lesson that uses these blocks only after this code is live. Before that, learners see the raw text.
