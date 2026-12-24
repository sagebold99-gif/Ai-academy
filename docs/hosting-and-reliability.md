# Production hosting and reliability plan (Phase 7)

_Status: agreed (PR #22); deploy built in docs/cloud-run.md. Last updated 2026-12-19. Limits checked on each provider's own page on 2026-12-19._
_Nothing here has been signed up for or bought. Every account, card and paid plan is Rishi's step._

Source of the approach: Rishi's "Zero-Cost AI & App Hosting Service Implementation Doc" (Google Doc, Dec 2026). That
doc targets a FastAPI + LangGraph stack. AI Academy is Next.js 16 + Supabase Postgres, so this plan keeps the doc's
ideas (stateless containers that scale to zero, each workload on the free tier that fits it best, hard spend caps,
state kept outside the containers) and maps them onto this app.

## 1. Recommendation

**Move the web app from Vercel Hobby to Google Cloud Run in Mumbai, run the email worker as a private Cloud Run
service that Cloud Scheduler wakes every minute, keep Supabase as the database, and add nightly encrypted backups, error tracking and uptime checks.**

| | Today (test) | Stage A: launch on ₹0 | Stage B: when payments go live |
|---|---|---|---|
| Web app | Vercel Hobby (non-commercial only) | Cloud Run `asia-south1` (Mumbai), scale to zero, max 3 instances | same |
| Email worker | not running | private Cloud Run service, called every minute by Cloud Scheduler (`WORKER_MODE=request`) | same |
| Database | Supabase Free `ai-academy-dev` | Supabase Free, separate `ai-academy-prod` | **Supabase Pro, $25 a month**: daily backups kept 7 days, never paused |
| Backups | none | nightly encrypted dump (workflow in this PR) | same, plus Supabase's own daily backups |
| Errors / uptime | none | Sentry Developer, Better Stack Free | same |
| DNS / CDN | vercel.app | Cloudflare Free DNS, a Cloudflare Worker forwarding the domain to Cloud Run ([custom-domain.md](custom-domain.md)) | same |
| Monthly cost | ₹0 | **₹0** plus the domain (about ₹180 a month) | **about ₹2,300** plus the domain |

Why Cloud Run over the other options:

- **Commercial use is allowed.** Vercel Hobby is for personal, non-commercial use, so it has to go before Razorpay
  takes real payments. Cloud Run is a paid service with a monthly free allowance, so a paying business can use it.
- **Mumbai is a Tier 1 region**, and the free allowance (2 million requests, 180,000 vCPU-seconds and 360,000
  GiB-seconds a month, per billing account) is applied at Tier 1 prices. The database is also in Mumbai, so every
  page's database calls stay inside India. The doc's `us-central1` would add a round trip across the Pacific to
  every query.
- **It reuses what exists.** `apps/web/Dockerfile` already builds the standalone Next.js server, and the
  notifications service is already a container.
- **It costs nothing between requests**, and a max-instance cap plus budget alerts keep a traffic spike from turning
  into a bill.

Compared with the other launch options in [launch-costs-and-storage.md](launch-costs-and-storage.md):

| Option | Monthly | Good | Watch out for |
|---|---|---|---|
| **Cloud Run Mumbai (recommended)** | ₹0 at launch traffic | Commercial use OK, scales to zero, no server to patch | Needs a Google billing account with a card. The first visit after a quiet spell waits for a cold start (a few seconds). Data sent out past the free amount is billed per GB. |
| Indian VPS (MilesWeb SM-L2) | about ₹943 with GST | Always on, no cold start, can also run the local-first video jobs | A server to patch and watch. One machine, so one failure takes the site down. |
| Vercel Pro | $20 a month (about ₹1,840) | No change to how the site deploys today | Can't run the email worker; costs more than the other two. |

If Rishi wants the local-first video pipeline from
[content-engine/video-costs-local-first.md](content-engine/video-costs-local-first.md) on one always-on machine,
the VPS is the better fit for that worker, and the web app can still sit on Cloud Run.

## 2. How the zero-cost doc maps onto AI Academy

| Doc layer | Doc's choice | Here | Why |
|---|---|---|---|
| Web / API | Cloud Run, `us-central1`, min 0, max 3 | **Cloud Run, `asia-south1`**, min 0, max 3, 512 MiB, 1 vCPU, 60 s timeout | Keeps compute next to the Mumbai database |
| State | Firestore | **Supabase Postgres** (unchanged) | All data, row-level security and money logic already live there. A second database would split it. |
| Files | Cloud Storage 5 GB | Supabase Storage when needed (none used today) | One place for data and files |
| Background work | (not covered) | **Private Cloud Run service + Cloud Scheduler** for the email outbox | Bills only the second or so each call takes, instead of a process that bills all day |
| GPU bursts | Modal Starter, $30 a month credit, hard cap | **Modal** for occasional AI clips or pictures for the content engine, with a $30 hard spend limit and no pinned region | Only when local models aren't enough |
| Public AI demos | Hugging Face ZeroGPU Spaces | Optional marketing demo (a free AI tool linking to the academy) | 5 GPU minutes a day; never stores user data |
| Training / batch | Kaggle, 30 GPU hours a week | **Kaggle** batch runs for narration (Kokoro) and image generation in the video pipeline | Free GPU without a server |
| LLM calls | Free API tiers (Google AI Studio, Groq, OpenRouter) | News summaries and drafts in the content engine | **Public news only.** Free tiers may use prompts to improve their models, so never send learner data, answers or payments to them. |
| Overflow | Vast.ai / Jarvislabs (INR billing) | Same, only if a job outgrows Kaggle and Modal | Pay per second |
| Small VM | Compute Engine e2-micro (US regions) | **Not used** | US-only free VM, far from the database, and a public IPv4 address is billed |

## 3. Production layout

```mermaid
flowchart LR
  U[Learners, admins] -->|HTTPS| CF[Cloudflare DNS + CDN]
  CF --> CR[Cloud Run asia-south1<br/>Next.js web app<br/>min 0, max 3]
  CR -->|as the user, RLS| SB[(Supabase Postgres + Auth<br/>Mumbai)]
  CS[Cloud Scheduler<br/>every minute] --> JOB[Cloud Run service, private<br/>notifications, POST /v1/drain]
  JOB --> SB
  JOB --> RS[Resend email]
  RZ[Razorpay] -->|webhook| CR
  GH[GitHub Actions] -->|nightly encrypted dump| BK[(Backup artifacts, 30 days)]
  GH -->|migrations on merge| SB
  SEN[Sentry] -.errors.- CR
  UP[Better Stack uptime] -.checks.- CF
```

## 4. Workloads and where each runs

| Workload | Runs on | Trigger | Free allowance it uses |
|---|---|---|---|
| Web pages, server actions, `/api/*` | Cloud Run service | requests | Cloud Run requests and vCPU-seconds |
| Email outbox (welcome, invoices, payouts) | private Cloud Run service, `WORKER_MODE=request` | Cloud Scheduler, every minute | Cloud Run request seconds; 1 of Scheduler's 3 free jobs |
| Sign-in emails | Supabase Auth through Resend SMTP | sign-in | Resend Free, 3,000 emails a month |
| Database migrations | GitHub Actions `db-migrate-dev` (and a prod copy later) | merge to `main` | Actions minutes (free in a public repo) |
| Backups | GitHub Actions `db-backup` | nightly, 02:00 IST | Actions minutes and artifact storage |
| News collector, reels pipeline | GitHub Actions now (see content-engine docs) | cron | Actions minutes |
| Narration, pictures, clips | Kaggle batch, Modal for bursts | pipeline step | Kaggle 30 GPU hours a week; Modal $30 credit |

## 5. Reliability checklist

What exists now:

- `/api/health` liveness route (no data), excluded from the session proxy.
- Rate limits on money and submission actions, security headers, grant and RLS tests (Phase 7 groundwork).
- Migrations applied by a workflow, each one recorded once (`db-migrate-dev`).
- **New in this PR:** nightly encrypted backups and a tested restore script, and a drain mode for the email worker.

To set up with the move (each is a free tier unless marked):

| Area | Setting | Why |
|---|---|---|
| Spend guard | Google Cloud budget alerts at $1, $5 and $15; Cloud Run max instances 3; Modal hard limit $30 | No surprise bills |
| Cold starts | Start with min instances 0. If the first visit of the day feels slow, set min instances 1 (this is billed, check the price in the calculator first) | Cost vs speed |
| Errors | Sentry Developer (1 user, 5,000 errors, 30-day history) in the web app and the worker | See crashes before learners report them |
| Uptime | Better Stack Free (10 monitors, email and Slack alerts, 1 status page) on `/`, `/api/health` and a course page | Know within minutes when the site is down |
| Logs | Cloud Run logs in Cloud Logging; Supabase logs | Debugging; keep ids, never emails or payment data, in log lines |
| Secrets | Cloud Run secrets from Secret Manager; GitHub environment secrets | Nothing secret in the repo or the image |
| Rollback | Cloud Run keeps every revision; send traffic back to the previous one in one step | Bad deploy fixed in seconds |
| Backups | Nightly encrypted dump (30 days); Supabase Pro daily backups (7 days) from Stage B | Two independent copies |
| Restore drill | Every night, `db-backup` restores its own copy into an empty database on the runner (`restore-drill.sh`) and checks it | A backup only counts once a restore has worked |
| Database pausing | Supabase Free pauses a project after a week without activity. Real traffic keeps prod awake; Stage B (Pro) never pauses | Avoid a sleeping site |
| Load test | Before launch, 50 to 100 simulated learners against a preview on Cloud Run (k6, free) | Check the max-instance cap and cold starts |

## 6. Backups and restore

`.github/workflows/db-backup.yml` runs every night at 02:00 IST and on demand. It dumps our schemas with
structure and data: `public`, `notify`, `content`, `ops` (agent team, help tickets) and `learn` (tutor questions,
drafts). It adds the sign-in accounts (`auth.users`, `auth.identities`),
encrypts the bundle with AES-256 using `BACKUP_PASSPHRASE`, and keeps it as a workflow artifact for 30 days.
It then restores that copy into an empty throwaway database, and records both results for the health checks
([automation/clock-and-health.md](automation/clock-and-health.md)). Without its secrets the job **fails**. A copy less than
half the size of the last good one is kept but reported; after a planned clean-up, run the job by hand with
`accept_smaller`.
A migration that creates a new schema must also add it to the `--schema` list in that workflow.

This repository is public, and anyone signed in to GitHub can download a public repository's artifacts. That is why the
dump is encrypted before upload, the log prints only its size, and the passphrase must be at least 24 characters.
Keep the passphrase in a password manager as well as in GitHub: without it the backups can't be opened. A private
bucket (Cloudflare R2, 10 GB free) is a later upgrade.

**Turn it on (Rishi):** GitHub → Settings → Secrets and variables → Actions → add `BACKUP_DATABASE_URL` (the database's
Session pooler connection string from Supabase → Connect) and `BACKUP_PASSPHRASE` (a new long random passphrase).
Optionally require a reviewer on the `backups` environment.

**Restore** (tested locally against a copy of the full schema):

1. Download the artifact from the db-backup run and unzip it to get `db-<time>.dump.gpg`.
2. Create an empty Supabase project (or a local Postgres) and copy its Session pooler connection string.
3. Run, with `psql` and `pg_restore` 17 or newer (older versions can't read the dump) and `gpg` installed:

   ```bash
   DATABASE_URL='<empty database>' BACKUP_PASSPHRASE='<passphrase>' \
     supabase/scripts/restore-backup.sh db-<time>.dump.gpg
   ```

   The script refuses a database that already has accounts. It applies every migration, loads the sign-in accounts,
   then the app data with triggers off (so no welcome emails or audit rows fire twice), and prints row counts. Rows that
   the migrations seed (settings, news sources, the agent roster) are replaced by the backup's own.
4. Point the site at the new project (Supabase URL and publishable key), then set Auth settings as in `docs/deploy.md`.

## 7. Email worker modes

`services/notifications` has three modes:

- `WORKER_MODE=request` (Cloud Run): an HTTP server only. Cloud Scheduler calls the private `POST /v1/drain` every
  minute with a Google-signed token; it sends everything due (up to `DRAIN_MAX_BATCHES` batches) and returns counts.
  With request-based billing only the time spent answering is billed.
- `WORKER_MODE=drain`: no server; send what is due and exit. For a cron job on a VM.
- `WORKER_MODE=loop` (default): server plus a worker that polls forever. For an always-on VPS.

Why not a Cloud Run *job* every minute: Cloud Run bills each job instance for at least 1 minute, so 43,200 runs a
month would use about 2.6 million vCPU-seconds, more than ten times the free 240,000 (about $40 a month). A private
service called every minute bills a second or so per call instead (checked on the Cloud Run pricing page,
2026-12-19). Sign-in emails don't go through this queue, so a minute's wait only affects welcome, receipt and
payout emails.

## 8. Order of steps

Rishi's steps (accounts, cards and settings):

1. Domain and Cloudflare DNS (already step 1 and 2 in the launch-costs doc).
2. Google Cloud: create a billing account and a project, set budget alerts at $1, $5 and $15, and choose
   `asia-south1`. Then tell Claude the project id.
3. Sentry Developer and Better Stack Free accounts.
4. Backup secrets `BACKUP_DATABASE_URL` and `BACKUP_PASSPHRASE` in GitHub (works today against `ai-academy-dev`).
5. When payments go live: Supabase Pro for the production project, and Razorpay live keys.

Claude's steps, once the Google project exists:

1. A GitHub Actions workflow that builds the web image and deploys it to Cloud Run with keyless sign-in (Workload
   Identity Federation), plus the email service and its schedule. **Built: see [cloud-run.md](cloud-run.md).**
2. Sentry in the web app and the worker; uptime monitors list; a prod copy of the migration workflow.
3. A load test against a preview, then the switch of the domain to Cloud Run through the Cloudflare Worker
   ([custom-domain.md](custom-domain.md); Cloud Run domain mapping isn't offered in Mumbai).

## 9. Sources (checked 2026-12-19)

- Cloud Run pricing and free tier: https://cloud.google.com/run/pricing
- Supabase pricing (Free pauses after a week idle, no backups; Pro $25 with 7-day daily backups): https://supabase.com/pricing
- Supabase project pausing: https://supabase.com/docs/guides/platform/free-project-pausing
- Vercel Hobby plan: https://vercel.com/docs/plans/hobby
- Sentry pricing (Developer: 1 user, 5,000 errors): https://sentry.io/pricing
- Better Stack uptime pricing (Free: 10 monitors, 1 status page): https://betterstack.com/uptime/pricing
- Rishi's zero-cost hosting doc (Modal, Hugging Face ZeroGPU, Kaggle and free LLM API limits as stated there)
