# Secrets and settings checklist

_Last updated 2026-12-20. Covers `main` and every open PR. Values never go in the repo, a chat or an issue._

Where things go:

- **GitHub repository secret**: sagebold99-gif/Ai-academy → Settings → Secrets and variables → Actions → **Secrets** tab.
- **GitHub repository variable**: same page, **Variables** tab (not secret, shown in plain text).
- **GitHub environment secret/variable**: Settings → Environments → `test` or `production`.
- **Vercel variable**: Vercel → project ai-academy → Settings → Environment Variables (Production and Preview).
  The web app on the test site reads its settings from Vercel, not from GitHub.

The repo is public, so Actions logs are public. Secrets are masked in logs; variables are not, so never put a secret in
a variable.

## Already set (test site works)

| Name | Where | Notes |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Vercel | ai-academy-dev project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Vercel | public by design |
| `NEXT_PUBLIC_SITE_URL` | Vercel | `https://ai-academy-sepia.vercel.app` |
| `GITHUB_TOKEN` | GitHub | automatic, nothing to add |

## Needed now (all on `main`)

| Name | Where | Used by | Get the value from |
|---|---|---|---|
| `DEV_DATABASE_URL` | GitHub repo secret | `db-migrate-dev` workflow | Supabase → ai-academy-dev → **Connect** → Session pooler string, with the database password filled in |
| `PROD_DATABASE_URL` | GitHub **environment** secret in `production-database` (with Rishi as required reviewer) | `db-migrate-prod` workflow, by hand only | Supabase → ai-academy-prod → **Connect** → Session pooler string, with the database password filled in |
| `BACKUP_DATABASE_URL` | GitHub repo secret | `db-backup` workflow (nightly) | the same kind of Session pooler string |
| `BACKUP_PASSPHRASE` | GitHub repo secret | `db-backup` workflow | a new random passphrase of 24+ characters. Keep a copy in a password manager: without it no backup can be opened. |
| `SUPABASE_SECRET_KEY` | **Vercel** | Cashfree and Razorpay callbacks, instant tutor, operations clock, coding profile totals, marking coding tests | Supabase → Project Settings → API keys → create a secret key (`sb_secret_…`) |
| `TUTOR_HUB_URL` | **Vercel** | instant tutor and Ada ([ada.md](ada.md)) | `https://llm-hub-dashboard.sagebold99.workers.dev/v1` ([automation/instant-tutor.md](automation/instant-tutor.md)) |
| `TUTOR_HUB_KEY` | **Vercel** | instant tutor and Ada | hub dashboard → Apps → AI Academy → Make a key (`hubk_…`) |
| `ZOHO_CLIENT_ID`, `ZOHO_CLIENT_SECRET`, `ZOHO_REFRESH_TOKEN`, `ZOHO_DC` | **Vercel** (optional) | reading mail to hello@, support@ and billing@ ([automation/operations.md](automation/operations.md)) | https://api-console.zoho.in → Self Client. Read-only scopes. Without them, no mail is read |
| `TAVILY_API_KEY` | **Vercel** (optional) | web articles and videos under lessons ([automation/desk-tools.md](automation/desk-tools.md)) | https://app.tavily.com → API keys. Free plan, no card. Without it, Wikipedia and GitHub only |
| `OPS_CLOCK_SECRET` | **Vercel** and the Cloudflare Worker `ai-academy-clock` (same value) | operations clock | a new random value of 32+ characters ([automation/clock-and-health.md](automation/clock-and-health.md)) |
| `GITHUB_TOKEN` | the Cloudflare Worker `ai-academy-clock` | starting scheduled jobs on time | GitHub fine-grained token: this repository only, Actions read and write |
| `TELEGRAM_BOT_TOKEN` | **Vercel** | approvals on the superadmin's phone | @BotFather in Telegram → `/newbot` ([automation/approval-desk.md](automation/approval-desk.md)) |
| `CASHFREE_CLIENT_ID` | **Vercel** | Cashfree payments | Cashfree dashboard → Developers → API keys (Test keys for sandbox, Production keys after KYC) → App ID |
| `CASHFREE_CLIENT_SECRET` | **Vercel** | Cashfree payments and webhook signatures | same page → Secret key. Webhook: Developers → Webhooks → `https://ai-academy-prod.vercel.app/api/payments/cashfree` for Payments and Refunds |
| `CASHFREE_ENV` | **Vercel** | Cashfree payments | `sandbox` (default) or `production`. Anything else switches Cashfree off. See [cashfree.md](cashfree.md) |
| `LEGAL_NAME`, `LEGAL_ADDRESS`, `SUPPORT_EMAIL`, `SUPPORT_PHONE`, `GRIEVANCE_OFFICER`, `JURISDICTION_CITY` | **Vercel** (not secret) | terms, privacy, refunds and contact pages | Your business details; unset ones are left off the pages. Redeploy after changing. See [policy-pages.md](policy-pages.md) |
| `RAZORPAY_KEY_ID` | **Vercel** | Razorpay test mode | Razorpay dashboard in **Test mode** → Account & Settings → API keys. Must start with `rzp_test_`. |
| `RAZORPAY_KEY_SECRET` | **Vercel** | Razorpay test mode | shown once when you generate the test key above |
| `RAZORPAY_WEBHOOK_SECRET` | **Vercel** | Razorpay payments and refunds | You choose it. Razorpay test mode → Webhooks → URL `https://ai-academy-sepia.vercel.app/api/payments/razorpay`, events `payment.captured`, `order.paid`, `refund.processed`, same secret. |

Redeploy on Vercel after changing its variables. Details: `docs/cashfree.md`, `docs/razorpay-test-mode.md`, `docs/phase-7.md`,
`docs/hosting-and-reliability.md` (backups and restore).

## Phone and security alerts (PR #19, not merged yet)

Add these as repository secrets **and** under the **Dependabot** tab of the same page, or alerts from Dependabot's
runs stay silent.

| Name | Where | Get the value from |
|---|---|---|
| `NTFY_TOPIC_URL` | GitHub repo secret + Dependabot secret | `https://ntfy.sh/` plus a long random topic name you make up; subscribe to it in the ntfy phone app |
| `NTFY_TOKEN` | same, optional | only for a self-hosted ntfy server with sign-in |
| `SECURITY_ALERTS_TOKEN` | GitHub repo secret, optional | GitHub → Settings → Developer settings → fine-grained token, this repo only, "Secret scanning alerts: read". Adds secret-scanning alerts to the daily digest. |

## Content engine: AI news and LinkedIn/Instagram agents (PR #6, which now includes #16)

The scheduled workflows run only from `main`, so these matter once #6 is merged. Each workflow fails while
`CONTENT_DATABASE_URL` is empty, and each network is skipped while its tokens are empty.

| Name | Where | Get the value from |
|---|---|---|
| `CONTENT_DATABASE_URL` | GitHub repo secret | Create the login role in the Supabase SQL editor (`docs/content-engine/c1-news-in.md`, step 2), then Supabase → Connect → Session pooler string with that user and password |
| `CONTENT_LLM_MODE` | GitHub repo variable | `ollama` (free local Llama), `api` (free API tier) or leave empty (no summaries) |
| `CONTENT_LLM_MODEL` | GitHub repo variable | `llama3.2:3b` for ollama, or the provider's free model name |
| `CONTENT_LLM_BASE_URL` | GitHub repo variable | api mode only: the provider's OpenAI-compatible base URL |
| `CONTENT_LLM_API_KEY` | GitHub repo secret | api mode only: the provider's dashboard → API keys |
| `LEARNER_LLM_API_KEY` | GitHub repo secret | the hub key for learners' own words ([llm-hub.md](llm-hub.md), "Two keys"); while unset, `CONTENT_LLM_API_KEY` is used |
| `LINKEDIN_ACCESS_TOKEN` | GitHub repo secret | LinkedIn developer portal → your app → OAuth token tool (scope `w_member_social`). Lasts 60 days. |
| `LINKEDIN_AUTHOR_URN` | GitHub repo secret | `urn:li:person:<sub>`, where `sub` comes from `GET https://api.linkedin.com/v2/userinfo` with the token |
| `IG_ACCESS_TOKEN` | GitHub repo secret | Meta app dashboard → Instagram API with Instagram Login → long-lived token. Lasts 60 days. |
| `IG_USER_ID` | GitHub repo secret | `GET https://graph.instagram.com/v24.0/me?fields=user_id,username` with the token |
| `SUPABASE_URL` | GitHub repo secret | Supabase → Project Settings → API (project URL), for Instagram images |
| `SUPABASE_SECRET_KEY` | GitHub repo secret | Supabase → API keys → create a **separate** secret key from the Vercel one, so either can be revoked alone |
| `BRAND_DRAFT_DAYS`, `LINKEDIN_API_VERSION`, `IG_API_VERSION` | GitHub repo variables, optional | defaults 3, `202611`, `v24.0` |

Details: `docs/content-engine/c1-news-in.md`, `docs/content-engine/branding-agents.md`.

## Google Cloud Run (PR #25)

Project `ai-acedemy` (number `395335161231`). Full steps: `docs/cloud-run.md`.

| Name | Where | Value |
|---|---|---|
| `GCP_PROJECT_ID` | GitHub repo **variable** | `ai-acedemy`. Turns the Cloud Run deploy on. |
| `GCP_WIF_PROVIDER` | GitHub repo variable | `projects/395335161231/locations/global/workloadIdentityPools/github/providers/ai-academy` |
| `GCP_DEPLOY_SA` | GitHub repo variable | `ai-academy-deployer@ai-acedemy.iam.gserviceaccount.com` |
| `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | GitHub repo variables | site address `https://ai-academy-web-395335161231.asia-south1.run.app`; the two Supabase values as in Vercel |
| `supabase-secret-key`, `razorpay-*`, `notify-database-url`, `internal-hmac-secret`, `resend-api-key` | Google Secret Manager | `bash scripts/gcp/set-secret.sh <name>` in Cloud Shell |

## Later: own server deploys

`docs/hosting-and-reliability.md` now plans Google Cloud Run for production. Its secrets (Google Cloud, Sentry,
Better Stack) get listed here once that deploy is built. The current `deploy.yml` (server over SSH) uses these
**environment** secrets and variables, set separately on `test` and `production`. Until they exist, the Deploy run on
each push to `main` fails; that's expected and changes nothing on the Vercel test site.

| Name | Kind | Get the value from |
|---|---|---|
| `SSH_HOST`, `SSH_USER` | secret | your server's address; user `deploy` |
| `SSH_KEY` | secret | `ssh-keygen -t ed25519` (one pair per environment), private half here |
| `SSH_KNOWN_HOSTS` | secret | `ssh-keyscan -t ed25519 <host>` |
| `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD` | secrets | Supabase → Account → Access Tokens; that project's database password. PR #19 replaces both with `SUPABASE_DB_URL` (Session pooler string). |
| `INTERNAL_HMAC_SECRET` | secret | `openssl rand -hex 32`, different per environment |
| `NOTIFICATIONS_DB_URL` | secret | login role `notifications_app` (`docs/deploy.md`) |
| `RESEND_API_KEY` | secret, optional | Resend → API Keys; empty means emails are only logged |
| `DOMAIN`, `SUPABASE_PROJECT_REF`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `EMAIL_FROM` | variables | `docs/deploy.md` table |
| `SSH_PORT`, `HTTP_PORT`, `HTTPS_PORT` | variables, optional | defaults 22, 80, 443 |
| `DEPLOY_SERVER`, `SEED_SAMPLE_DATA` | variables (PR #19) | `false` until a server exists; `SEED_SAMPLE_DATA` only ever on `test` |

PR #19 also adds fill-in templates in `docs/secrets/` for setting these with `gh secret set -f`.

Gap to close before payments leave Vercel: the server pipeline doesn't pass `SUPABASE_SECRET_KEY` or the Razorpay keys
to the web container yet.

## Not in GitHub or Vercel

- Google sign-in client id and secret: Supabase → Authentication → Sign In / Providers → Google.
- Custom email sender (SMTP, for example Resend): Supabase → Authentication → Emails → SMTP settings.
- `OPENAI_API_KEY` in `supabase/config.jsonc`: only for the local Supabase Studio assistant. Not needed.
