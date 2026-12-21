# Production setup: backups, sign-in, invoices, content engine

_Started 2026-12-21 for Rishi's ask to switch these four on for `ai-academy-prod` (https://ai-academy-prod.vercel.app).
Everything below is free. Passwords, passphrases and client secrets are typed by Rishi only, straight into GitHub or
Supabase, never into a chat or this repo._

Order: backups first (they protect everything else), then invoices (one form), then sign-in, then the content engine
(the biggest one).

| # | Feature | What Rishi does | What Claude checks afterwards | State |
|---|---|---|---|---|
| 1 | Backups | 2 GitHub secrets | runs `db-backup` by hand and reads the run | waiting on Rishi |
| 2 | Invoices | Admin > Billing form | invoice preview shows the details | waiting on Rishi's details |
| 3 | Google, GitHub, LinkedIn sign-in | 3 OAuth apps + 3 switches in Supabase | buttons show on /login and each one redirects | waiting on Rishi |
| 4 | AI news, videos, agents | a database login + 1 secret + 1 variable (more for videos and posting) | runs `content-ingest`, reads /admin/content | waiting on Rishi |

## 1. Backups

The `db-backup` workflow already runs every night at 02:00 IST; until both secrets exist it ends "successfully"
without taking a backup.

1. Supabase (login `rushipanchal2`, org Boldsage) > project **ai-academy-prod** > **Connect** (top bar) > Connection
   string > **Session pooler** > copy the URI. It has this shape:
   `postgresql://postgres.svspqgjnfktwywpcgcta:[YOUR-PASSWORD]@aws-<n>-ap-south-1.pooler.supabase.com:5432/postgres`
   Use the Session pooler, not "Direct connection": the direct host is IPv6-only and GitHub's runners can't reach it.
2. Replace `[YOUR-PASSWORD]` with the database password of `ai-academy-prod`. If nobody knows it, Project Settings >
   Database > **Reset database password**, and pick one with letters and digits only (other characters must be
   URL-encoded in the string). Nothing else in this project uses that password today, so a reset breaks nothing.
3. Make a passphrase of 24+ characters, for example on a Mac: `openssl rand -base64 32`. Save it in a password manager
   too: without it no backup can be opened.
4. GitHub, signed in as `sagebold99-gif`: https://github.com/sagebold99-gif/Ai-academy/settings/secrets/actions >
   **New repository secret**: `BACKUP_DATABASE_URL` = the string from step 2; again for `BACKUP_PASSPHRASE`.
5. Tell Claude. Claude runs Actions > db-backup > Run workflow and checks that it uploaded `db-backup-<time>`
   (an encrypted file of a few hundred KB today).

The repo is public, so anyone can download the artifact; it is AES-256 encrypted and the log prints only its size.
Restore steps: [hosting-and-reliability.md](hosting-and-reliability.md), section 6.

## 2. Invoices

Admin > **Billing** (https://ai-academy-prod.vercel.app/admin/billing, signed in as an admin) > Invoice details:

| Field | Value | Today |
|---|---|---|
| Business name | the seller name to print on invoices (required) | "AI Academy" (default) |
| GSTIN | 15 characters, starts with the state code; leave empty if not GST-registered | empty |
| State | the state of the GST registration | empty |
| Address | the address to print | empty |
| GST rate | 18 by default | 18 |

If the seller is **not GST-registered**, GST can't be charged: leave GSTIN empty and set the GST rate to 0, so courses
sell at the listed price with no tax line. That choice is the owner's (ask an accountant if unsure). Claude can also
fill the form through the database on Rishi's word, if Rishi gives the details.

Check: as a student account, open a paid course > checkout; the order preview and, after a recorded payment,
the invoice under Dashboard > Invoices show the seller block.

## 3. Google, GitHub and LinkedIn sign-in

The buttons appear on /login by themselves within a minute of a provider being switched on in Supabase; no Vercel
change or redeploy. Details of how it works: [social-sign-in.md](social-sign-in.md).

**Callback address for every provider (production):**

```
https://svspqgjnfktwywpcgcta.supabase.co/auth/v1/callback
```

**0. Check first:** Supabase > ai-academy-prod > Authentication > **URL Configuration**: Site URL
`https://ai-academy-prod.vercel.app`, Redirect URLs include `https://ai-academy-prod.vercel.app/**`. Without it the
sign-in lands on `localhost:3000`.

**Google** (Google Cloud project `ai-acedemy`; the OAuth screen is free and needs no billing):

1. console.cloud.google.com > project `ai-acedemy` > **Google Auth Platform** (APIs & Services > OAuth consent screen).
2. Branding: app name `AI Academy`, support email `sagebold99@gmail.com`; under Authorized domains add
   `svspqgjnfktwywpcgcta.supabase.co` (Supabase's own advice).
3. Audience: **External**. While it says "Testing", only the test users listed there can sign in (up to 100); add the
   people to invite, or press **Publish app** (with only email, profile and openid scopes Google asks for no review).
4. Clients > **Create client** > Web application, name `AI Academy prod`.
   Authorized JavaScript origins: `https://ai-academy-prod.vercel.app`.
   Authorized redirect URIs: the callback address above. Create, copy the Client ID and Client secret.
5. Supabase > ai-academy-prod > Authentication > **Sign In / Providers** > Google: switch on, paste both, Save.

**GitHub** (one callback per app, so production needs its own app):

1. github.com, signed in as `sagebold99-gif` > Settings > Developer settings > OAuth Apps > **New OAuth App**.
2. Name `AI Academy`, Homepage `https://ai-academy-prod.vercel.app`, Authorization callback URL: the callback above.
   Device Flow off. Register, copy the Client ID, **Generate a new client secret**, copy it (shown once).
3. Supabase > Sign In / Providers > **GitHub**: switch on, paste both, Save.

**LinkedIn** (needs a LinkedIn company Page to attach the app to):

1. linkedin.com/developers/apps > **Create app**, name `AI Academy`, pick (or first create) the AI Academy Page, logo.
2. Products: request **Sign In with LinkedIn using OpenID Connect**.
3. Auth tab: add the callback above under Authorized redirect URLs; check scopes `openid`, `profile`, `email`.
4. Copy Client ID and Primary Client Secret, then Supabase > Sign In / Providers > **LinkedIn (OIDC)** (not the old
   "LinkedIn"): switch on, paste, Save.

Check: https://ai-academy-prod.vercel.app/login shows the button; pressing it opens the provider's page with no
`redirect_uri` error; after sign-in you land on the dashboard.

## 4. AI news, videos and agents (content engine)

None of this runs on Vercel. Every job is a scheduled GitHub Actions workflow (free and unlimited while the repo is
public; a private repo gets 2,000 minutes a month, which the 15-minute schedules would use up), and it talks to the
production database directly. Vercel only shows the admin pages.

What `CONTENT_DATABASE_URL` alone switches on: news collection and ranking every 4 hours (`content-ingest`), the agent
team's runs and inbox (`ops-*`), and the Sunday planner. Each needs more for its later steps:

| Feature | Also needs |
|---|---|
| Summaries and scripts | variable `CONTENT_LLM_MODE` (`ollama` = free Llama on the runner, no account; or `api` with a free provider or the LLM hub once it works) |
| Videos | secrets `SUPABASE_URL`, `SUPABASE_SECRET_KEY` ([c2-video.md](content-engine/c2-video.md)); for the preview in Admin, `SUPABASE_SECRET_KEY` in the Vercel project too |
| Posting to Instagram, YouTube, LinkedIn | each platform's app and token ([branding-agents.md](content-engine/branding-agents.md), C3 guides). Every post still waits for an admin's approval |
| 8 AM digest email | an email sender; the notifications service has no host on Vercel free, so the email waits in the outbox |

Steps for the first part:

1. Supabase > ai-academy-prod > **SQL Editor**, with a new long password (letters and digits) that you make up:
   ```sql
   create role content_app login password '<new password>' in role content_service;
   ```
   (`content_service` already exists on prod; `content_app` does not yet.)
2. Build the connection string from the Session pooler string of step 1.1, changing the user and password:
   `postgresql://content_app.svspqgjnfktwywpcgcta:<new password>@aws-<n>-ap-south-1.pooler.supabase.com:5432/postgres`
3. GitHub secret `CONTENT_DATABASE_URL` = that string (same page as the backup secrets).
4. GitHub > Settings > Secrets and variables > Actions > **Variables**: `CONTENT_LLM_MODE` = `ollama`,
   `CONTENT_LLM_MODEL` = `llama3.2:3b`. (Switch to the LLM hub later; [llm-hub.md](llm-hub.md).)
5. Tell Claude. Claude runs content-ingest once and checks /admin/content and the run's counts.

## Log

- 2026-12-21: guide written. Checked on prod: billing settings are the defaults (name "AI Academy", no GSTIN, state or
  address, GST 18%), no orders; `content_service` exists, `content_app` doesn't; 8 news sources loaded;
  db-backup and content-ingest run on schedule and skip.
