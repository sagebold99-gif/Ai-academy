# App email sender (bug B19)

The app queues its emails in the database (`notify.outbox`): welcome emails, help-desk answers, invoices, learner
reminders and the 8 AM admin digest. On Vercel's free plan nothing ran the notifications service, so they waited
forever. Now a GitHub job, [`.github/workflows/notify-email.yml`](../.github/workflows/notify-email.yml), runs the
service in drain mode: it sends what is due through SMTP, then exits. GitHub starts it only every few hours in practice;
the clock starts it within about 5 minutes of an email being queued ([automation/clock-and-health.md](automation/clock-and-health.md)). It is free on a public repo.

Sign-in emails are separate: Supabase sends those itself through the SMTP settings in
[sign-in-email.md](sign-in-email.md).

## What it does

- Sends each queued email once. The outbox key makes a repeat a no-op, and failures retry with backoff (up to 8
  tries). A refused address is marked dead at once.
- Skips emails older than 72 hours (`EMAIL_MAX_AGE_HOURS`) and marks them "Not sent: older than ..." instead,
  so a stale reminder never goes out days late.
- Refuses to run without a real sender, so nothing is marked sent without going out.
- Logs counts only (sent, failed, expired). The repo is public, and so are its Actions logs.

## Setup (Rishi, about 10 minutes)

1. **Database login.** Supabase > ai-academy-prod > SQL Editor, with a new strong password:
   ```sql
   create role notify_app login password '<new password>' in role notifications_service;
   ```
   `notifications_service` already exists. It can only read, claim and update rows in `notify.outbox`.
2. **Connection string.** Take the Session pooler string (as in [prod-setup.md](prod-setup.md) section 4) and change
   the user and password:
   `postgresql://notify_app.svspqgjnfktwywpcgcta:<new password>@aws-<n>-ap-south-1.pooler.supabase.com:5432/postgres`
3. **Gmail app password.** In the sagebold99 Google account: Security > App passwords. Create one named
   "AI Academy app mail" (or reuse the one in Supabase's SMTP settings).
4. **GitHub secrets** (repo > Settings > Secrets and variables > Actions > Secrets):
   - `NOTIFY_DATABASE_URL`: the string from step 2
   - `SMTP_USER`: `sagebold99@gmail.com`
   - `SMTP_PASS`: the app password from step 3
5. **GitHub variables** (same page, Variables tab):
   - `EMAIL_FROM`: `AI Academy <sagebold99@gmail.com>` (Gmail sends only as the signed-in address)
   - `ACADEMY_SITE_URL`: `https://ai-academy-prod.vercel.app` (likely already set)
   - Optional: `SMTP_HOST` (default `smtp.gmail.com`), `SMTP_PORT` (default `465`), `EMAIL_MAX_AGE_HOURS` (default `72`)
6. **Test it.** Actions > notify-email > Run workflow. The "Send due emails" step ends with a line like
   `{"msg":"drain done","sender":"smtp","sent":3,"failed":0,"expired":2}`.

Emails already in the queue go out on the first run if they are under 72 hours old. These include mails to the
`[TEST]` accounts (`rushipanchal2+aa-...@gmail.com`, which land in Rishi's own inbox) and the admin digest.

## Limits on free plans

- Gmail: about 500 emails a day per account, shared with Supabase's sign-in emails if they use the same account.
  That is enough for a 500-student cohort's normal mail, but not for a mail-out to everyone at once.
- GitHub scheduled jobs can start several minutes late, so an email can take 10 to 20 minutes to arrive.
- GitHub turns off scheduled jobs in a public repo after 60 days with no commits. A commit, or re-enabling the job
  under Actions, starts it again.

## Now: the domain and Resend (2026-12-24)

shipaiacademy.com is verified in Resend ([custom-domain.md](custom-domain.md)). Rishi added the GitHub secret
`RESEND_API_KEY` and set the variable `EMAIL_FROM` to `AI Academy <noreply@shipaiacademy.com>`, so the job sends
through Resend's API (the log line says `"sender":"resend"`). Resend free: 100 emails a day, 3,000 a month, shared
with sign-in codes. The other way to use Resend is SMTP: set `SMTP_HOST=smtp.resend.com`, `SMTP_USER=resend` and `SMTP_PASS` = a Resend
API key, or add the secret `RESEND_API_KEY` to the job, which then uses Resend's API instead of SMTP.
