# Secrets and settings checklist

_Last updated 2026-12-19. Covers `main` and every open PR. Values never go in the repo, a chat or an issue._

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

## Needed now for testing

| Name | Where | Needed by | Get the value from |
|---|---|---|---|
| `DEV_DATABASE_URL` | GitHub repo secret | PR #13, `db-migrate-dev` | Supabase → ai-academy-dev → **Connect** → Session pooler string, with the database password filled in. Runs only once #13 is on `main`. |
| `SUPABASE_SECRET_KEY` | **Vercel** | PR #11, Razorpay callbacks | Supabase → Project Settings → API keys → create a secret key (`sb_secret_…`) |
| `RAZORPAY_KEY_ID` | **Vercel** | PR #11 | Razorpay dashboard in **Test mode** → Account & Settings → API keys. Must start with `rzp_test_`. |
| `RAZORPAY_KEY_SECRET` | **Vercel** | PR #11 | shown once when you generate the test key above |
| `RAZORPAY_WEBHOOK_SECRET` | **Vercel** | PR #11, refunds in #13 | You choose it. Razorpay test mode → Webhooks → URL `https://ai-academy-sepia.vercel.app/api/payments/razorpay`, events `payment.captured`, `order.paid`, `refund.processed`, same secret. |

Redeploy on Vercel after changing its variables. Details: `docs/razorpay-test-mode.md`, `docs/phase-7.md`.

## Content engine: AI news (PR #6) and LinkedIn/Instagram agents (PR #16)

The scheduled workflows run only from `main`, so these matter once #6 and #16 are merged. Each workflow does nothing
while `CONTENT_DATABASE_URL` is empty, and each network is skipped while its tokens are empty.

| Name | Where | Needed by | Get the value from |
|---|---|---|---|
| `CONTENT_DATABASE_URL` | GitHub repo secret | #6, #16 | Create the login role in the Supabase SQL editor (`docs/content-engine/c1-news-in.md`, step 2), then Supabase → Connect → Session pooler string with that user and password |
| `CONTENT_LLM_MODE` | GitHub repo variable | #6, #16 | `ollama` (free local Llama), `api` (free API tier) or leave empty (no summaries) |
| `CONTENT_LLM_MODEL` | GitHub repo variable | #6, #16 | `llama3.2:3b` for ollama, or the provider's free model name |
| `CONTENT_LLM_BASE_URL` | GitHub repo variable | api mode only | the provider's OpenAI-compatible base URL |
| `CONTENT_LLM_API_KEY` | GitHub repo secret | api mode only | the provider's dashboard → API keys |
| `LINKEDIN_ACCESS_TOKEN` | GitHub repo secret | #16 | LinkedIn developer portal → your app → OAuth token tool (scope `w_member_social`). Lasts 60 days. |
| `LINKEDIN_AUTHOR_URN` | GitHub repo secret | #16 | `urn:li:person:<sub>`, where `sub` comes from `GET https://api.linkedin.com/v2/userinfo` with the token |
| `IG_ACCESS_TOKEN` | GitHub repo secret | #16 | Meta app dashboard → Instagram API with Instagram Login → long-lived token. Lasts 60 days. |
| `IG_USER_ID` | GitHub repo secret | #16 | `GET https://graph.instagram.com/v24.0/me?fields=user_id,username` with the token |
| `SUPABASE_URL` | GitHub repo secret | #16, Instagram images | Supabase → Project Settings → API (project URL) |
| `SUPABASE_SECRET_KEY` | GitHub repo secret | #16, Instagram images | Supabase → API keys → create a **separate** secret key from the Vercel one, so either can be revoked alone |
| `BRAND_DRAFT_DAYS`, `LINKEDIN_API_VERSION`, `IG_API_VERSION` | GitHub repo variables, optional | #16 | defaults 3, `202611`, `v24.0` |

Details: `docs/content-engine/c1-news-in.md`, `docs/content-engine/branding-agents.md`.

## Later: own server (Phase 7)

Used by `.github/workflows/deploy.yml` once a server and domain exist. These are **environment** secrets and variables,
set separately on `test` and `production`. Until they exist, the Deploy run on each push to `main` fails; that's
expected and changes nothing on the Vercel test site.

| Name | Kind | Get the value from |
|---|---|---|
| `SSH_HOST`, `SSH_USER` | secret | your server's address; user `deploy` |
| `SSH_KEY` | secret | `ssh-keygen -t ed25519` (one pair per environment), private half here |
| `SSH_KNOWN_HOSTS` | secret | `ssh-keyscan -t ed25519 <host>` |
| `SUPABASE_ACCESS_TOKEN` | secret | Supabase → Account → Access Tokens |
| `SUPABASE_DB_PASSWORD` | secret | that project's database password (Project Settings → Database) |
| `INTERNAL_HMAC_SECRET` | secret | `openssl rand -hex 32`, different per environment |
| `NOTIFICATIONS_DB_URL` | secret | login role `notifications_app` (`docs/deploy.md`) |
| `RESEND_API_KEY` | secret, optional | Resend → API Keys; empty means emails are only logged |
| `DOMAIN`, `SUPABASE_PROJECT_REF`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `EMAIL_FROM` | variables | `docs/deploy.md` table |
| `SSH_PORT`, `HTTP_PORT`, `HTTPS_PORT` | variables, optional | defaults 22, 80, 443 |

Gap to close in Phase 7: the server pipeline doesn't pass `SUPABASE_SECRET_KEY` or the Razorpay keys to the web
container yet. They have to be added there before payments move off Vercel.

## Not in GitHub or Vercel

- Google sign-in client id and secret: Supabase → Authentication → Sign In / Providers → Google.
- Custom email sender (SMTP, for example Resend): Supabase → Authentication → Emails → SMTP settings.
- `OPENAI_API_KEY` in `supabase/config.jsonc`: only for the local Supabase Studio assistant. Not needed.
