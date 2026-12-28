# Agent team version 2, step R2: the task runtime, departments and the approval desk

- Status: **built in this pull request**, waiting for Rishi's review and merge. Everything starts quiet: the four new
  agents are paused, and nothing reaches a person until the superadmin approves it.
- Asked for by Rishi on 2026-12-22 (IST); design: [departments.md](departments.md) (step R2 of its section 10).
- Owner: Rishi. Keep this page, [departments.md](departments.md), [agent-team.md](agent-team.md),
  [ROADMAP.md](../ROADMAP.md) and [RELEASE-PLAN.md](../RELEASE-PLAN.md) in step in every agent-team pull request.

## 1. What it adds

| Piece | What it does |
|---|---|
| **7 departments, 26 agents** | Executive office, Academics, Student success, Instructor relations, Marketing and growth, Finance and compliance, Platform operations. The 15 earlier agents moved in with their jobs unchanged; 11 new ones are listed (4 built now, 7 later). Each agent shows the LLM hub route it uses |
| **Task runtime** (`ops.tasks`) | Every piece of work is a task with one owner agent and a state that only moves along fixed arrows. A database trigger refuses any other move, and outward work can only be carried out by the superadmin |
| **Typed hand-offs** (`ops.task_types`) | Each type lists the types it may hand off to; the database refuses anything else. Inputs and model answers are checked with Zod schemas in `services/content/src/agents/contracts.ts` |
| **Memory** (`ops.memory`) | Notes by scope (team, department, agent, and per learner, course or instructor for later). Agents write memory only when a task finishes; every version is kept in the history with the task that wrote it |
| **History** (`ops.task_events`) | Append-only: every task's creation and moves, every memory write and delete, with who did it. Shown on Admin > Agent activity ([agent-activity.md](agent-activity.md)) |
| **Superadmin** | One admin account, named in `ops.settings.superadmin_id`. Only the superadmin approves, rejects or sends back agent work and changes memory. Other admins can look |
| **Admin > Approvals** | Agent work waiting for the superadmin, with the brief, the person's message, the draft and the quality gate's findings. Approve (after editing if you like, and optionally save the reply as a help note), Send back with a note, or Reject. Failed tasks can be tried again |
| **Admin > Agent memory** | The notes the agents use, with versions and sources. The superadmin adds, changes and deletes them. Layout: [admin-cards.md](../admin-cards.md) |
| **Admin > Agent team** | Grouped by department, with the superadmin, the Auditor's last result, and each agent's model route |
| **Help page** (`/dashboard/help`) | Any signed-in student or instructor can ask for help (5 a day) and read the answers. An email says when an answer is there |
| **Inbox** | New lines: agent work to approve, failed agent tasks, Auditor findings, and a warning when work waits but nobody is the superadmin |

## 2. The first chain: a help ticket

Since step R4, Trust and safety screens each request between the Dispatcher and the Help desk while it is on
([r4-agents.md](r4-agents.md)).

```
person writes on /dashboard/help
  -> intake.help    Dispatcher     rules pick the category (billing first); the model picks a label only if no rule matches
  -> support.reply  Help desk      drafts from the help notes in memory (hub-private)
  -> quality.check  Quality gate   code checks (links, contact details, money, secrets, guarantees), then a 4-rule model review
       fail, first time  -> support.reply again with the findings
       pass, or second fail -> support.send (outward)
  -> support.send   waits for the superadmin on Admin > Approvals
     (since migration 20270108000000 routine replies go to support.answer and unanswered ones to support.open: desk-tools.md)
       Approve   -> the answer is saved on the ticket and one email tells the person (same transaction)
       Send back -> a new support.reply with your note
       Reject    -> nothing is sent
```

Since phase 2 a reply that is fully covered by your help notes can go out by itself, once you switch that on
([help-autonomy.md](help-autonomy.md)). It is off.

Money questions are never marked confident and any mention of refunds or discounts fails the quality gate, so they
always reach you flagged. The Help desk never asks for passwords, codes or card details.

## 3. Models

All model calls go through the LLM hub on Cloudflare's AI Gateway at temperature 0 with a fixed seed and checked
JSON. Help tickets hold people's own words, so the Dispatcher, Help desk and Quality gate use only the
`llm-hub-private` gateway (route `hub-private`: Groq and Cerebras, no request log, no cache). Without that gateway
the Dispatcher still routes by rules, the Quality gate runs its code checks only (and says so in the brief), and the
Help desk waits.

`services/content/src/llm.ts` already speaks the gateway form (PR #55). This build adds the private gateway (the
worker swaps the gateway name in the address), a fixed seed, the answer cache for agent calls, and the answering
model's name in each task's output. With the private gateway set, the tutor's learner questions use it too.

## 4. Where things live

| Piece | Path |
|---|---|
| Departments, task types, tasks, moves, history, memory, tickets, superadmin, worker and admin functions, inbox | `supabase/migrations/20261223100000_ops_v2_runtime.sql` |
| SQL tests (state machine, contracts, claims and leases, memory, superadmin, decisions, tickets, Auditor, access) | `supabase/tests/47_runtime_test.sql` |
| Runtime, contracts, Dispatcher, Help desk, Quality gate | `services/content/src/agents/` |
| Worker tests | `services/content/tests/agents.test.ts` |
| Gateway support for every model call | `services/content/src/llm.ts`, `services/content/src/config.ts` |
| Schedules: the clock, within minutes ([clock-and-health.md](clock-and-health.md)); GitHub's own schedule as a slow fallback | `.github/workflows/ops-agents.yml` |
| The Auditor, daily at 09:00 IST inside the clock's tick (no GitHub token needed); the GitHub job is the fallback | `supabase/migrations/20261225090000_ops_auditor_on_clock.sql`, `supabase/tests/93_auditor_clock_test.sql` |
| Email `help_answered` | `services/notifications/src/templates.ts` |
| Pages | `apps/web/src/app/(app)/admin/approvals/`, `admin/memory/`, `admin/team/`, `dashboard/help/` |

Nobody reads the new tables directly: the worker (`content_service`), people and admins go through functions that
check who is calling. Decisions, memory changes and the superadmin role write `audit_log`.

## 5. Rishi's steps

Nothing here changes production until you say so.

1. **Review and merge** this pull request (after the design, #56).
2. **Test database** `ai-academy-dev`: apply `supabase/migrations/20261223100000_ops_v2_runtime.sql` (the
   `db-migrate-dev` workflow does it once `DEV_DATABASE_URL` is set, or say "apply it to test" and I'll apply it with the
   Supabase connector).
3. **Become the superadmin**: sign in as `sagebold99@gmail.com`, open Admin > Agent team, press **Make me the
   superadmin**.
4. **Write a few help notes** on Admin > Agent memory under Student success (how to sign in, video problems, how
   payments work, who to contact). The Help desk answers only from these.
5. **LLM hub settings** in GitHub → `sagebold99-gif/Ai-academy` → Settings → Secrets and variables → Actions:

   | Kind | Name | Value |
   |---|---|---|
   | Variable | `CONTENT_LLM_MODE` | `api` |
   | Variable | `CONTENT_LLM_BASE_URL` | the `llm-hub` gateway's address, as in [llm-hub.md](../llm-hub.md) (`https://gateway.ai.cloudflare.com/v1/<account id>/llm-hub/compat`) |
   | Variable | `CONTENT_LLM_MODEL` | `hub-json` |
   | Variable | `CONTENT_LLM_PRIVATE_GATEWAY` | `llm-hub-private` (it needs its Cerebras key, as the hub's setup says) |
   | Variable | `ACADEMY_SITE_URL` | `https://ai-academy-prod.vercel.app` |
   | Secret | `CONTENT_LLM_API_KEY` | the academy's Cloudflare app token (LLM-hub `docs/setup.md`, step 6) |
   | Secret | `CONTENT_DATABASE_URL` | the content worker's database login (already in the release plan, item 5.1) |

   To call through the hub dashboard with the academy's own app key instead (its own limit, every call on the
   dashboard's Activity page), use the dashboard address and key as in
   [llm-hub.md](../llm-hub.md#through-the-hub-dashboard-with-the-academys-own-app-key), and leave
   `CONTENT_LLM_PRIVATE_GATEWAY` unset until the dashboard can reach the private gateway.

6. **Switch the agents on** in Admin > Agent team: Dispatcher, Help desk, Quality gate, Auditor.
7. **Production**: the same migration on `ai-academy-prod` and promoting the new build both wait for your yes.
   The Help page appears in the menu once the build is live; before the migration is applied there, it shows the form
   but sending fails with a plain error.

No new accounts or costs: GitHub Actions in this public repo, Supabase free plan, the hub on Cloudflare's free plan.

## 6. Limits for now

- One chain is built (help tickets). The earlier agents' approvals (posts, videos, tutor answers, drafts) keep their
  own pages and inbox lines; moving them onto the task table is step R3.
- Per-learner memory exists in the schema but nothing writes it yet.
- Instructors use the same Help page; instructor-specific chains come with Instructor relations (step R4).
- The Dispatcher's screening is rules only; Trust and safety (step R4) adds a proper screen.
- If another migration later replaces `ops.inbox_items()`, it must keep the four new lines (see this migration).
