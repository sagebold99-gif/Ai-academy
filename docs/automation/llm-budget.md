# The day's model budget

_Added 2026-12-25 (Rishi: use the LLM hub's daily allowance every day, mostly for marketing and learning content,
and keep a reserve for live work). Migration `supabase/migrations/20261226600000_ops_llm_budget.sql`._

## What it is

The academy's app on the LLM hub may make **800 model calls per day** (500 until 2026-12-27; Rishi: "Raise it to 800"). The hub's day starts at 00:00 UTC (5:30 AM
IST). Before this change, whichever job ran first could use the day's calls, and on most days much of the allowance
went unused.

Now the content worker splits 500 of those calls between four teams; the other 300 stay free for live work. It counts every call it hands the hub, and each
job sizes its batch by what its team has left today. When a team's share is used, that team's work waits in its
queue until the next UTC day. Nothing is lost: stories, tasks and drafts stay queued.

Nothing in the budget sends, posts or publishes anything. Everything that reaches a person still goes through the
approval desk (Admin > Approvals) as before.

## Teams and jobs

| Team | Share per day | Jobs (the `X-Hub-Job` tag) |
| --- | --- | --- |
| Tutor and help desk (kept back, never stopped) | 150 | `tutor-answer`, `tutor-instant`, `support-reply`, `dispatch`, `quality-check`, `safety-screen`, `health-probe` |
| Marketing and news | 180 | `summarise`, `research-plan`, `brand-draft`, `video-render`, `community`, `email-draft` |
| Learning content | 140 | `course-draft`, `assessment-draft`, `curriculum-review`, `grading-draft`, `instructor-check` |
| Everything else | 30 | `admissions-suggest`, and any tag not in the table |

The tables are `ops.llm_budgets` (team, label, daily calls), `ops.llm_jobs` (tag to team) and `ops.llm_spend`
(calls per UTC day and team).

Jobs that make no model calls (the reliability, compliance and finance checks, the designer) are not in the table
and are never held back.

## How live work is kept back

The live team's 150 calls are not a cap. Tutor answers, help desk replies and their checks are counted, but they
never wait for the budget: `ops.llm_left()` answers a very large number for them. The reserve works the other way
round: the other three teams together may use at most 350 calls, so at least 450 of the hub's 800 are left for live
work every day. The hourly capacity check keeps back what is left of the live share (150) at any moment.

The instant tutor on the website calls the hub directly, not through the worker, so its calls are not counted here.
The hub still counts them against the 800, and the reserve covers them.

## How the worker uses it

- Every model call (`chatJsonWithModel` in `services/content/src/llm.ts`) is counted once, against the call's first
  job tag, whether the hub answered or not. Counting is best effort: if the database can't be reached, the call
  still goes.
- News summaries sent as a hub background job count one call per story handed over.
- `summarise` takes at most `min(CONTENT_SUMMARY_BATCH, left)` stories per run. `CONTENT_SUMMARY_BATCH` now
  defaults to 25 (was 10); with a run every 4 hours that is up to 150 summaries a day.
- `course-draft` first runs the filler (below), then writes at most `min(10, left)` drafts per hourly run.
- The step R4 agents (`services/content/src/agents/r4.ts`) take at most `min(AGENT_TASKS_PER_RUN, left)` tasks
  each run. At 0 the log says `<job>: today's model budget is used; waits for tomorrow` and the tasks stay queued.
- The help desk chain and the tutor are never gated.
- **The hub's capacity check** (migration 20261226700000, [agents-24x7.md](agents-24x7.md), "Capacity check"): through
  the hub dashboard, each run first asks the hub `GET /v1/capacity` once. Every bulk job then takes at most
  `min(its team's calls left, min(background.left, the app's calls left − the live reserve))`, less the calls the run
  has already made. The live reserve is the live share less what the worker counted for live work today
  (`ops.llm_live_reserve()`). Non-urgent work (lesson drafts, exam pools, the review rota, social post drafts,
  research picks) waits a run when the hub says its route is failing or its free providers are nearly used. Social
  post drafts (`brand-draft`) and research picks (`research-find`) are now sized by the marketing share too. Without
  an answer (no dashboard key, an older hub, an error) the budget works as described above.
- Lesson drafts go to the hub as background jobs (job name `course-drafts`), like the news summaries, and count one
  call per draft handed over.
- Before the migration is applied, the worker works as before: nothing is counted and nothing is held back.

Calls only count when the worker talks to the hub (a `hubk_` key, the Cloudflare gateway or a `hub-*` model). A local
model such as Ollama has no daily limit and is not counted.

## The learning-content filler

`learn.draft_fill(n)` queues lesson drafts in `learn.drafts`, the same review queue instructors already use for "Draft
with AI" (Admin > Learning):

- For **published** courses only, and only while the Course builder assistant is on (Admin > Agent team).
- A quiz lesson with no quiz questions gets a quiz draft. Any other lesson with no text gets lesson notes.
- At most `n` drafts are waiting to be written at any time (drafts already queued count). The worker asks for
  `min(20, left)`.
- A lesson gets a filler draft of each kind only once. If an admin rejected it, or it failed three times, it is not
  queued again. An admin can still ask for a new one by hand.
- Filler drafts have no brief and no requester. They wait for review like any other draft: nothing reaches a lesson
  until an admin accepts it.

The filler also runs in the hourly `learn-pending` check, so lessons that still need content count as waiting work
and the learning workflow starts its model.

## The day plan and the night top-up (phase A of agents-24x7.md)

Migration 20261226700000 adds two daily runs of the Orchestrator, from the clock's tick, that hand out learning work
up to what the learning team has left (`ops.learning_room()`: `ops.llm_left` less the learning tasks and lesson
drafts already waiting, one call each):

- **06:00 IST, day plan:** one published course from the review rota (a Curriculum reviewer report), then up to 5
  exam question batches (10 questions each), keeping one call back for the hourly lesson drafts.
- **03:30 IST, night top-up:** up to 10 more question batches, then up to 3 more courses from the rota, with what is
  left before the hub's day ends at 05:30 IST. If marketing has 5 or more calls left and stories wait for a summary,
  the news job is brought forward; its summaries go through the hub's background jobs as before. Agent tasks don't
  go through background jobs yet (their handlers call the model directly), so the learning backlog is queued as
  normal tasks. Both also queue no more than the room the latest hub capacity check found for bulk work, when that check
  is for today's hub day and under 3 hours old.

Both are recorded in `ops.day_runs` with what they queued, and the morning report lists yesterday's hub use per team
against its share.

## Changing a budget

The superadmin sees **Model budget today** on Admin > Agent team: each team's calls used today and its daily share,
with a box to change the share (0 to 5000). The change takes effect at once and is written to the audit log
(`ops.llm_budget_set`). Other admins don't see the card.

Keep the four shares at or below the hub's 800 in total (they add up to 500). Once Groq's free calls for the day are used,
`hub-private` goes on to Cerebras, which is paid from credit. If the hub's limit for the AI Academy app changes on the
hub dashboard, change the shares here to match.

## Expected daily use

With today's content this is an estimate, not a measurement:

- **Marketing and news:** most of its share. Summaries are up to 25 per run, 6 runs a day, when there are new stories;
  brand drafts, video scripts and the community and email agents add a few calls each.
- **Learning content:** with phase A, about 20 to 60 calls a day while the exam pools fill (two courses short of
  60 questions need 4 or 5 batches each) and one course review a day, plus whatever lesson drafts are missing; the
  night top-up spends what is left. It depends on missing lesson content. In the seed data every lesson of the two published courses
  already has notes and every quiz lesson has questions, so the filler has nothing to queue until a course with
  empty lessons is published. The assessment, curriculum, grading and instructor agents use a few calls a day.
- **Tutor and help desk:** grows with learners; small today.
- **Everything else:** a few admissions suggestions a day.
