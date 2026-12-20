# Release plan: v1.0, the first production launch

_Last updated 2026-12-20, 12:30 PM IST. Every "now" fact below was checked at its source on that date: open pull
requests and their checks on GitHub, the `main` workflow runs, and the migration lists of both Supabase projects._

Keep this page current: each build or docs thread ticks its items here when a PR is opened, merged or blocked, the
same way it updates [STATUS.md](STATUS.md) and [ROADMAP.md](ROADMAP.md).

**v1.0** means real learners on the academy's own domain, served from Cloud Run in Mumbai (`asia-south1`) with the
`ai-academy-prod` database, sign-in emails sent from the academy's own domain, and courses that can be sold. Everything
in milestones M0 to M3 is needed for that. M4 (online card and UPI payments through Razorpay live) can follow a few
days later, because the app already sells by manual UPI with GST invoices. M5 and M6 are not needed for the launch.

Owner column: **R** = Rishi (accounts, cards, settings, merges, decisions, content), **C** = Claude (code, docs,
checks). Nothing in this plan spends money or signs up for anything by itself.

## 1. Where things stand

| Area | State on 2026-12-20 |
|---|---|
| `main` | `18d6d6c`. Phases 1 to 6, Phase 7 groundwork (rate limits, headers, grants, refund webhook, `db-migrate-dev`), content engine C1 and the branding agents, the hosting plan and the nightly backup workflow are all merged. |
| Open PRs | #24 docs (C1 merged), #27 content C2 video and Reels, #25 Cloud Run deploy: all checks green and mergeable. #19 (old repo's Dec 19 work): conflicts with `main` and its `dependency-review` check fails until Dependency graph is turned on. |
| In progress | Content C3 (YouTube Shorts uploader) is being built in its own thread, stacked on #27. |
| Merges into `main` | GitHub shows every PR as "blocked": the `protect-main` ruleset restricts updates to all branches. The owner can bypass it, so merging works from the PR page. |
| `ai-academy-dev` (test DB) | 5 of 12 migrations applied (000100 to 000500). Missing: 000600, 000700, 000800, 20261218090000, 20261219000900, 20261219001000, 20261219100000, plus 20261220100000 once #27 merges. The `db-migrate-dev` workflow applies them all once the `DEV_DATABASE_URL` secret is set; until then it skips. |
| `ai-academy-prod` | Exists, no migrations. |
| Test site | Vercel Hobby, built from `main`. On Dec 20 Rishi chose to point it back at `ai-academy-dev`; that is a Vercel variable change plus a redeploy (steps in [test-site.md](test-site.md)), not yet confirmed done. Google sign-in is off; email link sign-in works. |
| `Deploy` workflow | Fails on every push to `main` because the old VPS path has no server settings. #25 makes it manual only. |
| Supabase security advisor (dev) | Leaked-password check is off (Auth setting). `recompute_course_completion` is still callable by signed-in users until 001000 is applied. The other warnings are the intended `SECURITY DEFINER` functions; `exam_attempts` has no policies on purpose (functions only). |
| Razorpay | Test-mode adapter is merged but off (no test keys). The code refuses any key that doesn't start with `rzp_test_`, so live mode needs a small code change (M4). |
| Production | Nothing deployed. Google Cloud project `ai-acedemy` exists; billing, setup script, variables and secrets are still to do. |

## 2. Milestones

### M0. Merge what's open (this week)

| # | Item | Owner | Depends on | Notes |
|---|---|---|---|---|
| 0.1 | Merge #24 (docs only) | R | none | **Done 2026-12-20.** #27 and #19 conflicted after it; main was merged into both branches the same morning and their conflicts fixed. |
| 0.2 | Merge #27 (C2 video and Reels, now also C3 YouTube Shorts from #29) | R | 0.1 | Up to date with main and all checks green at `844b1c7`. Everything in it stays off until its setup. |
| 0.3 | Merge #25 (Cloud Run deploy) | R | 0.2 | Merges cleanly after #27 (trial merge 2026-12-20). Stops the red `Deploy` run on every push. Deploys nothing until `GCP_PROJECT_ID` is set. |
| 0.4 | Turn on Dependency graph (Settings > Code security) | R | none | Needed before #19's `dependency-review` check can pass. |
| 0.5 | Update #19 again after #25: resolve `.gitignore` (README already done 2026-12-20), re-check its `deploy.yml` / `_deploy.yml` changes against #25's manual-only deploy | C | 0.3, 0.4 | After that, Rishi merges #19. It adds `ci-ok` as the single required check; set that in the ruleset only after it's green. |
| 0.6 | C3 YouTube Shorts | done | none | **Done 2026-12-20:** #29 was merged into #27's branch, so it reaches main with #27. |
| 0.7 | Merge this plan's PR | R | none | Docs only; touches one line of ROADMAP. |

Merge order: **#24 (done), #27, #25, then #19.**

### M1. Test site fully working on `ai-academy-dev`

| # | Item | Owner | Depends on | Notes |
|---|---|---|---|---|
| 1.1 | Point Vercel's two Supabase variables back at `ai-academy-dev` and redeploy | R | none | Or reconnect Claude's Vercel link as sagebold99 and Claude does it. |
| 1.2 | Add repo secret `DEV_DATABASE_URL` (Session pooler string), then Actions > db-migrate-dev > Run workflow | R | none | Applies the 7 missing migrations (8 after #27). Steps in [phase-7.md](phase-7.md). |
| 1.3 | Check the dev DB after the run: migration list, security and performance advisors, regenerate types if they drift | C | 1.2 | |
| 1.4 | Fix whatever 1.3 or 1.5 finds, one PR per fix | C | 1.3 | |
| 1.5 | Click through every phase on the test site with the checklists in [phase-2.md](phase-2.md) to [phase-6.md](phase-6.md): sign-up, build a course, enrol, quiz, exam, certificate, referral, manual UPI order, refund | R and C | 1.1, 1.2 | Claude's tools couldn't open the test site from their network on Dec 19, so Rishi's own click-through is the reliable one. |
| 1.6 | Razorpay **test** keys in Vercel and a test webhook with `payment.captured`, `order.paid` and `refund.processed` | R | 1.2 | Optional for M1, needed for M4. The webhook doc lists only the first two events; add `refund.processed` too. |
| 1.7 | Turn on the leaked-password check in Supabase Auth settings (dev and prod) | R | none | Flagged by the advisor. |

### M2. Production foundation

| # | Item | Owner | Depends on | Notes |
|---|---|---|---|---|
| 2.1 | Check the name, buy the domain (`.in` and `.com`), move DNS to Cloudflare | R | none | [launch-costs-and-storage.md](launch-costs-and-storage.md) section 5. |
| 2.2 | Google Cloud: link billing, create the budget alerts, run `scripts/gcp/setup-cloud-run.sh ai-acedemy` in Cloud Shell, add the GitHub variables it prints, add runtime secrets with `set-secret.sh` | R | 0.3 | Steps in `docs/cloud-run.md` (lands with #25). |
| 2.3 | Workflow `db-migrate-prod`: manual run only, behind a GitHub environment that needs Rishi's approval, same script as dev | C | none | Not built yet. Needs a `PROD_DATABASE_URL` secret in that environment (R). |
| 2.4 | Apply all migrations to `ai-academy-prod` with 2.3 | R approves, C runs | 2.3, M1 green | Only after the same set has passed on dev. |
| 2.5 | `ai-academy-prod` Auth settings: Site URL and redirect URLs for the domain and the Cloud Run address, leaked-password check on | R | 2.1, 2.2 | Claude can list the exact values. |
| 2.6 | Resend account, verify the domain, set it as Supabase Auth custom SMTP for prod; `RESEND_API_KEY` for the email service | R | 2.1 | Unlocks sign-in emails from the academy's domain and the code-style email template. |
| 2.7 | Support mailbox on the domain (for example Zoho Mail Free) | R | 2.1 | Needed for the contact page and Razorpay. |
| 2.8 | First Cloud Run deploy from `main`, health check, then map the domain through Cloudflare | C, DNS records by R | 2.2, 2.4 | |
| 2.9 | Admin account on prod (`supabase/bootstrap_admin.sql`) | C on R's yes | 2.4, Rishi's sign-up on prod | |
| 2.10 | Backups: secrets `BACKUP_DATABASE_URL` (prod) and `BACKUP_PASSPHRASE`; Claude runs the first restore drill with `restore-backup.sh` | R, then C | 2.4 | |
| 2.11 | Invite sagebold99 to the Supabase org as Owner; turn on two-step sign-in on GitHub, Supabase, Google Cloud, registrar, Cloudflare, Resend, Razorpay | R | none | [accounts.md](accounts.md). |

### M3. Launch readiness

| # | Item | Owner | Depends on | Notes |
|---|---|---|---|---|
| 3.1 | Business details: seller name, GST registered or not, GSTIN, state, support address and phone | R | none | Still open since Dec 18. Feeds invoices (3.2) and the policy pages (3.3). |
| 3.2 | Fill seller details in Admin > Billing on prod | R or C on R's word | 2.4, 3.1 | Invoices show "AI Academy" with no GSTIN until then. |
| 3.3 | Pages: terms of use, privacy policy, refund and cancellation policy, contact page with a grievance officer; links in the footer and at checkout | C drafts, R and a CA or lawyer review | 3.1 | Not built. |
| 3.4 | Consent line at sign-up and an "ask to delete my account" path for admins to act on | C | none | India's DPDP rules apply from May 2027; cheap to add now. Decide whether learners under 18 may enrol (R). |
| 3.5 | Error monitoring (Sentry) in the web app and the email service | C | Sentry account and DSN (R) | |
| 3.6 | Uptime monitors on `/`, `/api/health` and one course page | R creates the account, C lists the checks | 2.8 | Better Stack or UptimeRobot free. |
| 3.7 | Load test (k6, 50 to 100 simulated learners) against Cloud Run before the domain switch | C | 2.8 | Checks the 3-instance cap and cold starts. |
| 3.8 | Security pass on prod: advisors, grants test, headers, rate limits; a nonce-based script policy (CSP) can follow | C | 2.4 | |
| 3.9 | First real course: videos (YouTube unlisted), lessons, quiz, exam, price | R | 2.4 | The site launches with whatever courses exist. |
| 3.10 | Launch checklist and rollback steps (Cloud Run keeps every revision) in `docs/launch-checklist.md` | C | 2.8 | |

**Launch gate:** M1 click-through passed, prod migrated and backed up with one restore that worked, domain live on
Cloud Run with sign-in emails from the domain, policy pages up, monitoring alerting, load test passed, at least one
course published.

### M4. Online payments live (can follow the launch)

| # | Item | Owner | Depends on | Notes |
|---|---|---|---|---|
| 4.1 | Start Razorpay KYC now; it takes days | R | none | Runs in parallel with everything above. |
| 4.2 | Full test-mode run on the test site: pay, webhook, invoice, full refund, coupon | R and C | 1.6 | |
| 4.3 | Allow live keys in the adapter behind an explicit setting, with the webhook on the domain | C | 4.2 | Today the code accepts only `rzp_test_` keys. |
| 4.4 | Supabase Pro for the production org before real money (daily backups, never paused) | R | 2.4 | Keep `ai-academy-dev` in a separate free org so it isn't billed as a second project. |
| 4.5 | Live keys and webhook secret into Secret Manager; live webhook with the three events | R | 4.1, 4.3 | |
| 4.6 | Ask a CA about tax deducted at source on affiliate payouts before approving the first payout | R | none | Referrals work; only payouts wait. |

The test site on Vercel Hobby must never take real payments (Hobby is non-commercial).

### M5. Content engine (side track, not needed for the launch)

| # | Item | Owner | Depends on | Notes |
|---|---|---|---|---|
| 5.1 | C1 and branding agents setup: `content_app` database role, `CONTENT_DATABASE_URL`, LLM mode variables | R | 1.2 | Steps in `docs/content-engine/c1-news-in.md` and `branding-agents.md`. The scheduled runs skip until then. |
| 5.2 | C2 setup: `SUPABASE_SECRET_KEY` in the web app for video previews, then "Make video" and a render run | R | 0.2, 5.1 | `docs/content-engine/c2-video.md`. |
| 5.3 | Instagram: professional account, Meta app and long-lived token | R | 5.2 | Nothing posts without approval on the Videos page. |
| 5.4 | C3 YouTube Shorts: finish, review, merge; YouTube OAuth app set to production in Google Cloud | C, then R | 0.6 | |
| 5.5 | LinkedIn: personal profile or academy page | R decides | none | Open question. |
| 5.6 | C4 insights and an "AI news" page; C5 worker onto production hosting | C | M2 | |
<<<<<<< HEAD
| 5.7 | Agent team plan: orchestrator, one approval inbox, daily digest, then the other agents in stages S1 to S6 | C plans, R approves each stage | none | [automation/agent-team.md](automation/agent-team.md). S1 (inbox, team page, digest) merged 2026-12-20 (PR #36), [automation/s1-orchestrator.md](automation/s1-orchestrator.md); S2 onwards on Rishi's word. |
=======
| 5.7 | Agent team plan: orchestrator, one approval inbox, daily digest, then the other agents in stages S1 to S6 | C plans, R approves each stage | none | [automation/agent-team.md](automation/agent-team.md). S1 (inbox, team page, digest) merged 2026-12-20 (PR #36), S2 (weekly plan) merged 2026-12-20 (PR #40) ([automation/s2-planner.md](automation/s2-planner.md)), [automation/s1-orchestrator.md](automation/s1-orchestrator.md); S2 onwards on Rishi's word. |
>>>>>>> origin/main

### M6. After launch (v1.x backlog)

Google sign-in (Rishi's OAuth client, steps in [test-site.md](test-site.md)); GitHub and LinkedIn sign-in switched on
(code ready, owner's OAuth apps and Supabase steps in [social-sign-in.md](social-sign-in.md)); QR codes on certificates; coding and
AI-graded assessments; shared question banks and hand-graded essay questions; file uploads for assignments
(links today); drag and drop reordering; paid video hosting with signed links; WhatsApp reminders; profile photos;
a production copy of the content worker; Supabase compute and email plan upgrades as learners grow.

## 3. Rishi's steps, in order

1. Merge #24, #27 and #25, in that order.
2. Turn on Dependency graph (Settings > Code security), so #19 can be finished.
3. Point the test site's Vercel variables back at `ai-academy-dev` and redeploy.
4. Add `DEV_DATABASE_URL` and run db-migrate-dev, then click through the test site.
5. Send the business details: seller name, GST status, GSTIN, state, support contact.
6. Start Razorpay KYC, and add Razorpay test keys to Vercel when you want to try test payments.
7. Buy the domain and move DNS to Cloudflare.
8. Google Cloud billing and budget alerts, then the one setup script and the GitHub variables from `docs/cloud-run.md`.
9. Resend and a support mailbox on the domain; Sentry and an uptime account.
10. Approve the production migration run, then the backup secrets.
11. Two-step sign-in everywhere, and the Supabase org invite for sagebold99.
12. Publish the first real course.

## 4. Claude's next steps

1. Finish #19 once Dependency graph is on (0.5).
2. Build `db-migrate-prod` (2.3), the policy pages and consent line (3.3, 3.4) and Sentry wiring (3.5), each as its own PR.
3. After the dev migrations run: check the database and fix what the click-through finds (1.3, 1.4).
4. After the Google Cloud setup: first Cloud Run deploy, load test and launch checklist (2.8, 3.7, 3.10).
5. After KYC: live-mode switch for the Razorpay adapter (4.3).
