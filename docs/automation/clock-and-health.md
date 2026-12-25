# Agent-run academy, phase 0: the clock, honest failures and health checks

- Approved by Rishi on 2026-12-24 ("Approve, start phase 0"). Design: the "Agent-run academy" document in the project.
- Status: built in the pull request that adds this page. **Nothing new runs until section 4 is done**; until then the
  GitHub schedules keep working as before, except that a job with missing settings now fails instead of passing.
- No agent gains autonomy here. Help replies, posts and everything else outward still wait for the superadmin.

## 1. Why

Measured on 2026-12-24: GitHub started the "every 15 minutes" agent job about every 5 hours (12 runs in 54 hours) and
the "every 10 minutes" email job about as rarely. Every scheduled backup run was green, and none had saved a backup.

## 2. How it works

```
Cloudflare Worker "ai-academy-clock", every 2 minutes          deploy/clock-worker/
  -> POST /api/ops/run {tick}       signed; the database says what is due and what is unhealthy (ops.clock_tick)
  -> POST /api/ops/run {work}       only when a learner waits and the private model route is healthy
                                    tutor questions, then Dispatcher -> Help desk -> Quality gate, in one call
  -> POST /api/ops/run {probe}      one tiny model call every 6 hours; every hour while the route fails
  -> GitHub workflow_dispatch       emails, news, posts, videos, drafts, digest, backup, when due
  (inside the tick)                 the Auditor, once a day at 09:00 IST: SQL only, so it needs no GitHub token
  (inside the tick)                 the Orchestrator's day (agents-24x7.md): night top-up 03:30 IST, day plan and
                                    morning report 06:00 IST, each once a day; SQL only
  (in the tick)                     help replies: covered or not, and what is due (help-autonomy.md)
  (after the tick)                  the approval desk: Telegram messages, if a phone is connected (approval-desk.md)
  (after the tick)                  skill checks finished 12 months ago are deleted (../career-skills.md)
  -> ntfy                           a check failed for 5 minutes, or recovered; or the website itself is down
```

| Decision | Why |
|---|---|
| The clock is a Cloudflare Worker | It must notice when the website, the database or GitHub is down, so it can't live in any of them. Free plan: 720 runs a day of 100,000 |
| Due jobs are claimed in Postgres (`ops.clock_jobs`), not remembered by the Worker | Two overlapping ticks can't start a job twice. A missed daily job runs once when the clock is back. A start GitHub refuses is given back and tried again after 10 minutes |
| Text agents run in the website, not on GitHub | Minutes instead of hours, no runner to start. It is the same code as the worker (`services/content/src/learner-work.ts`) |
| Work stops while the private route fails | A task has 3 attempts. An outage now costs one attempt per hourly test, not all three in six minutes |
| The Auditor runs inside the tick | Its checks are SQL. Before 2026-12-25 it waited for a GitHub start, and the clock had no GitHub token, so it never ran. It is still recorded as the Auditor's run and skipped while the Auditor is off |
| The Orchestrator's day runs inside the tick (`ops.day_runs_if_due`, migration 20261226700000) | SQL only, like the Auditor. **03:30 IST** night top-up: whatever the learning share has left goes to backlog tasks, and the news job is brought forward when marketing has calls left and stories wait; it runs only between 03:30 and 05:15 IST (before the hub's day ends at 05:30), so a missed one waits for the next night. **06:00 IST** day plan (one course review from the rota, exam question batches) and the **morning report** on the approval desk; a missed one runs on the first tick after 06:00 the same IST day. Each is recorded as an Orchestrator run and once a day in `ops.day_runs`; skipped while the Orchestrator is off or stopped. The plan and the top-up are also skipped while the stop switch is on; the report still comes and says so |
| GitHub's own schedules stay | A slow fallback if the clock stops. Every job is safe to run twice |

## 3. Health checks

`ops.health_eval()` computes them live; Admin > Agent team lists them and Admin > Inbox gets one line while any fails.
Something never proven counts as failing.

| Check | Fails when |
|---|---|
| Clock | no tick for 15 minutes. `/api/health/clock` answers 503 then, for an outside uptime monitor |
| Clock can start GitHub jobs | GitHub refused the last start |
| Private model route | the last call failed, or no good test for 7 hours |
| Help requests, tutor questions | one waits more than an hour |
| Emails | one is 30 minutes late, or gave up in the last 7 days |
| AI news | nothing new for 8 hours while the Scout is on |
| Agents | one stopped, or failed twice in a row |
| Daily agents | an enabled daily agent has no run for 30 hours, so a GitHub job that starts and then dies is noticed the same day. Agents waiting for a key don't count |
| Backup | none in 26 hours, or under half the size of the last good one |
| Restore | the nightly copy did not restore into an empty database, or none did for 35 days |

## 4. Switching it on (Rishi, in this order)

Values go straight into each service, never into a chat or this repo.

1. **Apply the migration** `20261224500000_ops_clock_health.sql` on `ai-academy-prod` (workflow `db-migrate-prod`).
   Do this before merging, or right after: until then the new card is hidden and the route answers with an error.
2. **Vercel** → `ai-academy-prod` → Environment Variables: `OPS_CLOCK_SECRET`, a new random value of 32+ characters.
   Redeploy.
3. **GitHub token**: Settings → Developer settings → Fine-grained tokens. Only this repository, only **Actions: Read and
   write**, and an expiry you will remember.
4. **Cloudflare Worker**: in `deploy/clock-worker/`, `npx wrangler deploy`, then `npx wrangler secret put` for
   `OPS_CLOCK_SECRET` (the same value), `GITHUB_TOKEN`, and optionally `NTFY_TOPIC_URL`. The first tick comes within
   2 minutes; Admin > Agent team shows it.
5. **Uptime monitor** (Better Stack or UptimeRobot, free): `https://ai-academy-prod.vercel.app/api/health/clock`.
6. **Backups**: `BACKUP_DATABASE_URL` and `BACKUP_PASSPHRASE` ([../hosting-and-reliability.md](../hosting-and-reliability.md)
   section 6), then run `db-backup` once.

To stop it: disable the Worker's cron trigger, or remove `OPS_CLOCK_SECRET` from Vercel. To stop one job:
`update ops.clock_jobs set enabled = false where key = '<job>'`.

Phase 0 is done when a test ticket and a tutor question are answered end to end and 7 days pass with no missed result.

## 5. Security

- `/api/ops/run` takes only requests signed with HMAC-SHA256 over time, method, path and body
  (`packages/shared/src/service-auth.ts`), at most 5 minutes old, and Zod-checks the command. A replay finds nothing
  left to claim. Without the secret the route answers 404.
- The website's server reaches the queue through `public.ops_svc_*` (service role only), which refuse every agent
  except the four that run there. No new table can be read by anyone signed in.
- The Worker holds the clock secret and a token that can only start this repository's workflows, and starts only those
  on its own list. It never sees what learners wrote.
- Alerts and logs carry labels, counts and status codes only.

## 6. Files

| Piece | Path |
|---|---|
| Tables, claims, checks, service functions, inbox line | `supabase/migrations/20261224500000_ops_clock_health.sql` |
| Clock Worker and its tests | `deploy/clock-worker/` |
| Route, commands, database access | `apps/web/src/app/api/ops/run/`, `apps/web/src/lib/ops/` |
| Backup, restore test, recording results | `.github/workflows/db-backup.yml`, `supabase/scripts/restore-drill.sh`, `record-beat.sh` |
| Tests | `supabase/tests/92_clock_health_test.sql`, `apps/web/tests/ops-clock.test.ts` |

Phase 1 builds on this: [approval-desk.md](approval-desk.md).

If another migration later replaces `ops.inbox_items()`, it must keep the `health` line.
