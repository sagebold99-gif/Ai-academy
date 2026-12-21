# AI Academy status

_Last updated 2026-12-21, 9:15 AM IST. Snapshot image: [status/2026-12-19.png](status/2026-12-19.png)._

Keep this page current: each build or docs thread updates it when a PR is opened, merged or blocked.

![Status snapshot](status/2026-12-19.png)

## Summary

_Production on Vercel, 2026-12-21, 10:50 PM IST: Google Cloud billing failed, so Rishi chose Vercel's free plan.
Vercel project `ai-academy-prod` (https://ai-academy-prod.vercel.app) is live since 10:49 PM IST on the `ai-academy-prod` database
(Rishi: "Deploy now"); each later `main` build waits to be promoted. Sign-in emails need the Auth URL step in
`ai-academy-prod` first.
At 11:05 PM IST production became the only live app: all three courses published there, test site paused.
What is on and off: [deploy-vercel-prod.md](deploy-vercel-prod.md#one-live-app-2026-12-21-1105-pm-ist). Cloud Run is parked._

_Blockers check, 2026-12-21, 9:50 PM IST: nothing is deployed to production; the Cloud Run deploy skips on every push
because `GCP_PROJECT_ID` is not set. The test DB `ai-academy-dev` now has all 19 migrations (applied by Claude at 10:20 PM IST,
matching prod); `DEV_DATABASE_URL` is still unset, so set it to keep later migrations automatic. Advisors on dev:
no errors; leaked-password protection is off in Auth settings. PR #19 was merged at 9:53 PM IST and Dependabot is on. The old repo `rushipanchal2/Ai-academy-` is still getting work (its own LLM hub on Render, PR #30); the test
site builds only from this repo. Rishi decided at 9:49 PM IST that this repo (`sagebold99-gif/Ai-academy`) is the only
AI Academy repo; the old repo's hub is not used. Account moves to sagebold99: [accounts.md](accounts.md)._

_Next deployment (planned 2026-12-20): D0 refreshes the test site, D1 puts `main` on Cloud Run for a few invited
people with free courses only. Steps, owners and what stays off: [RELEASE-PLAN.md](RELEASE-PLAN.md), section 2.
On 2026-12-20 the test DB had 5 of 17 migrations and the prod DB none._

_Checked 2026-12-19, 11:35 PM IST (main at `961450b`)._

- Phases 1 to 6 and the free Phase 7 groundwork are merged to `main` (#5, #8 to #13, #15, #18). The
  social autopilot plan and video cost report (#21) were merged at 10:55 PM IST and are docs only.
- Test site: https://ai-academy-sepia.vercel.app (Vercel Hobby, sagebold99) builds from `main`. The latest
  `main` build is live and its health check answers ok. Vercel labels this deploy "Production", but it is the
  test site.
- Dev database `ai-academy-dev` has only 4 of 10 migrations (000100 to 000400). 000500 to 001000 are missing,
  so exams, scoring and certificates, referrals, payments, leaderboards and the Phase 7 grants fail on the
  test site. The `db-migrate-dev` workflow ran on the merge but skipped because the secret `DEV_DATABASE_URL`
  is not set. It runs again only when a migration file changes, so after adding the secret run it by hand:
  Actions > db-migrate-dev > Run workflow.
- Production database `ai-academy-prod` exists and is empty (no migrations).
- Courses (Dec 21 IST, Rishi's ask, PR open): *Shipping RAG to Production* expanded from 2 to 6 modules (20 lessons):
  choosing embedding, reranker and generator models, advanced retrieval, evals and observability, cost and a capstone.
  New course *Agentic System Design* at ₹1,50,000 + GST, seeded as a draft (not visible to learners, not in a path).
  Content is in `supabase/seed.sql`; no database has it until the seed is applied there. See `docs/courses.md`.
- Course price (Dec 20, 12:41 PM IST, Rishi's ask): *Shipping RAG to Production* is now ₹1,50,000 + 18% GST
  (₹1,77,000 total), was ₹4,999. Set on `ai-academy-dev` directly and in `supabase/seed.sql`. It is the only
  paid course. Checkout, GST and invoices read `courses.price_paise`, so nothing else holds a price.
- Test site database (Dec 20, 12:46 PM IST, Rishi's choice): Vercel's two Supabase settings point at
  `ai-academy-dev` again (they had been switched to another project) and `main` was redeployed. The new
  price shows on /courses.
- The server deploy (`Deploy` workflow, `test` and `production` jobs) fails on every `main` push: the web
  image build has no `NEXT_PUBLIC_*` settings for that environment. PR #25 makes it run only by hand, since
  production now goes to Cloud Run.
- Production hosting chosen (Dec 20 IST): Google Cloud Run in Mumbai (`docs/hosting-and-reliability.md`, PR #22
  merged). Google Cloud project created by Rishi: "AI ACEDEMY", id `ai-acedemy`, number `395335161231`.
  The deploy workflow and one-time setup script are in PR #25 (`docs/cloud-run.md`).
- There is no production site yet. It goes live once PR #25 is merged and the one-time Cloud Run setup is
  done; real payments also wait on a domain and live Razorpay keys.

## Phases

| Phase | Scope | Status |
|---|---|---|
| 1 | Sign-in, roles, profiles, admin area | On `main`, works on the test site |
| 2 | Course builder, live sessions, assignments, progress | On `main`, works on the test site |
| 4 | Timed exams | On `main`; needs dev migration 000500 |
| 5 | Scoring, certificates, opt-in leaderboards | On `main`; needs 000600 and 000900 |
| 6 | Referrals, commissions, payouts | On `main`; needs 000700 |
| 3 | Payments framework and Razorpay test mode | On `main`; needs 000800, Razorpay test keys off |
| 7 | Free groundwork (rate limits, headers, grants, refund webhook, auto-migrations) | On `main`; needs 001000 |
| 7 | Production hosting, domain, monitoring, backups, load test | Cloud Run chosen; project `ai-acedemy` created; deploy in PR #25; nightly backups on `main`, off until their secrets are set; domain and monitoring not started |

## Other work (open PRs)

| Item | PR | Status |
|---|---|---|
| Free test deploy guide and roadmap | #1 | In review |
| Architecture views and gaps | #2 | Draft |
| News videos and Instagram Reels (track C, stage C2) | #27 | Merged 2026-12-20; off until owner setup in `docs/content-engine/c2-video.md` |
| YouTube Shorts (track C, stage C3) | #27 (with #29) | Merged 2026-12-20; off until owner setup in `docs/content-engine/c3-youtube.md` |
| Video insights and the AI news page (track C, stage C4) | #33 | Merged 2026-12-20; off until owner setup in `docs/content-engine/c4-insights.md` |
| sagebold99 as account of record | #14 | In review; account steps are Rishi's |
| GitHub secrets and Vercel variables list | #17 | In review |
| Old repo's Dec 19 changes | #19 | One check waits on Dependency graph being turned on |
| Cloud Run deploy, keyless GitHub sign-in, private email service | #25 | Merged 2026-12-20 |
| Sign in with GitHub and LinkedIn | #32 | Merged 2026-12-20; buttons stay hidden until the owner switches each provider on (`docs/social-sign-in.md`) |

## Rishi's to-do, in order

1. Add the repo secret `DEV_DATABASE_URL` (Supabase > Connect > Session pooler string for `ai-academy-dev`),
   then run Actions > db-migrate-dev > Run workflow.
2. Test the whole flow on the test site (sign-up, course, exam, certificate, referral, manual UPI order).
3. Cloud Run: link billing and set budget alerts on `ai-acedemy`, merge PR #25, run
   `scripts/gcp/setup-cloud-run.sh ai-acedemy` in Cloud Shell, add the GitHub variables it prints and the
   secrets (`docs/cloud-run.md`). Then choose a domain. Add `BACKUP_DATABASE_URL` and `BACKUP_PASSPHRASE`
   to turn on nightly backups.
4. Review the open PRs above. Add Razorpay test keys in Vercel when test payments are wanted.
   For GitHub and LinkedIn sign-in: create the two OAuth apps and switch both on in Supabase
   (`docs/social-sign-in.md`, steps 1 to 3).
5. Answer open questions: LinkedIn personal profile or academy page; business name, GST registration,
   GSTIN and state for invoices.

## Next

- After the dev migrations: check the dev database and every phase on the test site, and fix what breaks.
- After the Cloud Run setup: first deploy, Sentry and uptime checks, migrations on `ai-academy-prod`, then a
  load test and the domain switch (Phase 7).
