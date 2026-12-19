# AI Academy status

_Last updated 2026-12-19, 4:35 PM IST. Snapshot image: [status/2026-12-19.png](status/2026-12-19.png)._

Keep this page current: each build or docs thread updates it when a PR is opened, merged or blocked.

![Status snapshot](status/2026-12-19.png)

## Summary

- Phases 1 to 6 and the free part of Phase 7 are built. Only Phase 1 is on `main`; everything else waits in open PRs.
- 17 PRs are open. Every check (database tests, workspaces, Docker images, Vercel preview) passes and none conflict.
- Test site: https://ai-academy-sepia.vercel.app (Vercel Hobby, sagebold99). Email sign-up and sign-in work since PR #3.
- Dev database `ai-academy-dev` has 4 of 10 build migrations (000100 to 000400). 000500 to 001000 wait for
  the `DEV_DATABASE_URL` repo secret and the merge of PR #13, which adds the automatic migration workflow.
  The content migrations in #6 and #16 come after that.
- Production database `ai-academy-prod` exists and is empty. Production hosting, domain, monitoring, backups and
  load testing (Phase 7) wait on a hosting and domain choice.

## Phases

| Phase | Scope | Status | PR |
|---|---|---|---|
| 1 | Sign-in, roles, profiles, admin area | Done, on `main` and the test site | merged |
| 2 | Course builder, live sessions, assignments, progress | Built, in review | #5 |
| 4 | Timed exams | Built, in review | #7 (base #5) |
| 5 | Scoring and certificates; opt-in leaderboards | Built, in review | #8 (base #7), #12 (base #11) |
| 6 | Referrals, commissions, payouts | Built, in review | #9 (base #8) |
| 3 | Payments framework: orders, coupons, GST invoices, manual UPI, refunds | Built, in review | #10 (base #9) |
| 3 | Razorpay test mode (off until test keys are set) | Built, in review | #11 (base #10) |
| 7 | Free groundwork: rate limits, security headers, grants, refund webhook, auto-migrations | Built, in review | #13 (base #12) |
| 7 | Production hosting, domain, monitoring, backups, load test | Not started | — |

## Other work

| Item | Status | PR |
|---|---|---|
| Free test deploy guide and roadmap | In review | #1 |
| Architecture views and gaps | Draft, in review | #2 |
| Reels and Shorts content plan | In review | #4 (base #1) |
| AI news collector (content C1) | In review | #6 |
| LinkedIn and Instagram branding agents | In review | #16 (base #6) |
| sagebold99 as account of record | In review; account steps are Rishi's | #14 |
| Launch costs and storage | In review | #15 |
| GitHub secrets and Vercel variables list | In review | #17 |
| This status page | In review | #18 |
| Dec 19 changes from the old repo (phone alerts, GitHub baseline, login fix, deploy) | In review; test database switch left for Rishi | #19 |

## Rishi's to-do, in order

1. Add the repo secret `DEV_DATABASE_URL` (Session pooler string for `ai-academy-dev`).
2. Merge the build stack in order: #5, #7, #8, #9, #10, #11, #12, #13. Merging #13 applies 000500 to 001000 to dev.
3. Merge docs: #1 then #4; #2 (mark ready first), #14, #15, #17, #18.
4. Merge content: #6, then #16.
5. Answer open questions: LinkedIn posts from the personal profile or the academy page; business name,
   GST registration, GSTIN and state for invoices (see `docs/phase-3.md`).
6. Take the sagebold99 account steps in `docs/accounts.md` (#14). Add Razorpay test keys in Vercel when test
   payments are wanted (`docs/razorpay-test-mode.md`).
7. Choose production hosting and a domain so Phase 7 can start (`docs/launch-costs-and-storage.md`, #15).
   Move off Vercel Hobby before real payments, since Hobby is non-commercial.

## Next

- After the merges: check the dev database migrations and the test site, and fix anything that breaks.
- After the hosting and domain choice: production setup, monitoring and backups (Phase 7).
