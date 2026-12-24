# Release plan: v1.0, the first production launch

_Last updated 2026-12-21, 10:50 PM IST (production moved to Vercel Hobby). Before that, 2026-12-20, 1:15 PM IST. Every "now" fact below was checked at its source on that date: open pull
requests and the `main` workflow runs on GitHub, and the migration lists of both Supabase projects._

Keep this page current: each build or docs thread ticks its items here when a PR is opened, merged or blocked, the
same way it updates [STATUS.md](STATUS.md) and [ROADMAP.md](ROADMAP.md).

> **2026-12-22, 1:45 PM IST: one setup checklist.** Every step still open, in order, with its state checked today:
> [SETUP-CHECKLIST.md](SETUP-CHECKLIST.md). Domain choice: [custom-domain.md](custom-domain.md).

> **2026-12-22, 1:00 AM IST: production tested.** Results, bugs fixed (PR #51), gaps and the order for everything
> still off (sign-in, backups, invoices, exams, content engine, AI Shorts, agents S3/S5/S6, payments):
> [NEXT-STEPS.md](NEXT-STEPS.md).

> **2026-12-21, 10:40 PM IST: production moves to Vercel's free plan.** Rishi: "Vercel's free plan is only choice for
> now", because Google Cloud billing could not be set up; everything is private and non-commercial. Production is the
> Vercel project `ai-academy-prod` (https://ai-academy-prod.vercel.app) on the Supabase project `ai-academy-prod`
> (Rishi, 10:43 PM IST: use the Supabase projects already connected; the test site stays on `ai-academy-dev`). Full setup, steps and limits: [deploy-vercel-prod.md](deploy-vercel-prod.md). The environments table,
> D1, later releases and rollback below are updated for this. Cloud Run (`deploy-cloudrun.yml`, `cloud-run.md`) is
> parked, and the Cloud Run rows further down are kept only for when a paid host is needed.

**v1.0** means real learners on the academy's own domain, served from Vercel (Mumbai functions, `bom1`) with the
production database, sign-in emails sent from the academy's own domain, and courses that can be sold. Everything
in milestones M0 to M3 is needed for that. M4 (online card and UPI payments through Razorpay live) can follow a few
days later, because the app already sells by manual UPI with GST invoices. M5 and M6 are not needed for the launch.

Owner column: **R** = Rishi (accounts, cards, settings, merges, decisions, content), **C** = Claude (code, docs,
checks). Nothing in this plan spends money or signs up for anything by itself.

## 1. Where things stand

| Area | State on 2026-12-20, 1:15 PM IST |
|---|---|
| `main` | `7e98f0a`. Phases 1 to 6, Phase 7 groundwork, content engine C1 to C4 (news, videos, Reels, YouTube Shorts, insights, `/news` page), GitHub and LinkedIn sign-in (#32, hidden until switched on), the Cloud Run deploy workflow (#25), agent team S1 (#36: Admin > Inbox, Agent team page, daily digest), nightly backups and this plan are all merged. 17 migration files. |
| Open PRs | #35 docs for C4. #19 old repo's Dec 19 work: its `dependency-review` check fails until Dependency graph is turned on. The deployment-plan PR that adds `db-migrate-prod` and `scripts/smoke-test.sh`. |
| Course price | ₹1,50,000 for the RAG course is set on branch `chore/rag-course-price-1-5-lakh`, in `supabase/seed.sql` only. The seed file never runs on the hosted databases, so on production the price is entered in the course builder when the course is created. |
| Merges into `main` | The `protect-main` ruleset shows every PR as "blocked"; the owner can bypass it from the PR page. |
| `ai-academy-dev` (test DB) | All 19 migrations applied 2026-12-21, 10:20 PM IST through the Supabase connection (Rishi: "continue and finish"), recorded in `supabase_migrations.schema_migrations`; tables, policies and functions match prod (function bodies differ only in comments). `DEV_DATABASE_URL` is still unset, so new migrations after this need it, or another connector run. |
| `ai-academy-prod` | Exists (Mumbai), no migrations. Same Supabase organization as `ai-academy-dev`. |
| Test site | Vercel Hobby, built from `main`. Being switched back to `ai-academy-dev` by another thread on Dec 20. Exams onward fail there until the 11 migrations are applied. |
| `Deploy to Cloud Run` | Merged. Runs on **every push to `main`** and by hand; skipped until the variable `GCP_PROJECT_ID` is set. Once set, each merge deploys straight to production unless the `cloud-run` environment has a required reviewer (see D1.4). |
| Old `Deploy` workflow | Manual only since #25; its last automatic run failed before #25 landed. |
| Razorpay | Test-mode adapter only; the code refuses any key not starting `rzp_test_`. |
| Production | **Live since 2026-12-21, 10:49 PM IST** at https://ai-academy-prod.vercel.app (Vercel project `ai-academy-prod`, database `ai-academy-prod`, `main` at `13cd352`). Later `main` builds wait to be promoted. Sign-in emails wait on the Auth URL step (D1.4). Google Cloud billing failed, so Cloud Run is parked. |

## 2. Next deployment: D0 test refresh, then D1 production soft launch

Two deployments, in this order. D1 puts everything ready on `main` onto production at the Cloud Run address, for
Rishi and a few invited people. It sells nothing and needs no domain. The paid public launch (v1.0) is D2: the launch
gate in M3 plus a domain.

### What is on in D1 and what stays off

| Feature | D1 production | Why |
|---|---|---|
| Email-link sign-in, roles, profiles, admin area | **On** | Needs prod Auth URL settings (D1.9). Until the domain and Resend exist, sign-in emails go through Supabase's built-in sender, which allows only a few emails an hour: fine for a handful of people, not for a public launch. |
| Google sign-in | Off | No OAuth client yet (M6). |
| GitHub and LinkedIn sign-in | Off (buttons hidden) | Code is merged; providers not switched on in Supabase (`docs/social-sign-in.md`). |
| Courses, lessons, live sessions, assignments, progress | **On** | |
| Timed exams, scoring, certificates, opt-in leaderboards | **On** | |
| Referrals | **On** for tracking | Approve no payout until the CA answers on tax deducted at source (4.6). |
| Checkout with manual UPI and GST invoices | **Off in practice** | There is no on/off switch: publish only free courses on prod until the business details (3.1) and policy pages (3.3) exist. Keep the ₹1,50,000 RAG course as a draft until then. |
| Razorpay | **Off** | Do not put Razorpay test keys in production's Secret Manager: test payments would unlock real course access. Live mode is M4. |
| Email sender service (`ai-academy-notify`) | On if its two secrets exist | Without `resend-api-key` it only logs emails; course emails start once Resend has the domain. |
| Content engine C1 to C4, Reels, YouTube Shorts | Off | Scheduled runs skip until their setup (M5). The public `/news` page shows "No news yet". |
| Agent team S1 (Admin > Inbox, Agent team page) | Pages **on**, daily digest off | Merged in #36. The digest stays off until turned on in Admin > Agent team, and its workflow points at the test database today. |
| Agent team v2 (departments, Approvals, Agent memory, Help page) | Pages on once its migration is applied; agents **paused** | Step R2 ([automation/v2-runtime.md](automation/v2-runtime.md)). Its migration on prod and the build promotion wait for Rishi's yes. Every help reply waits for the superadmin. |
| Nightly backups | **On (required)** | `BACKUP_DATABASE_URL` pointing at prod plus `BACKUP_PASSPHRASE`. Nobody is invited before one backup has run. |
| Error monitoring and uptime checks | Uptime on, Sentry later | Sentry wiring is 3.5; an uptime check on `/api/health` is free and quick. |

### Environments

| | Test | Production |
|---|---|---|
| Web app | Vercel project `ai-academy`, `https://ai-academy-sepia.vercel.app`, goes live on every push to `main` | Vercel project `ai-academy-prod`, `https://ai-academy-prod.vercel.app`; every push to `main` builds a staged deployment that goes live only when promoted |
| Database | `ai-academy-dev` (`dcqwtkahhvyiguhbsack`) | `ai-academy-prod` (`svspqgjnfktwywpcgcta`), all 19 migrations and the seed. Never `ai-academy-dev`. |
| Migrations | `db-migrate-dev`, automatic on merge once `DEV_DATABASE_URL` is set | `db-migrate-prod` by hand (dry run first), or Claude through the Supabase connector on Rishi's word |
| Deploy | Automatic | Staged; **Promote** in Vercel is the approval step |
| Payments | Razorpay **test** keys allowed (never real money: Hobby is non-commercial) | None |

Production's Vercel variables name the production database only: `NEXT_PUBLIC_SUPABASE_URL` is
`https://svspqgjnfktwywpcgcta.supabase.co` with that project's publishable key. No secret keys, no Razorpay keys.

### D0. Refresh the test deployment (now)

| # | Step | Owner | Notes |
|---|---|---|---|
| D0.1 | Finish pointing the test site at `ai-academy-dev` and redeploy | C (another thread, under way) | |
| D0.2 | Add repo secret `DEV_DATABASE_URL` (Supabase > Connect > Session pooler, `ai-academy-dev`) | R | The 14 missing migrations were applied by Claude on 2026-12-21; the secret keeps later ones automatic. |
| D0.3 | Check the dev DB: migration list shows 19, security and performance advisors, fix anything new | C | |
| D0.4 | Click through the test site with the checklists in `phase-2.md` to `phase-6.md` | R | Claude's network can't open the Vercel site, so this one is Rishi's. |
| D0.5 | Merge the deployment-plan PR (adds `db-migrate-prod` and `scripts/smoke-test.sh`) | R | Docs and new files only. |

### D1. Production soft launch on Vercel (after D0 passes)

Steps and owners are in [deploy-vercel-prod.md](deploy-vercel-prod.md#steps-to-the-first-production-deploy). In short:

| # | Step | Owner | Notes |
|---|---|---|---|
| D1.1 | Create Vercel project `ai-academy-prod` (staged deploys, no previews, Mumbai functions) | C | **Done 2026-12-21.** |
| D1.2 | All migrations and the seed in the `ai-academy-prod` database; paid courses stay drafts | C | **Done 2026-12-21.** |
| D1.3 | Supabase values into the Vercel project | C | **Done 2026-12-21.** |
| D1.4 | `ai-academy-prod` Auth: Site URL and redirect `https://ai-academy-prod.vercel.app/**`; sign-ups off and invites for invite-only; leaked-password check on | R | |
| D1.5 | Clear the Ignored Build Step, first production build and **Promote** | C on Rishi's yes | **Done 2026-12-21, 10:49 PM IST** (Rishi: "Deploy now"). |
| D1.6 | Smoke test and `/api/health` | C or R | **Done for health, sign-in redirect and course list 2026-12-21.** Sign-in emails need D1.4 first. |
| D1.7 | Rishi's account, then `bootstrap_admin.sql`; click through the free course | R, C runs the SQL on R's word | |
| D1.8 | Backups: `BACKUP_DATABASE_URL` (production database) and `BACKUP_PASSPHRASE`; one db-backup run | R | Before inviting anyone. |
| D1.9 | Invite the first few people | R | |

### Each later release to production

1. Merge to `main`. The test site goes live with it; `ai-academy-prod` builds a staged deployment.
2. Check the change on the test site.
3. If the release has new migration files: db-backup, then apply them to the production database (dry run first).
4. Promote the staged deployment in Vercel. Migrations go first, because new code may need the new tables.
5. Smoke test against production.

### Rollback

- **App:** Vercel > `ai-academy-prod` > Deployments > previous production deployment > Instant Rollback (Hobby: only
  the one just before), or Promote any older deployment.
- **Database:** migrations only go forward and are written to be re-runnable; there are no down migrations. A bad
  migration is fixed with a new migration. If data was damaged, restore the backup taken just before (step 3 above)
  into a new empty project with `supabase/scripts/restore-backup.sh` and switch the variables to it.

### What blocks D1 and D2

| Blocker | Blocks | Owner |
|---|---|---|
| `DEV_DATABASE_URL` secret (test DB now current; secret keeps it current) | later migrations on test | R |
| `PROD_DATABASE_URL` in GitHub environment `production-database` (for db-migrate-prod later) | later migrations on prod | R |
| Backup secrets | D1 invites | R |
| Domain, Resend, support mailbox | D2 (and more than a handful of sign-ins) | R |
| Business details: seller name, GST status, GSTIN, state, support contact | D2 (selling) | R |
| Terms, privacy, refund and contact pages | D2 (selling) | C drafts after the business details, R reviews |
| Sentry, load test, launch checklist | D2 | C |
| Razorpay KYC and live-mode code | M4 | R, then C |
| Supabase Pro for production before real money; dev and prod share one organization today, so moving dev to its own free organization keeps the bill to one project | M4 | R |

## 3. Milestones

### M0. Merge what's open (this week)

| # | Item | Owner | Depends on | Notes |
|---|---|---|---|---|
| 0.1 | Merge #24 (docs only) | R | none | **Done 2026-12-20.** #27 and #19 conflicted after it; main was merged into both branches the same morning and their conflicts fixed. |
| 0.2 | Merge #27 (C2 video and Reels, now also C3 YouTube Shorts from #29) | R | 0.1 | **Done 2026-12-20.** Everything in it stays off until its setup. |
| 0.3 | Merge #25 (Cloud Run deploy) | R | 0.2 | **Done 2026-12-20.** Deploys on every push to `main` once `GCP_PROJECT_ID` is set, so the `cloud-run` environment needs a required reviewer first (D1.3). |
| 0.4 | Turn on Dependency graph (Settings > Code security) | R | none | Needed before #19's `dependency-review` check can pass. |
| 0.5 | Update #19 again after #25: resolve `.gitignore` (README already done 2026-12-20), re-check its `deploy.yml` / `_deploy.yml` changes against #25's deploy workflows | C | 0.3, 0.4 | After that, Rishi merges #19. It adds `ci-ok` as the single required check; set that in the ruleset only after it's green. |
| 0.6 | C3 YouTube Shorts | done | none | **Done 2026-12-20:** #29 was merged into #27's branch, so it reaches main with #27. |
| 0.7 | Merge this plan's PR | R | none | **Done 2026-12-20** (#28). |
| 0.8 | Merge the deployment-plan PR (`db-migrate-prod`, `scripts/smoke-test.sh`, a dry-run mode for `apply-migrations.sh`) | R | none | New files and docs; the dev workflow behaves as before. |

Merge order now: **the deployment-plan PR, #35 (docs), then #19** once Dependency graph is on.

### M1. Test site fully working on `ai-academy-dev`

| # | Item | Owner | Depends on | Notes |
|---|---|---|---|---|
| 1.1 | Point Vercel's two Supabase variables back at `ai-academy-dev` and redeploy | C | none | Under way in another thread on 2026-12-20. |
| 1.2 | Add repo secret `DEV_DATABASE_URL` (Session pooler string), then Actions > db-migrate-dev > Run workflow | R | none | Applies the 14 missing migrations. Steps in [phase-7.md](phase-7.md). |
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
| 2.3 | Workflow `db-migrate-prod`: manual run only, behind a GitHub environment that needs Rishi's approval, same script as dev | C | none | **Built** in the deployment-plan PR, with a dry-run default. Needs the `production-database` environment and its `PROD_DATABASE_URL` secret (R, D1.3). |
| 2.4 | Apply all migrations to `ai-academy-prod` with 2.3 | R runs and approves | 2.3, M1 green | Only after the same set has passed on dev. D1.6 and D1.7. |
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
| 4.1 | Start Cashfree KYC now; it takes days (Rishi picked Cashfree on 2026-12-23, [cashfree.md](cashfree.md)) | R | 2.7, G2 policy pages | Runs in parallel with everything above. Cashfree reviews the site for terms, privacy, refund and contact pages. |
| 4.2 | Full test-mode run on the test site: pay, webhook, invoice, full refund, coupon | R and C | 1.6 | |
| 4.3 | Allow live keys in the adapter behind an explicit setting, with the webhook on the domain | C | 4.2 | Done for Cashfree: `CASHFREE_ENV=production`. Razorpay still accepts only `rzp_test_` keys. |
| 4.4 | Supabase Pro for the production org before real money (daily backups, never paused) | R | 2.4 | Keep `ai-academy-dev` in a separate free org so it isn't billed as a second project. |
| 4.5 | Live keys and webhook secret into Secret Manager; live webhook with the three events | R | 4.1, 4.3 | |
| 4.6 | Ask a CA about tax deducted at source on affiliate payouts before approving the first payout | R | none | Referrals work; only payouts wait. |

The test site on Vercel Hobby must never take real payments (Hobby is non-commercial).

### M5. Content engine (side track, not needed for the launch)

| # | Item | Owner | Depends on | Notes |
|---|---|---|---|---|
| 5.1 | C1 and branding agents setup: `content_app` database role, `CONTENT_DATABASE_URL`, LLM mode variables | R | 1.2 | Steps in `docs/content-engine/c1-news-in.md` and `branding-agents.md`. The scheduled runs fail until then (since 2026-12-24 they no longer pass while doing nothing). |
| 5.2 | C2 setup: `SUPABASE_SECRET_KEY` in the web app for video previews, then "Make video" and a render run | R | 0.2, 5.1 | `docs/content-engine/c2-video.md`. |
| 5.3 | Instagram: professional account, Meta app and long-lived token | R | 5.2 | Nothing posts without approval on the Videos page. |
| 5.4 | C3 YouTube Shorts: merged 2026-12-20; YouTube OAuth app set to production in Google Cloud | R | 0.6 | |
| 5.5 | LinkedIn: personal profile or academy page | R decides | none | Open question. |
| 5.6 | C4 insights and the AI news page merged 2026-12-20 (#33); C5 worker onto production hosting | C | M2 | |
| 5.7 | Agent team plan: orchestrator, one approval inbox, daily digest, then the other agents in stages S1 to S6 | C plans, R approves each stage | none | [automation/agent-team.md](automation/agent-team.md). S1 (inbox, team page, digest) merged 2026-12-20 (PR #36), S2 (weekly plan) merged 2026-12-20 (PR #40) ([automation/s2-planner.md](automation/s2-planner.md)), S4 (learning team) merged 2026-12-20 (PR #41) ([automation/s4-learning.md](automation/s4-learning.md)), [automation/s1-orchestrator.md](automation/s1-orchestrator.md); S3, S5 and S6 on Rishi's word. Version 2 (departments, task runtime, approval desk): [automation/departments.md](automation/departments.md), step R2 in [automation/v2-runtime.md](automation/v2-runtime.md). |

### M6. After launch (v1.x backlog)

Google sign-in (Rishi's OAuth client, steps in [test-site.md](test-site.md)); GitHub and LinkedIn sign-in switched on
(code ready, owner's OAuth apps and Supabase steps in [social-sign-in.md](social-sign-in.md)); QR codes on certificates; coding and
AI-graded assessments; shared question banks and hand-graded essay questions; file uploads for assignments
(links today); drag and drop reordering; paid video hosting with signed links; WhatsApp reminders; profile photos;
a production copy of the content worker; Supabase compute and email plan upgrades as learners grow.

## 4. Rishi's steps, in order

1. Add `DEV_DATABASE_URL` and run db-migrate-dev, then click through the test site (D0.2, D0.4).
2. Production Auth settings in `ai-academy-prod`: Site URL, redirect, sign-ups off for invite-only (D1.4).
3. Sign up on production, become admin, click through the free course (D1.7).
4. Backup secrets and one backup run, then invite a few people (D1.8, D1.9).
5. For D2: business details, domain, Resend and a support mailbox, Sentry. Before any real payment: a paid host,
   because Vercel Hobby is non-commercial.
6. Two-step sign-in everywhere.

## 5. Claude's next steps

1. After D0.2: check the dev database and fix what the click-through finds (D0.3, 1.4).
2. After Rishi's Auth URL step: the admin step on Rishi's word (D1.7).
3. Policy pages and consent line once the business details arrive (3.3, 3.4), Sentry wiring (3.5).
4. After the domain: load test and launch checklist (3.7, 3.10).
5. Finish #19 once Dependency graph is on (0.5); live-mode switch for Razorpay after KYC (4.3).
