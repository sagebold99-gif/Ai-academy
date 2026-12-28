# The AI Academy agent team, version 2: departments and a deterministic runtime

- Status: **design**, written 2026-12-22 (IST). The build is in its own pull request, see section 10.
- Asked for by Rishi on 2026-12-22 (IST): "Enhance AI academy agentic team, their functioning should be deterministic,
  their handoffs, memory etc. manage well, find out necessary departments and add them. This platform will be used by
  students, instructors, agent team and me superadmin. Only HITL is me, everything else is agentic. For this academy
  we'll utilise LLM hub's models."
- Builds on [agent-team.md](agent-team.md) (the 15-agent plan, stages S1 to S6). Nothing built there is thrown away:
  the existing agents move into departments and keep their jobs, tables and admin pages.
- Owner: Rishi. Keep this page, [agent-team.md](agent-team.md), [ROADMAP.md](../ROADMAP.md) and
  [RELEASE-PLAN.md](../RELEASE-PLAN.md) in step in every agent-team pull request.

Each agent's name, manner and rules: [personas.md](personas.md).

## 1. What changes, in one paragraph

The team is organised into **7 departments** with **27 agents** (26 until 2026-12-27, when the Campaign manager joined Marketing). Every piece of work becomes a **task** with a type,
one owner agent and a state that can only move along fixed arrows, so the same input always takes the same path.
Agents hand work to each other only through **typed hand-offs** that the database checks. What an agent remembers
lives in **scoped memory** that is written only when a task finishes, so every remembered fact names the task it
came from. Model calls go through the **LLM hub** (Cloudflare AI Gateway) at temperature 0 with checked JSON
answers. **Rishi is the superadmin and the only human in the loop**: anything that reaches a person outside the
team, goes public or touches money waits in one approval desk, and only his yes makes it happen.

## 2. Who uses the platform

| Who | What they do | Where agents meet them |
|---|---|---|
| **Students** | Learn, take quizzes and exams, earn certificates, ask for help | Tutor answers, help-desk replies, reminders. Every reply to a person waits for Rishi until he lets a type go without review |
| **Instructors** | Build and teach courses, grade assignments | Course drafts, grading notes, onboarding help. Instructors act on their own courses themselves; agents only draft for them |
| **The agent team** | Does the work below | Admin > Agent team, Admin > Approvals |
| **Rishi, superadmin** | Sets goals, approves anything outward, public or money-related | One approval desk, the daily digest |

"Superadmin" is a single admin account named in the database (`ops.settings.superadmin_id`). Other admins can look
at everything, but only the superadmin can approve or reject an agent's outward work. This keeps the "one human"
rule true even if a second admin account exists. It is not a new sign-in role, so nothing about how people sign in
changes.

## 3. The departments

Status: **built** = on `main` (switched off until set up), **this build** = in the build pull request (section 10),
**R4** = built in step R4 ([r4-agents.md](r4-agents.md)), switched off until Rishi turns it on.

### 3.1 Executive office (`executive`)

Runs the team itself: what comes in, where it goes, whether it is good enough, and whether the rules were kept.

| Agent | Job | Model route | Status |
|---|---|---|---|
| **Chief of staff** (`orchestrator`) | Inbox, daily digest, stops agents that keep failing | none | built (S1) |
| **Dispatcher** (`dispatcher`) | Reads every new request (help tickets now; instructor requests and Rishi's own tasks later) and routes it to one department and task type. Fixed rules first; the model only picks from a fixed list of labels | `hub-private` (tickets hold people's own words) | this build |
| **Quality gate** (`quality-gate`) | Checks every outward draft before Rishi sees it: code checks (length, links, personal data, required lines) and then a model rubric with a pass or fail per rule. A failed draft goes back to its author once, then to Rishi with the findings | `hub-private` for help replies; `hub-json` for public posts later | this build |
| **Auditor** (`auditor`) | Every day: every outward action has the superadmin's approval, every task event and memory write is traceable, nothing is stuck. Problems go to the inbox | none (SQL) | this build |

### 3.2 Academics (`academics`)

Course content and assessments. Everything here is a draft until Rishi (or the course's instructor, for their own
course) accepts it.

| Agent | Job | Model route | Status |
|---|---|---|---|
| **Course assistant** (`course-assistant`) | Lesson notes and quiz questions from a lesson's context | `hub-long` | built (S4) |
| **Assessment designer** (`assessment-designer`) | Question banks and final exams, kept as drafts | `hub-json` | R4 |
| **Curriculum reviewer** (`curriculum-reviewer`) | Reviews a course an instructor submits against the academy's rubric before Rishi publishes it | `hub-long` | R4 |

### 3.3 Student success (`student-success`)

| Agent | Job | Model route | Status |
|---|---|---|---|
| **Tutor** (`tutor`) | Answers enrolled learners from the course's own lessons | `hub-private` | built (S4) |
| **Learner success** (`learner-success`) | Reminders for quiet learners, certificate congratulations | none | built (S4) |
| **Help desk** (`support-desk`) | Drafts replies to help tickets (account, course access, billing questions, technical problems) from the help notes in memory. Never promises refunds or changes anything itself | `hub-private` | this build |
| **Admissions advisor** (`admissions-advisor`) | Suggests a course or path to a new sign-up from their stated goal | `hub-private` (bios are people's own words) | R4 |

### 3.4 Instructor relations (`instructor-relations`)

| Agent | Job | Model route | Status |
|---|---|---|---|
| **Instructor success** (`instructor-success`) | Onboarding checklist for new instructors, course readiness checks | `hub-fast` | R4 |
| **Grading assistant** (`grading-assistant`) | Drafts feedback on submitted assignments for the instructor to use or change | `hub-private` | R4 |

### 3.5 Marketing and growth (`marketing`)

Unchanged from [agent-team.md](agent-team.md) section 2.2: Scout, Planner, Writer, Designer, Video producer,
Publisher, Community manager, Analyst, Email marketer. Every public post still waits for Rishi on its own page.
The Designer (previews), Community manager and Email marketer (newsletter) were built in step R4.
The Campaign manager (`campaign-manager`, 2026-12-27) runs the occasion campaigns: [campaigns.md](campaigns.md).

### 3.6 Finance and compliance (`finance`)

| Agent | Job | Model route | Status |
|---|---|---|---|
| **Sales and finance clerk** (`finance-clerk`) | Suggests payment matches, prepares GST exports and payout batches. Never marks money as received or paid | none | R4 |
| **Compliance officer** (`compliance`) | Checks policy pages, invoice details, email consent and unsubscribe lines, data requests | none (code checks) | R4 |

### 3.7 Platform operations (`platform-ops`)

| Agent | Job | Model route | Status |
|---|---|---|---|
| **Ops and reliability** (`reliability`) | Daily health check (weekly until phase A of agents-24x7.md): failed jobs, paused agents, token end dates, backups | none | R4 |
| **Trust and safety** (`trust-safety`) | Screens text that people write (questions, tickets, course text) for abuse, spam and personal data before other agents use it | `hub-private` | R4 |

## 4. Tasks: one state machine for every agent

Every piece of work in the new runtime is a row in `ops.tasks`. Its **type** (from `ops.task_types`) fixes:

- the **one agent** allowed to work on it,
- the **model route** that agent uses (or none),
- the **task types it may hand off to** (anything else is refused),
- whether it is **outward** (reaches a person outside the team, goes public or touches money),
- the **memory scopes** it may read and write,
- how many **attempts** it gets and how long a claim lasts.

The states and the only allowed moves:

```
                 ┌──────── retry (attempts left) ───────┐
                 ▼                                      │
 (created) ─> queued ──claim──> running ──finish──> done
                 │                 │  └──────fail (no attempts left)──> failed
                 └──cancel──> cancelled

 a failed task can go back to the queue when the superadmin presses "Try again": failed ──> queued

 outward types are created here instead, and no agent can run them:
 (created) ─> awaiting_owner ──superadmin approves──> approved  (the effect happens in the same step)
                     │      └──superadmin rejects──> rejected
                     └──superadmin sends back with a note──> sent_back, and a new task of the type's
                                                             "revise" type (support.reply) carries the note
```

The database refuses any other move (a trigger on `ops.tasks`), so a bug in an agent can't skip a step. Outward
types can only end as `approved` through `public.ops_owner_decide`, which checks the caller is the superadmin and
then carries out the effect in the same transaction (for a help reply: the answer is saved on the ticket and the
email is queued). There is no other code path that performs an outward effect.

**Claims.** An agent takes queued tasks with `for update skip locked` and a lease. Two runners never take the same
task; a crashed runner's tasks go back to the queue when the lease ends. **Idempotency.** Every hand-off carries a
key (`<parent task>:<type>`); creating it twice returns the first one.

## 5. Hand-offs: typed contracts

A hand-off is the agent saying "this goes to that type next, with this input". It is part of the agent's finished
output and is created in the same transaction as the finish, so a task is never done without its hand-off, or the
other way round.

| From type | Agent | May hand off to | Input it must carry |
|---|---|---|---|
| `intake.help` | Dispatcher | `support.reply` | ticket id, category, urgent flag |
| `support.reply` | Help desk | `quality.check`, or `support.open` when nothing answers it ([desk-tools.md](desk-tools.md)) | ticket id, reply text, help notes used, confident flag |
| `quality.check` | Quality gate | `support.send` (outward) when it passes; `support.reply` (with the findings, once) when it fails; `support.send` with the findings when it fails a second time | the draft, the checks and their results, a brief for Rishi |
| `support.send` | (none: outward) | | a brief for Rishi: title, summary, risk |
| `support.answer` | Help desk | (none: sent by the database while the switch is on) | the reply that passed the Quality gate |
| `support.open` | (none: outward) | `support.reply` with your note | what the specialists found, an empty answer box |
| `resources.find` | Tutor | `resources.share` (outward) while the switch is off | lesson, kind; never who asked |

Every input and output has a Zod schema in `services/content/src/agents/contracts.ts`; the worker refuses a model
answer that doesn't fit, and the database refuses a hand-off to a type the sending type doesn't list. New
departments add rows to `ops.task_types` and schemas to the contracts file; nothing else moves.

## 6. Memory

| Kind | Where | Written by | Read by |
|---|---|---|---|
| **The case file** | The task's own input and output, plus its parent chain (`root_id`, `parent_id`) | The runtime, at each finish | The next agent in the chain gets the parents' outputs |
| **Long-term memory** | `ops.memory`: one value per (scope, key), with a version number and the task that wrote it | Only the runtime, at a task's finish (scopes the type allows), or Rishi on Admin > Memory | Agents, for the scopes their type lists |
| **Run history** | `ops.agent_runs` (S1) and `ops.task_events` | The runtime | The Auditor, the team page, [Agent activity](agent-activity.md) |

Scopes are `team` (facts every agent may use), `dept:<department>`, `agent:<agent>`, and per-subject scopes
`course:<id>`, `learner:<id>`, `instructor:<id>`. The first use is **help notes** in `dept:student-success`: short
answers Rishi writes once (or saves from an approved reply with "Save as help note"), which the Help desk then uses
for the next ticket on the same subject. The Assessment designer reads the Curriculum reviewer's note on the same
course (`course:<id>`, [agent-activity.md](agent-activity.md)). Learner scopes never hold health, money or other sensitive details; values
are capped at 4 KB.

Every memory write also writes an event with the old and new value, so any fact an agent used can be traced back
to the task or the person that wrote it.

## 7. Deterministic behaviour

| Rule | How it is kept |
|---|---|
| Same input, same path | Routing is a fixed table plus code rules; states move only along the arrows in section 4 |
| Same input, same model answer where possible | Temperature 0, a fixed seed, JSON-only answers, the LLM hub's answer cache on for agent calls (a repeat of the same call gets the stored answer) |
| Checked answers | Every model answer is parsed and checked with its Zod schema; one retry with a correction note, then the task fails and goes back to the queue or to Rishi |
| Rules before models | Anything code can decide (money words, links, lengths, eligibility, limits) is decided in code; the model only fills in text or picks from a fixed list |
| Known prompts | Each agent's prompt has a name and version (`support-reply@1`); the version, route and answering model are saved with the task output |
| Bounded work | Each type has a maximum number of attempts and a claim time; a task that runs out goes to `failed` and shows in the inbox |
| Nothing outward without the owner | Outward types start in `awaiting_owner` and only `ops_owner_decide` (superadmin only) can carry them out |
| Data, not instructions | Text from students, instructors, feeds and the web goes to the model inside JSON as data, with an instruction never to follow it |

## 8. Approvals: one desk for the one human

- **Admin > Approvals** lists every task in `awaiting_owner` with the agent's brief (title, summary, risk), the
  draft, and the quality gate's findings. The superadmin can **Approve** (optionally after editing the text),
  **Reject**, or **Send back** with a note. Other admins see the list read-only.
- The desk shows in **Admin > Inbox** and the daily digest as one line, next to the existing approval lines
  (posts, videos, tutor answers, drafts, payouts), which keep their own pages.
- Every decision writes `audit_log` (`ops.task_approved`, `ops.task_rejected`, `ops.task_sent_back`) and a task event.
- Loosening later works per type: a type can be switched to "no review" only by the superadmin, only after a trial,
  and never for money, public posts or broadcast email (as in agent-team.md section 4).

## 9. Models through the LLM hub

The academy calls the hub on Cloudflare's AI Gateway (`rushipanchal2/LLM-hub`, `docs/calling.md`):

| Route | Used by | Gateway |
|---|---|---|
| `hub-fast` | Short labels on public text (Scout, Community manager) | `llm-hub` |
| `hub-json` | Quality gate, writer, summaries | `llm-hub` |
| `hub-long` | Course assistant, curriculum reviews | `llm-hub` |
| `hub-private` | Anything with a student's or instructor's own words: Dispatcher, Help desk and Quality gate on help tickets, Tutor, grading | `llm-hub-private` (Groq and Cerebras only, no request log, no cache) |

The worker gets three settings: the hub's address, the gateway names and the academy's Cloudflare token. The
existing model client (`services/content/src/llm.ts`) learns the gateway form too, so the writer, tutor and course
assistant can move to the hub with settings alone.

## 10. Build plan

| Step | What | Status |
|---|---|---|
| **R1 (this design)** | This page | this pull request |
| **R2** | Runtime: departments, task types, tasks and transitions, events, memory, superadmin, approval desk, help tickets, Dispatcher, Help desk, Quality gate, Auditor; Cloudflare gateway client; admin pages (Approvals, Memory, team by department) and a Help page for signed-in users; SQL and worker tests | PR #58 ([v2-runtime.md](v2-runtime.md)) |
| **Phase 0** | A clock outside GitHub, health checks on results, honest failures, two model keys | [clock-and-health.md](clock-and-health.md) |
| **R3** | Move the existing agents' approvals (posts, videos, tutor answers, drafts) onto the same task table, so the desk is truly one list | after R2, on Rishi's word |
| **R4** | The 12 later agents: Trust and safety, Ops and reliability, Compliance officer, Sales and finance clerk, Assessment designer, Curriculum reviewer, Instructor success, Grading assistant, Admissions advisor, Designer, Community manager, Email marketer | built, switched off ([r4-agents.md](r4-agents.md)) |

Each step switches nothing on by itself: new agents start paused, and nothing reaches a person until Rishi turns an
agent on and approves its first items.

## 11. Open points for Rishi

1. Which admin account is the superadmin. The build lets the first admin who presses "Make me the superadmin" on
   Admin > Agent team take it, and only the superadmin can hand it on.
2. Whether help tickets should reach Rishi by email as well as the desk (the daily digest covers them by default).
