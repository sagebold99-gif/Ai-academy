# Interactive lessons

_Last updated 2026-12-26._

A lesson is Markdown in `lesson_content.body_md`. Six fenced code blocks become interactive when the lesson is
shown. Nothing else changes: no new table, no new API, and the text stays readable as plain Markdown.

| Block | What the learner does | Saved |
|---|---|---|
| `scenario` | Picks what they would do and reads what follows from each choice | No |
| `scene` | Watches a short video, chooses a reply when it stops, then sees a strong one | No |
| `videoquiz` | Watches a course video that pauses at set times for a multiple-choice question, reads the feedback, then continues | No |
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

```videoquiz
title: Picking a first metric
src: https://videos.shipaiacademy.com/sample/metric.mp4
poster: https://videos.shipaiacademy.com/sample/metric.jpg
at: 12.5
? Which number do you track first?
- [best] Orders that arrive late
  > The team already argues about it.
- [poor] Model accuracy
  > Nobody outside the team feels it.
at: 40
? Who hears the result first?
- [ok] The whole company
  > Too early to be loud.
- [best] The sponsor
  > They asked the question.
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
- `scene`: options as in `scenario`; the text above the question is the transcript. `src` must be a file in `apps/web/public/scenes/`, with a poster of the same name.
  `ask` and `reply` are seconds. See [career-skills.md](career-skills.md).
- `videoquiz`: `src` (required) and `poster` (optional) must be `https://` URLs on a host in `VIDEO_HOSTS` in
  `blocks.ts` (today only `videos.shipaiacademy.com`); anything else, `http://` included, makes the block plain text.
  Then one or more cues: `at: <seconds>` followed straight away by `? question` and options as in `scenario` (at least
  two, at least one `[best]`, feedback under every option). Cue times must be above 0 and rise from cue to cue.
  - The player is the browser's own video player. When playback runs across a cue's time it pauses, shows the question
    under the video and moves focus to it. After a pick the learner sees its feedback and which option was strongest,
    then presses Continue to resume.
  - A cue fires once as the video plays. Seeking never fires one: seeking forward past a cue skips it, and seeking back
    to before a cue (answered or not) lets it fire again when playback reaches it.
  - The questions are listed under the video with their times, so the page makes sense without JavaScript. The
    feedback is in the page from the start, like `scenario`, so these are practice questions, not marks.
  - Videos are served from Cloudflare R2 through the custom domain `videos.shipaiacademy.com`. The bucket and the domain
    are set up separately (not by this code). Courses' video files and their questions are not kept in this repo:
    they live in the lesson text in the database. The examples here and in the tests are invented.
- `calc` input: `name | label | min | max | step | start`. Output: `name = expression | label | unit`, where the unit is
  `inr`, `usd`, `number`, `pct` or `hours`. An output can use the ones above it. Expressions allow `+ - * / ( )`,
  numbers, names and `min max ceil floor round`. They go through a small parser and never through `eval`.

## Code

- `apps/web/src/lib/lms/blocks.ts`: parsing and the calculator (tests: `apps/web/tests/lesson-blocks.test.ts`)
- `apps/web/src/components/lms/lesson-blocks.tsx`: the components (`scene.tsx` and `video-quiz.tsx` beside it hold the video players)
- `apps/web/src/components/markdown.tsx`: swaps a block in wherever Markdown is shown

Publish a lesson that uses these blocks only after this code is live. Before that, learners see the raw text.
