# Agent team step R4: the twelve later agents

- Status: **built in the pull request that adds this page**, waiting for Rishi's review and merge. Every agent here is
  marked built and **switched off**; nothing runs, and nothing reaches a person, until Rishi switches an agent on in
  Admin > Agent team and approves its first items.
- Asked for by Rishi on 2026-12-24 ("Complete the agentic implementation feature and push"). Design:
  [departments.md](departments.md) (step R4 of its section 10). Runtime: [v2-runtime.md](v2-runtime.md).
- Builds on PR #87 (the Auditor runs from the clock), merged on 2026-12-24.
- Owner: Rishi. Keep this page, [departments.md](departments.md), [ROADMAP.md](../ROADMAP.md) in step in every
  agent-team pull request.

## 1. What every agent here shares

| Piece | What it does |
|---|---|
| **Scanners** (`ops.scanners`) | SQL that turns new work in the academy into tasks, each on its own schedule, for agents that are on. The clock's tick runs them (every 2 minutes it checks which are due); the GitHub agents job runs them too. A repeat creates nothing new (stable task keys) |
| **Facts in the task** | A scanner puts everything the agent needs into the task when it creates it. Agents have no database access of their own, so the task is the whole case file |
| **Outward effects by type** | Each outward type names the function that carries it out when the superadmin approves (`ops.task_types.effect`). Approving is still the only way anything reaches a person |
| **Internal effects** | A type can save something inside the academy when its task finishes (`ops.task_types.on_done`): a preview on a post, a comment's label. Never a message to anyone |
| **Reports for you** | `owner.report`: findings, exports and reviews land on Admin > Approvals. "Mark as read" changes nothing else. Agents report only when something needs a look |
| **Admin > Approvals** | Shows every type the same way: the brief, who it reaches, the readable parts, and the draft you can edit before approving. Send back appears where the agent can redraft |
| **The clock** | Starts the GitHub agents job when tasks wait for agents that run there (`ops.clock_jobs` key `agents`, every 15 minutes while work waits) |

## 2. The agents

| Department | Agent | What it does | Model route | Ends with |
|---|---|---|---|---|
| Platform operations | **Trust and safety** (`trust-safety`) | Screens every help request between the Dispatcher and the Help desk: hides card, Aadhaar, PAN, phone and email numbers before the Help desk sees them; spam, abuse and self-harm signals by code, then a label the model picks from a fixed list. Runs with the help desk in the website | `hub-private` | Clean requests go on to the Help desk. Others wait for you as **Help request held**: Approve closes the ticket with no email, Send back passes it to the Help desk with your note |
| Platform operations | **Ops and reliability** (`reliability`) | Weekly: failing health checks, stopped agents, clock and scanner errors, emails that gave up, failed tasks, backup and restore ages, sign-ins ending within 14 days (and any `token.*` note with `{"expires": "YYYY-MM-DD"}` in team memory) | none | A report when something needs a look |
| Finance and compliance | **Compliance officer** (`compliance`) | Weekly: seller details complete (name, GSTIN, state, address, SAC), GST arithmetic on the last 90 days of invoices, invoice number gaps, paid orders without an invoice, reminder emails that still lack an unsubscribe line, and whether the policy pages answer on the site | none | A report when something needs a look |
| Finance and compliance | **Sales and finance clerk** (`finance-clerk`) | Daily: paid orders without an invoice, expired orders still pending, payment events with errors, open direct-payment orders to match, the GST export (last month and month to date, by state, as CSV), and a suggested affiliate payout batch. It never marks money as received or paid | none | A report when something needs a look, and on the 1st of each month for the export |
| Academics | **Assessment designer** (`assessment-designer`) | A final exam (20 questions) for a published course with none, and 5 questions for an empty quiz. Only once the lessons have text. Code checks every question and drops bad ones | `hub-json` | **Save drafted questions**: approving creates a *draft* exam or fills the quiz through the course builder's own checks. Nothing is published |
| Academics | **Curriculum reviewer** (`curriculum-reviewer`) | Reviews a draft course when it changes: a fixed rubric (outcomes, lessons per module, lesson content, a quiz or exam, description) plus four model criteria. Remembers the result per course | `hub-long` | A report for you |
| Instructor relations | **Instructor success** (`instructor-success`) | A readiness checklist for each draft course, and an onboarding checklist for new instructors with no course. The checklist is code; the model only writes the opening line | `hub-fast` (works without one) | **Email a checklist to an instructor** |
| Instructor relations | **Grading assistant** (`grading-assistant`) | Drafts feedback and suggested points for each submitted assignment. Never grades | `hub-private` | **Suggested feedback for the instructor**: approving shows it to the course's instructor on their grading page. The submission is not changed |
| Student success | **Admissions advisor** (`admissions-advisor`) | Picks one or two courses for a new sign-up from their headline and bio (or the beginner course when they wrote nothing), from published courses only | `hub-private` (was `hub-fast`; bios are people's own words) | **Email course suggestions**: no prices, says why they get it |
| Marketing | **Designer** (`designer`) | Draws each post's image card while it waits for your review, checks it (text fits, banned words, colour contrast) and saves a preview on the post | none | The preview and findings on Admin > Content > Brand |
| Marketing | **Community manager** (`community`) | Every 30 minutes fetches new comments on recent YouTube and Instagram posts, labels each (question, praise, spam, complaint, other) and drafts replies to questions and complaints. Never hides or deletes comments | `hub-fast` | **Reply to a public comment**: approving posts that reply once |
| Marketing | **Email marketer** (`email-marketer`) | The weekly newsletter (Fridays from 09:00 IST) from the week's picked stories and approved posts, for people who signed up at `/newsletter` and confirmed by email | `hub-json` | **Weekly newsletter**: approving queues it, at most 90 a day (under the free email limit), each with an unsubscribe link and List-Unsubscribe header |

The help chain is now Dispatcher → Trust and safety (when on) → Help desk → Quality gate → you.

**The stop switch** ([approval-desk.md](approval-desk.md), `/stop` in Telegram or Admin > Agent team) also holds these
agents' sending (Rishi, 2026-12-24, "Yes, add it"; migration `20261226200000_ops_r4_stop_switch.sql`):

- Comment replies you approved are not posted while it is on. A reply already being posted finishes.
- The newsletter, course suggestions and instructor checklists stay in the email outbox and go out when it is off.
- Approving still works while stopped; drafting, checks and reports go on. Emails people ask for themselves (sign-up
  confirmation, welcome, help answers) are not held.

## 3. Where things live

| Piece | Path |
|---|---|
| Effects, internal effects, reports, scanners, course and instructor memory, the clock's agents job | `supabase/migrations/20261225100000_ops_r4_foundation.sql` |
| Trust and safety, Ops and reliability, Compliance officer, Sales and finance clerk | `supabase/migrations/20261225110000_ops_r4_platform_finance.sql`, `services/content/src/agents/platform/` |
| Assessment designer, Curriculum reviewer, Instructor success, Grading assistant, Admissions advisor | `supabase/migrations/20261225120000_ops_r4_academics.sql`, `services/content/src/agents/academics/` |
| Designer, Community manager, Email marketer, newsletter sign-up | `supabase/migrations/20261225130000_ops_r4_marketing.sql`, `services/content/src/agents/marketing/`, `apps/web/src/app/(site)/newsletter/` |
| Running them | `services/content/src/agents/r4.ts` (the GitHub agents job), `services/content/src/learner-work.ts` (Trust and safety with the help desk) |
| Emails | `services/notifications/src/templates.ts`: `instructor_checklist`, `admissions_suggestion`, `newsletter_confirm`, `newsletter` |
| Pages | Admin > Approvals (all types), instructor grading page (suggestions), Admin > Content > Brand (previews), `/newsletter` |
| Tests | `supabase/tests/94_r4_platform_test.sql`, `95_r4_academics_test.sql`, `96_r4_marketing_test.sql`; `services/content/tests/r4-*.test.ts`; `services/notifications/tests/r4-*.test.ts` |

## 4. Rishi's steps

Nothing here changes production until you say so.

1. **Merge** this pull request (#87 is merged).
2. **Production database**: apply the five migrations in order (`20261225090000` from #87, then `20261225100000` to
   `20261225130000`) with the `db-migrate-prod` workflow, or say "apply R4 to prod". The agents stay off.
3. **Switch agents on one at a time** in Admin > Agent team. The ones with no model or settings can start at once:
   Ops and reliability, Compliance officer, Sales and finance clerk, Designer, Curriculum reviewer (needs `hub-long`).
   The ones that write to people need the private route (`hub-private`): Trust and safety, Grading assistant,
   Admissions advisor.
4. **Settings** (the setup guide task walks through these; values go straight into GitHub, never into a chat):
   - Already listed there: `CONTENT_LLM_*`, the academy's own app key, the clock's `GITHUB_TOKEN`.
   - Designer previews: GitHub secrets `SUPABASE_URL` and `SUPABASE_SECRET_KEY` (the same as the video jobs use).
   - Community manager: `YT_CLIENT_ID`, `YT_CLIENT_SECRET`, `YT_REFRESH_TOKEN` (with the `youtube.force-ssl` scope),
     and/or `IG_ACCESS_TOKEN`, `IG_USER_ID` (with `instagram_business_manage_comments`). Without them it waits.
   - Newsletter and instructor or admissions emails need the email sender running (already in the setup guide).
5. **Policy pages**: `/terms`, `/privacy`, `/refunds` and `/contact` came with PR #86; the Compliance officer checks
   those same addresses each week and reports any that stop answering.

## 5. Limits for now

- Each run, an agent takes at most as many tasks as its team has model calls left today
  ([llm-budget.md](llm-budget.md)). When the share is used, the log says it waits for tomorrow and its tasks stay
  queued. The checks that use no model are never held back.

- Direct-payment matching lists open orders by order number and amount; real matching needs a bank statement import.
- Commissions have no "approved" state, so the payout suggestion counts commissions past their hold date.
- The Community manager reads the newest 50 top-level comments per video and treats any web address as a spam sign.
- An approved exam draft is created even if the course gained an exam while it waited (two drafts are possible).
- The Grading assistant notes lateness but never takes points off for it.
- Outward drafts here have their own code checks; moving them through the Quality gate is part of step R3.
