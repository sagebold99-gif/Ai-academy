# Phase 7: hardening (free groundwork)

_Status: groundwork built, in review. Last updated 2026-12-19. The rest of Phase 7 needs a server, a domain and
a monitoring account, which are Rishi's to choose._

## What this PR adds

| Area | What it does |
|---|---|
| Rate limits | `check_rate_limit` counts calls per signed-in user in fixed windows. Server actions opt in with `rateLimit` in `lib/action.ts`. Money steps (place order, start or confirm payment, ask for a payout): 20 per 10 minutes. Submissions (quiz, assignment, exam start, certificate): 30 per 10 minutes. Settings (profile, leaderboard switch): 30 per 10 minutes. Over the limit the learner sees "Too many tries in a short time". If the counter can't be reached the action still runs, so a database hiccup never locks people out. |
| Security headers | Every page: `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `nosniff`, strict referrer policy, no camera, microphone or location, HSTS, and no `X-Powered-By`. A full script CSP needs nonces for Razorpay and YouTube and is left for later. |
| Database grants | `recompute_course_completion` was still callable by signed-in users through Supabase's default grants; now internal. The test stub now copies Supabase's default grants, and a new test fails if any internal function becomes callable, if anonymous visitors can run anything but `is_staff` and `verify_certificate`, if any public table lacks row level security, or if anonymous visitors can write any table. |
| Razorpay refunds | `refund.processed` webhooks are checked with the Razorpay API. A **full** refund of the payment that paid an order marks it refunded (credit note, access removed, referral commission reversed) through `mark_order_refunded_by_payment`, matched on the payment id, so a refund of a refused second payment never touches the order. Partial refunds are left to an admin. |
| Migrations | `.github/workflows/db-migrate-dev.yml` applies new migration files to the dev database after they land on `main`, using `supabase/scripts/apply-migrations.sh`. It records each one in `supabase_migrations.schema_migrations`, like the Supabase CLI, and skips what's already there. **Off until the repository secret `DEV_DATABASE_URL` is set.** |

## Turning on automatic migrations (Rishi)

1. Supabase → ai-academy-dev → **Connect** → copy the **Session pooler** connection string, with the database password in it.
2. GitHub → sagebold99-gif/Ai-academy → Settings → Secrets and variables → Actions → **New repository secret**,
   name `DEV_DATABASE_URL`, paste the string. Never paste it in a chat or a file.
3. Optional: Settings → Environments → `dev-database` → require a reviewer, so every run waits for your click.
4. Actions → **db-migrate-dev** → Run workflow, or merge a PR that changes `supabase/migrations`.

The dev database already has 000100 to 000400 recorded, so the first run applies 000500 onwards in order.

## Tools used

- Postgres functions and tests: `supabase/migrations/20261219001000_phase7_hardening.sql`,
  `supabase/tests/90_hardening_test.sql`.
- Next.js `headers()` in `apps/web/next.config.ts`; unit tests in `apps/web/tests/hardening.test.ts` and
  `apps/web/tests/razorpay.test.ts`.
- GitHub Actions with the `psql` already on the runner. No new packages, no paid services.

## Hosting plan

The production hosting and reliability plan (Cloud Run in Mumbai, backups, monitoring, restore) is in
[hosting-and-reliability.md](hosting-and-reliability.md). The Cloud Run deploy and its setup are in
[cloud-run.md](cloud-run.md). Google Cloud project: "AI ACEDEMY", id `ai-acedemy`, number `395335161231`
(created 2026-12-19).

## Still to do in Phase 7 (needs a decision or an account)

- Production hosting: Cloud Run chosen; project `ai-acedemy` exists, deploy workflow built (PR #25). Left: the one-time setup in cloud-run.md, a domain, and `ai-academy-prod`.
- Error monitoring and uptime checks (Sentry Developer, Better Stack Free) and log retention.
- Backups: nightly encrypted workflow is on `main` (PR #22); it starts once `BACKUP_DATABASE_URL` and `BACKUP_PASSPHRASE` are set. Monthly restore drill.
- A load test against the production setup.
- Turning on Supabase's leaked-password check (Auth settings), flagged by Supabase's security advisor.

## Verification checklist

- [ ] Placing more than 20 orders or payment starts in 10 minutes shows "Too many tries".
- [ ] Response headers on any page include `X-Frame-Options: DENY` and the CSP line.
- [ ] With Razorpay test mode on, a full refund in the Razorpay dashboard turns the order to Refunded with a credit note.
- [ ] With `DEV_DATABASE_URL` set, a manual run of db-migrate-dev lists `skip` for applied files and `apply` for new ones.
