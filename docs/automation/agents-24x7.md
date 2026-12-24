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
| Marketing and news | 180 | 120–180 (news summaries are most of it) |
| Learning content | 140 | 60–140 while the exam pools and review rota fill; the night top-up uses what's left |
| Everything else | 30 | 5–15 |
| **Total** | **500** | **about 250–400** |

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
