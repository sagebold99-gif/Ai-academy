# Agent team, stage S1: the orchestrator

- Status: **built, in review** (branch `feature/ops-s1-orchestrator`). Everything starts quiet: the inbox and team
  pages work as soon as the migration is applied, and the daily digest stays off until Rishi turns it on.
- Asked for by Rishi on 2026-12-20 ("Start building it", for stage S1 of [agent-team.md](agent-team.md)).
- Owner: Rishi. Keep this page, [agent-team.md](agent-team.md), [ROADMAP.md](../ROADMAP.md) and
  [RELEASE-PLAN.md](../RELEASE-PLAN.md) in step in every agent-team pull request.

## 1. What it adds

| Piece | What it does |
|---|---|
| **Admin > Inbox** (`/admin/inbox`) | One list of everything that waits for you: posts and videos to approve, affiliate payout requests, assignments to grade, posts, videos and YouTube uploads that failed, channels reporting an error, channel sign-ins ending within 7 days, agents that stopped. Each line links to the page where you act. The admin overview shows the total. |
| **Admin > Agent team** (`/admin/team`) | The whole team from the plan (15 agents), grouped by squad. Built agents show their last run, last good run, runs and failures in the last 7 days, the last error, and a Pause / Turn on button. Agents of later stages show as "Later stage". The last 15 runs are listed at the bottom. |
| **Runs and switches** | Every content worker job now runs as its agent (`packages/shared/src/agents.ts`): news collection is the Scout, summaries and posts the Writer, videos the Video producer, posting and clean-up the Publisher, and the morning video numbers (C4) the Analyst. A paused agent's runs are skipped. |
| **Auto-stop** | An agent that fails 3 runs in a row stops itself, shows in the inbox and the digest, and runs again once you press "Turn back on". This keeps, for example, an expired Instagram sign-in from failing every 15 minutes. |
| **Daily digest** | One email to every admin at about 08:00 IST (workflow `ops-digest`) with the inbox lines and any stopped agents. It goes through the notifications outbox, like the other emails. Off until you turn it on. |
| **One email instead of three** | While the digest is on, the separate "posts ready" and "videos ready" emails are skipped (a setting on the Agent team page; on by default). |

Nothing in S1 posts, sends to learners, approves or pays anything. The orchestrator only records runs, switches
agents, counts what waits and emails admins.

## 2. Where things live

| Piece | Path |
|---|---|
| Tables `ops.settings`, `ops.agents`, `ops.agent_runs`; worker functions `ops.run_start`, `ops.run_finish`, `ops.send_digest`; inbox `ops.inbox_items`; admin functions `public.ops_admin_*` | `supabase/migrations/20261222200000_ops_s1_orchestrator.sql` |
| SQL tests (runs, auto-stop, inbox, digest, review-email hand-over, access) | `supabase/tests/44_ops_test.sql` |
| Job to agent map, inbox labels, safe error text | `packages/shared/src/agents.ts` |
| Worker wrapper and digest job | `services/content/src/ops.ts`, `services/content/src/index.ts` |
| Digest schedule | `.github/workflows/ops-digest.yml` |
| Digest email | `services/notifications/src/templates.ts` (`ops_daily_digest`) |
| Admin pages | `apps/web/src/app/(app)/admin/inbox/`, `apps/web/src/app/(app)/admin/team/` |

The ops tables can't be read directly by anyone: the worker (role `content_service`) and admins go through the
functions, and every admin change writes `audit_log` (`ops.agent_switched`, `ops.settings_saved`). Run errors are
stored as one line of at most 300 characters with links and long tokens removed, because the inbox and the public
Actions logs show them.

## 3. Rishi's steps

1. Review and merge this pull request.
2. Apply the migration: it goes onto `ai-academy-dev` with the others when the `db-migrate-dev` workflow runs
   (needs the `DEV_DATABASE_URL` secret, release plan item 1.2).
3. Open Admin > Inbox and Admin > Agent team on the test site. They work right away.
4. When the content worker is set up (`CONTENT_DATABASE_URL`, release plan item 5.1), tick "Send me one email at
   about 8 AM" on Admin > Agent team. The email needs the notifications service to be running (Cloud Run, PR #25),
   like every other academy email.

No new accounts, secrets or costs: the digest uses the existing `CONTENT_DATABASE_URL` secret and GitHub Actions'
free minutes in this public repo.

## 4. What comes next (S2)

The Planner (weekly content calendar you approve once) and the Analyst with the AI news page (C4). S2 adds the
`ops.work_items` table that the plan describes, so items flow from idea to measured; S1's inbox already reads the
existing post, video, payout and assignment tables, so nothing had to move for it.
