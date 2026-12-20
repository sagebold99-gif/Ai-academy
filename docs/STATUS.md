# AI Academy status

_Last updated 2026-12-19, 11:35 PM IST. Snapshot image: [status/2026-12-19.png](status/2026-12-19.png)._

Keep this page current: each build or docs thread updates it when a PR is opened, merged or blocked.

![Status snapshot](status/2026-12-19.png)

## Summary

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
- The server deploy (`Deploy` workflow, `test` and `production` jobs) fails on every `main` push: the web
  image build has no `NEXT_PUBLIC_*` settings for that environment. It targets the Phase 7 server, which
  does not exist yet, so this failure does not affect the Vercel test site.
- There is no production site yet. Real users and real payments wait on Phase 7 hosting and a domain, and
  Vercel Hobby is non-commercial.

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
| 7 | Production hosting, domain, monitoring, backups, load test | Not started; waits on hosting and domain choice |

## Other work (open PRs)

| Item | PR | Status |
|---|---|---|
| Free test deploy guide and roadmap | #1 | In review |
| Architecture views and gaps | #2 | Draft |
| News videos and Instagram Reels (track C, stage C2) | #27 | Merged 2026-12-20; off until owner setup in `docs/content-engine/c2-video.md` |
| YouTube Shorts (track C, stage C3) | #27 (with #29) | Merged 2026-12-20; off until owner setup in `docs/content-engine/c3-youtube.md` |
| sagebold99 as account of record | #14 | In review; account steps are Rishi's |
| GitHub secrets and Vercel variables list | #17 | In review |
| Old repo's Dec 19 changes | #19 | One check waits on Dependency graph being turned on |

## Rishi's to-do, in order

1. Add the repo secret `DEV_DATABASE_URL` (Supabase > Connect > Session pooler string for `ai-academy-dev`),
   then run Actions > db-migrate-dev > Run workflow.
2. Test the whole flow on the test site (sign-up, course, exam, certificate, referral, manual UPI order).
3. Choose production hosting and a domain (`docs/launch-costs-and-storage.md`), so Phase 7 can set up the
   production site, apply migrations to `ai-academy-prod`, and fill the `Deploy` workflow settings.
4. Review the open PRs above. Add Razorpay test keys in Vercel when test payments are wanted.
5. Answer open questions: LinkedIn personal profile or academy page; business name, GST registration,
   GSTIN and state for invoices.

## Next

- After the dev migrations: check the dev database and every phase on the test site, and fix what breaks.
- After the hosting and domain choice: production setup, monitoring and backups (Phase 7).
