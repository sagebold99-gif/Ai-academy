# The agent team, around the clock

_Plan written 2026-12-25 (Rishi, 24 Dec: run AI Academy fully agentic on the LLM hub, 24/7, with Rishi as the only
person in the loop for now; host 3 small models later and use the hub's free tiers for the rest). This page is the
plan; each phase links its pull request when it lands._

## Where things stand (24 Dec 2026)

- All 26 agents in 7 departments are built and switched on in production.
- Work runs from two places: the website's clock (`ops.clock_tick`, every few minutes) and GitHub Actions jobs
  that the clock starts (`ops.clock_jobs`, see [clock-and-health.md](clock-and-health.md)).
- Every model call goes through the LLM hub on the AI Academy app key: 500 calls per UTC day, split per team by
  the day's model budget ([llm-budget.md](llm-budget.md)): 150 kept back for the tutor and help desk, 180
  marketing, 140 learning content, 30 everything else.
- Anything that reaches a person (emails, posts, replies, saved exams, shared feedback) waits on the approval desk
  (Admin > Approvals) for the superadmin. The stop switch holds everything that leaves the academy.
- An agent that fails 3 runs in a row pauses itself (`ops.agent_ran`).

What is missing for a team that works all day without being asked:

1. **Not enough work.** Most agents only react: a new sign-up, a help ticket, a draft course. On a quiet day the
   learning share of the budget goes unused (all 33 published lessons already have notes and quizzes).
2. **Unused budget is lost.** The hub's day ends at 05:30 IST. Whatever a team didn't use by then is gone.
3. **Models are fixed in code.** Each agent's route (`hub-fast`, `hub-json`, `hub-long`, `hub-private`) is written in
   the worker, so moving an agent to a small self-hosted model later means a code change.
4. **No one summary.** The owner has to look in several places to see what the team did overnight.

## The day, in IST

| Time (IST) | What runs | Who |
| --- | --- | --- |
| Every 5–15 min, all day | Help tickets, tutor questions, safety screens, quality checks | Dispatcher, Help desk, Tutor, Trust and safety, Quality gate (live share, never held back) |
| Every 15 min | Scanners find new work; queued agent tasks run; course drafts every hour | All departments, within their share |
| Every 4 hours | News: ingest and summaries | Scout, Writer |
| 02:00 | Database backup | Platform |
| 03:00 | Old video files cleaned up | Video producer |
| **03:30** | **Night top-up (new)**: whatever marketing and learning shares are left go to backlog work as hub background jobs | Chief of staff |
| 05:30 | Hub day starts; each team's share resets. Social post drafts for the next 3 days | Writer, Designer |
| 05:50, 06:10 | Research picks for videos; video insights | Researcher, Analyst |
| **06:00** | **Day plan (new)**: the day's work queued for each team up to its share. **Morning report (new)** on the approval desk | Chief of staff |
| 08:00 | Digest email | Chief of staff |
| 09:00 | Auditor checks the rules held | Auditor |
| 10:30 | Learner nudges | Learner success |
| Sunday 18:00 | Week plan | Planner |

## Phase A: now, on the hub's free models

Built in code and a migration; nothing new for the owner to set up.

**Status: built** in migration `20261226700000_ops_agents_24x7.sql` (pull request `claude/agents-24x7-a`), waiting for
the owner's merge and a yes to apply it to production. What was built, in short:

- **A1** `ops.llm_routes` lists the routes the worker knows (the hub's four; phase B adds `slm-*` rows), and
  `ops.agents.route` must be one of them (it already held route names, so nothing needed renaming).
  `ops.agents.private_words` marks the 7 agents that read people's own words; `public.ops_agent_route_set` (superadmin
  only, audited) refuses a shared route for them, and the worker refuses it again in code (`pickRoute` in
  `services/content/src/llm.ts`) whatever the database says. The worker and the website's help desk read
  `ops.agent_routes()` once per run. Admin > Agent team shows each route and, for the superadmin, a route picker
  when there is more than one allowed route.
- `[TEST]` courses are left out of the review rota and the exam pools (migration 20261230000000).
- **A2** `ops.plan_day()`: one published course from the review rota (`ops.rota_due()`: never reviewed first, then the
  oldest review, none in 30 days; type `curriculum.review` with `published: true`, its report is read-only), then up
  to 5 exam question batches (`ops.pool_due()`: published courses whose final exam has under 60 questions and no batch
  waiting; type `assessment.pool`, 10 questions each). Approving a batch adds the new questions to the exam if it is a
  draft nobody has taken, or to a new DRAFT copy of a published exam with the same questions per sitting. Nothing is
  published. The plan never queues more than `ops.learning_room()`.
- **A3** `ops.night_topup()`: the learning share's leftover goes to more batches and more of the rota; marketing's
  leftover brings the news job forward when stories wait (their summaries already use the hub's background jobs).
  Agent tasks still call the model directly, so the learning backlog is queued as normal tasks, not background jobs
  (lesson drafts do go as background jobs since A6; exam question pools don't, see "Capacity check").
- **A4** `ops.morning_report()`: one `owner.report` a day ("Agent team, 25 Dec: … done, … failed, … paused, … wait on
  you") with departments' last 24 hours, paused and switched-off agents with their last error, agents waiting on a
  key (the worker now records `ops.agents.waiting_on`) or with tasks queued over a day, yesterday's hub use per team
  against its share, and what waits on the owner by kind, oldest first.
- **A5** The Reliability scanner is now `reliability-daily` (one check per IST day, facts for the last day) and lists
  every paused agent, switched on or not.
- The three runs go through `ops.day_runs_if_due()` from `ops.clock_tick`, are recorded as Orchestrator runs
  (`plan-day`, `night-top-up`, `morning-report`) and once per IST day in `ops.day_runs`.
- **A6** The hub's capacity check (below): each run sizes bulk work to what the hub says is left, holds non-urgent
  work while its route is failing, sends lesson drafts as hub background jobs, and the morning report and Admin >
  Agent team show the latest check.

### Capacity check (A6)

The LLM hub answers `GET /v1/capacity` (same base URL as the model calls, the app key in `Authorization`; LLM-hub
`docs/dashboard.md`, "Capacity for agents") with what the AI Academy app has left today: the app's and the key's
calls used and left, how many of them background work may still use (`background.left`: background jobs stop at 70%
of the day, live calls included), each provider's room on its free tier and whether it runs on a credit (Cerebras's
trial and Nebius are `paid_from: "credit"`), each route's failures in the last 15 minutes, and the hub's warnings.

The content worker (`services/content/src/hub-capacity.ts`) asks once per process run, only through the hub
dashboard (a `hubk_` key), with a 10 second timeout. Any error, or an older hub that answers 404, gives no answer, and
then everything works exactly as before. The key and the person's email are never logged or kept.

**Sizing.** Every job that does bulk work (anything not live) now takes at most

`allowance = min(its team's calls left today (ops.llm_left), the hub's room)`

where the hub's room is `min(background.left, app calls left − live reserve)`, less the calls this run has already
made since the check. The live reserve is the live team's share in `ops.llm_budgets` less what the worker counted for
live work today (`ops.llm_live_reserve()`; 150 before this migration). The website's instant tutor isn't counted by
the worker, so the reserve errs on the large side. This covers news summaries, lesson drafts and the filler, the R4
agents (through their `left` hook: exam question pools, the review rota, community, email, grading drafts,
instructor checks, admissions), social post drafts (`brand-draft`, at most one draft per call allowed) and research
picks (`research-find`). The day plan and the night top-up (SQL, `ops.learning_room()`) also queue no more than the
room the latest check found (`ops.hub_bulk_left()`, when the check is for today's hub day and under 3 hours old).
**Live work is never sized or held:** tutor answers, the help desk chain (dispatcher, support desk, quality gate,
trust and safety), the instant tutor and the health probe.

**Holding.** Non-urgent work waits a run, with a log line such as
`course-draft: held, hub warns route hub-long is failing (3 of its last 6 calls in 15 minutes); next run tries again`,
when the route it would use:

- failed 20% or more of its last 15 minutes (5 calls or more; the hub's own warning level), or the hub's warnings say
  `<route> failed ...`; or
- has every free-tier provider behind it at 90% or more of today's limit, or with no requests or tokens left.
  Providers paid from a credit don't count: a big batch shouldn't count on them, so they don't keep a route open.

Non-urgent work is: lesson drafts and the filler (`course-draft`), exam question pools (`assessment-draft`), the
review rota (`curriculum-review`), social post drafts (`brand-draft`) and research picks (`research-plan`); the night
top-up's tasks are these same agents' tasks. News summaries are not held: they go as background jobs and the hub
enforces its own share. A held lesson-draft run still reads finished hub jobs (no model call); a held brand-draft run
still warns about expiring tokens.

**Lesson drafts as background jobs.** `course-draft` now works like the news summaries
(`services/content/src/learn/jobs.ts`): it reads its finished jobs from earlier runs (job name `course-drafts`), checks
each answer with the same schema as a direct call (notes 200 to 20,000 characters; 3 to 5 quiz questions with valid
answers), saves it for review or records a failed try (a draft fails for good after 3), and deletes the job. Drafts
still in an unfinished job keep their claim (`learn.draft_touch`), so they aren't sent twice. Up to `allowance`
new drafts go as one job, and the run waits up to `CONTENT_JOB_WAIT_MS` for it. Without the hub's jobs (404),
with `CONTENT_LLM_JOBS=off`, or when the route has been moved to a private one (`hub-private`, `slm-*`), drafts are
direct calls as before. Lesson drafts hold course text only, never a learner's words.

**Exam question pools stay direct calls.** They are R4 agent tasks: the runtime claims a task with a lease, runs its
handler and must finish or fail it in the same run, with its hand-off to the approval desk. Sending the call as a
background job would mean parking a claimed task across runs (a new task state, lease renewal, and collecting the
answer outside the handler), which the runtime doesn't have. At most 15 batches a day (5 in the day plan, 10 in the
night top-up), each one call, so they are sized and held as above but not moved.

**Visibility.** After each check the worker keeps a snapshot (the hub's day; the app's calls used, limit and left;
background left and where it stops; the room it worked out for bulk work and the live reserve; each provider's room
and `paid_from`; up to 10 warnings) in `ops.hub_capacity` (one row, written only by `content_service` through
`ops.hub_capacity_save`, which drops any person's details). The morning report gets a **Hub capacity** section when a
check from the last 24 hours exists (app calls left, background left, providers at 80% or more of their limit, the
hub's warnings), and Admin > Agent team shows the latest check next to the model budget (superadmin only, like the
budget card).

### A1. Each agent's model route lives in the database

`ops.agents.route` already describes each agent's route. The worker will read it at the start of each run and use
it instead of the route written in code, falling back to the code's route when the column is empty or names a
route the hub doesn't have. The private rule stays in code: an agent that reads people's own words can only use
`hub-private` (or, in phase B, our own small models). Admin > Agent team shows the route and lets the superadmin
change it. This is what lets phase B move agents to small models with a setting, not a release.

### A2. The day plan (06:00 IST)

A new planner step, run by the Chief of staff, queues the day's work up to each team's share:

- **Learning content (140)**
  - Lesson gaps: drafts for published lessons with no notes or quiz (the budget's filler, already built).
  - Course review rota: one published course a day gets a full review by the Curriculum reviewer, oldest review
    first, so every course is read again at least once a month. The result is a report on the desk (read only).
  - Exam question pool: for each published course whose final exam pool has fewer than 60 questions, the
    Assessment designer drafts 10 more. They reach the desk as one item per course; approving adds them to the
    draft exam, and publishing stays with the owner or the instructor.
- **Marketing (180)**: news summaries (now up to 25 a run), post drafts for the next 3 days, research picks. The
  plan only checks these ran and lists what waits on the desk; their own schedules stay as they are.
- **Everything else (30)**: admissions suggestions for new sign-ups, as now.

### A3. The night top-up (03:30 IST)

Two hours before the hub's day ends, the planner looks at what is left of the marketing and learning shares and
hands that many calls of backlog work to the hub as background jobs (the hub's own jobs API, which already stops
background work at 70% of the day so learners keep room): more exam pool questions, the next course on the review
rota, older news stories not yet summarised. Background jobs can't use `hub-private`, so only work with no
learner's own words goes this way.

### A4. The morning report (06:00 IST)

One item on the approval desk, marked read when approved:

- per department: tasks done, tasks failed, agents paused (and why), agents waiting on a key;
- hub use yesterday per team against its share;
- what waits on the owner: desk items by kind, oldest first.

It replaces nothing; the 08:00 digest email stays.

### A5. Staying up

- Auto-pause after 3 failures stays. The morning report lists paused agents so they don't stay paused unnoticed.
- The Reliability agent's check moves from weekly to daily (no model calls).
- A job that hits its team's share waits for the next day and says so in its log; nothing is dropped.

## Every agent, every day

Rishi, 2026-12-25: "All team agent should work daily, support is live 24*7". Migration
20261226800000_ops_agents_daily.sql gives each agent a duty (`ops.agents.duty`) and its persona's name
(`ops.agents.persona`, see [personas.md](personas.md)):

| Duty | Agents | How it works |
| --- | --- | --- |
| On call, day and night | Ada (tutor), Sam (help desk), Raksha (trust and safety), Disha (dispatcher), Vera (quality gate), Neha (admissions), Priya (grading), Mira (course assistant), Ira (designer), Pia (publisher) | The clock checks every 2 minutes and the agent job runs every 15; they work the moment something arrives. |
| Daily, on a schedule | Arjun, Satya, Lekha, Nora, Ojas, Rohan, Nikhil, Gauri, Kiran, Kabir, Zoya, Dev, Aarav, Anaya, Sana | Their checks, plans and drafts run every day. Nora's compliance check is now daily (was weekly) and Anaya's planner runs every evening at 18:00 IST (was Sundays). |
| Weekly | Tanya (newsletter) | Fridays from 09:00 IST, so subscribers get one email a week. |

The morning report's section "Every agent, last 24 hours" has one line per agent: how many runs, "checked, nothing
to do", "on duty, nothing came in", what it waits for, or "did not run, though it should run every day". A missed daily
run raises the report's risk to medium and is counted in its summary.

Waiting on the owner: Sana (comments), Pia (posting) and Aarav (views and reach) need the YouTube, Instagram and
LinkedIn keys in GitHub before they have anything to do.

## Standing work

Rishi, 2026-12-26: "some agents can function on a daily basis, like marketing: someone can collect news or summarise AI
papers, add a section on the website for that. Even with no students, other agents can have some task every day, and
when student work is available, prioritise it. Their report should come to me in the morning report." And: "as we are
just starting, marketing, sales, branding, digital marketing teams should be active now". Migration
20261231200000_ops_standing_work.sql:

| Team | Agent | Every day | Ends on the desk as |
| --- | --- | --- | --- |
| Marketing | Kabir, Zoya | News write-ups: 12 a day (was 3) | `site.publish`, once a day from 09:00 IST |
| Marketing | Dev | Three new AI papers explained (research Shorts switched on, 3 a day) | `site.publish` (and the video, as before) |
| Marketing | Zoya, Ira | LinkedIn and Instagram post drafts on their posting days (drafting switched back on) | each post, as before; an approved post goes out only once the network's keys are set |
| Academics | Mira | A refresh of one lesson per published course (up to 5, not [TEST] courses), once a day | a notes draft in the Course builder |
| Academics | Nikhil, Gauri | Exam question batches and the monthly review rota, as before | as before |
| Student success | Sam | Three new help notes from the course list | `help.notes`; approving saves them as your help notes |

- **Learners first.** Standing tasks carry `standing: true`. `ops.task_claim` hands an agent its learners' and
  instructors' work first, and standing work only after it. Standing work never starts the fast lane (the 2-minute
  learner path); it waits for the 15-minute agent job.
- **The site.** `/news` has two sections, AI news and AI papers explained, from `public.site_feed`: only write-ups you
  approved for the site, newest first. Rejecting the day's item keeps them all off; an edited approval can drop items.
  How the page shows them (cards, pictures, swiping, the newsletter sign-up): [../news-page.md](../news-page.md).
- **The morning report.** Each agent's line says what it finished (runs, items done, standing tasks done). Today's plan
  lists the standing work queued and the news page: write-ups in the last 24 hours, on the site, and waiting for you.
- **Budget.** About 12 news and 3 paper calls (marketing), up to 5 refresh drafts plus the exam and review work
  (learning), and one help-notes call (`help-notes`, the "other" share). Everything stays inside each team's daily share.
- **Not built.** Sales outreach to people who haven't asked to hear from the academy (cold email or messages) is left
  out: it needs their consent first. Brand copy and SEO articles beyond the news page are a later step.

## Phase B: three small models of our own

When the owner has the free Oracle Arm server running (steps in the hub plan, linked below), the hub gets three
routes served from it through a Cloudflare Tunnel: Qwen3.5 2B for short labels and private checks, Granite 4.2 3B
for checklists and tool steps, Qwen3 Embedding 0.6B for lookups. With A1 in place, moving agents is a setting:

| Agent | Today | Phase B |
| --- | --- | --- |
| Dispatcher, Trust and safety, Admissions advisor, Quality gate on help replies | `hub-private` | Qwen3.5 2B |
| Instructor success, Compliance wording, weekly ops summary | `hub-json` | Granite 4.2 3B |
| Tutor and Course assistant lesson lookup | whole lessons in the prompt | Qwen3 Embedding 0.6B (needs a lesson-chunk index; separate PR) |
| Tutor answers, help desk replies, grading | `hub-private` | stay on `hub-private` (a 3B model on CPU takes about 2 minutes a reply) |

This frees most of the live share for learners and adds room for the learning and marketing teams.

## Phase C: a person per department

The owner stays the only human for now. When people join, each department gets a lead who sees and decides that
department's desk items; the superadmin keeps the stop switch and the budget. Not built yet.

## Expected daily hub use (phase A)

| Team | Share | Expected use |
| --- | --- | --- |
| Tutor and help desk | 150 kept back | 20–60, rising with learners |
| Marketing and news | 180 | 110–170 (news summaries are most of it; social drafts and research now count here too) |
| Learning content | 140 | 50–130 while the exam pools and review rota fill; the night top-up uses what's left |
| Everything else | 30 | 5–15 |
| **Total** | **500** | **about 230–370** |

With the capacity check, bulk work together never goes past the hub's background room (350 of 500 a day at the
hub's 70% share) or the app's calls left less the live reserve, whichever is lower; on days when a free provider runs
out or a route fails, the learning backlog and drafting wait for the next run instead of failing.

## What stays with the owner

- Every item on the approval desk: posts, emails, replies, saved exams, shared feedback.
- Merging pull requests and saying yes to each production database change.
- Phase B setup steps (Oracle sign-up), when ready.

## Links

- Model budget: [llm-budget.md](llm-budget.md)
- Approval desk and stop switch: [approval-desk.md](approval-desk.md)
- Departments and agents: [departments.md](departments.md), [r4-agents.md](r4-agents.md)
- Clock and schedules: [clock-and-health.md](clock-and-health.md)
- Hub plan (budget ideas, free models, small models, hosting): kept private with the owner
