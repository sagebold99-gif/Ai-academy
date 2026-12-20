# Deploy AI Academy to Google Cloud Run

_How production gets onto Cloud Run in Mumbai (`asia-south1`). Why Cloud Run: [hosting-and-reliability.md](hosting-and-reliability.md).
Last updated 2026-12-20._

## Google Cloud project

_Created by Rishi on 2026-12-19. None of these is secret._

| | |
|---|---|
| Name | AI ACEDEMY (spelled this way in Google Cloud) |
| Project id | `ai-acedemy` |
| Project number | `395335161231` |
| Region | `asia-south1` (Mumbai) |
| Site address until the domain | `https://ai-academy-web-395335161231.asia-south1.run.app` |
| Workload identity provider | `projects/395335161231/locations/global/workloadIdentityPools/github/providers/ai-academy` |
| Deploy service account | `ai-academy-deployer@ai-acedemy.iam.gserviceaccount.com` |

What runs where:

| Piece | Cloud Run name | Access | Size and limits |
|---|---|---|---|
| Web app (Next.js) | service `ai-academy-web` | public | 1 vCPU, 512 MiB, 0 to 3 instances, 80 requests each, billed only while answering |
| Email sender | service `ai-academy-notify` (`WORKER_MODE=request`) | private: only the scheduler's account may call it | 1 vCPU, 512 MiB, 0 to 1 instance, one request at a time |
| Email schedule | Cloud Scheduler `ai-academy-notify-drain` | calls `POST /v1/drain` every minute with a Google-signed token | 1 of the 3 free scheduler jobs |
| Images | Artifact Registry `ai-academy` | private | keeps the 3 newest images, deletes older ones after 7 days |
| Secrets | Secret Manager | runtime accounts only | 6 active secret values free, then about $0.06 each a month |

Deploys run from `.github/workflows/deploy-cloudrun.yml` on every merge to `main`, and from the Actions tab
(**Deploy to Cloud Run → Run workflow**). It is skipped until the variable `GCP_PROJECT_ID` is set. GitHub signs in to
Google with Workload Identity Federation: there is no key file, and Google accepts only this repository's `main` branch.

## One-time setup (Rishi)

### 1. Console: billing and budget

1. **Billing:** link the project to a billing account.
2. **Budgets & alerts → Create budget:** this project, $15 (about ₹1,300), alerts at 7%, 33% and 100%
   (about $1, $5 and $15).

### 2. Cloud Shell: one setup script

Open Cloud Shell (the **>_** icon, top right) and run, with your project id:

```bash
git clone https://github.com/sagebold99-gif/Ai-academy.git && cd Ai-academy
bash scripts/gcp/setup-cloud-run.sh ai-acedemy
```

It turns on the services, creates the image store, four service accounts with only the roles they need, and the
keyless GitHub sign-in. It is safe to run again. At the end it prints the values for the next step.

### 3. GitHub: repository variables

GitHub → repository **Settings → Secrets and variables → Actions → Variables** tab. Add what the script printed:

| Variable | Value |
|---|---|
| `GCP_PROJECT_ID` | `ai-acedemy` |
| `GCP_WIF_PROVIDER` | `projects/395335161231/locations/global/workloadIdentityPools/github/providers/ai-academy` |
| `GCP_DEPLOY_SA` | `ai-academy-deployer@ai-acedemy.iam.gserviceaccount.com` |
| `NEXT_PUBLIC_SITE_URL` | `https://ai-academy-web-395335161231.asia-south1.run.app` now, your domain later |
| `NEXT_PUBLIC_SUPABASE_URL` | `https://svspqgjnfktwywpcgcta.supabase.co` (`ai-academy-prod`, **not** the value in Vercel, which is the test database) |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | `ai-academy-prod`'s publishable key (public by design) |
| `EMAIL_FROM` (optional) | e.g. `AI Academy <hello@your-domain>` once Resend has your domain |

These are variables, not secrets: none of them is secret.

Add `GCP_PROJECT_ID` **last**, after step 3a: the moment it exists, every merge to `main` starts a deploy.

### 3a. GitHub: environments with an approval

GitHub → **Settings → Environments**:

1. **New environment** `cloud-run` → tick **Required reviewers** and add yourself. Every deploy then waits for your
   approval instead of going live on each merge.
2. **New environment** `production-database` → **Required reviewers**: yourself. Add the environment secret
   `PROD_DATABASE_URL`: the Session pooler connection string of `ai-academy-prod` (Supabase → Connect). The
   `db-migrate-prod` workflow uses it; release steps are in [RELEASE-PLAN.md](RELEASE-PLAN.md), section 2.

### 4. Cloud Shell: runtime secrets

Each value is typed into a hidden prompt, so it never shows on screen or in shell history:

```bash
bash scripts/gcp/set-secret.sh supabase-secret-key
```

| Name | Used by | Where to find it | Needed for |
|---|---|---|---|
| `supabase-secret-key` | web | `ai-academy-prod` → Project Settings → API Keys → secret key | admin and payment features |
| `razorpay-key-id` | web | Razorpay dashboard, **test mode** (`rzp_test_…` only) | Razorpay checkout |
| `razorpay-key-secret` | web | same | Razorpay checkout |
| `razorpay-webhook-secret` | web | the secret you type when adding the webhook | payment confirmations |
| `notify-database-url` | email | see below | the email sender |
| `internal-hmac-secret` | email | any random 48+ characters (`openssl rand -hex 32`) | the email sender |
| `resend-api-key` | email | Resend → API Keys | real emails (without it, emails are only logged) |

The web app deploys with whichever of its secrets exist; features whose keys are missing stay off. The email
sender deploys only once `notify-database-url` and `internal-hmac-secret` exist.

**`notify-database-url`:** a database login that can only touch the email queue. In `ai-academy-prod` → SQL editor, once
(after the production migrations, which create the `notifications_service` role):

```sql
create role notifications_app login password '<a new long random password>' in role notifications_service;
```

Then use the **Session pooler** connection string (Supabase → Connect), with that user:
`postgresql://notifications_app.<project-ref>:<password>@<pooler-host>:5432/postgres`.
Use the pooler, not the direct `db.<ref>.supabase.co` address: the direct address is IPv6-only on Supabase Free, and
Cloud Run's outbound traffic is IPv4.

### 5. Supabase: allow the new address for sign-in

`ai-academy-prod` → Authentication → URL Configuration: set the Site URL to the address below and add `https://ai-academy-web-395335161231.asia-south1.run.app/**`
to the redirect URLs (and later your domain). The Vercel test site keeps using `ai-academy-dev`, so its address
does not belong here.

### 6. First deploy

First apply the migrations to `ai-academy-prod` (Actions → **db-migrate-prod**, dry run, then with "apply").
Then Actions → **Deploy to Cloud Run** → **Run workflow** on `main` and approve it. It builds both images, deploys,
checks `/api/health`, and creates the email schedule. The run's summary links the site. Then, in Cloud Shell:
`bash scripts/smoke-test.sh https://ai-academy-web-395335161231.asia-south1.run.app`.

## Day to day

- **Every merge to `main`** starts a deploy that waits for approval in the `cloud-run` environment. If the merge
  added migration files, run db-migrate-prod before approving. A failed health check fails the run; the previous
  revision keeps serving.
- **Roll back:** Cloud Run → `ai-academy-web` → Revisions → send 100% of traffic to the previous revision.
- **Change a secret:** run `set-secret.sh` again, then re-run the workflow (a new revision picks it up).
- **Logs:** Cloud Run → service → Logs.
- **Cold starts:** the first visit after a quiet spell waits a few seconds while an instance starts. If that hurts,
  set min instances to 1 for `ai-academy-web` (this is billed all the time: check the price in the calculator first).

## Costs to watch

- Web and email services: within the free tier at launch traffic (2 million requests and 180,000 vCPU-seconds a month).
- The every-minute email call is about 43,200 requests a month, each a second or so.
- Images: 0.5 GB of Artifact Registry storage is free; the cleanup policy keeps it near that.
- Secrets: 7 secrets once everything is set, so one is past the free 6 (about $0.06 a month).
- Data out of Google past the free amount is billed per GB; Cloudflare in front (later) caches pages and images.
