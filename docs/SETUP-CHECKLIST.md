# Setup checklist: everything still to switch on, in order

_Written 2026-12-22, 1:45 PM IST (08:15 UTC) for Rishi's ask: "suggest a domain name to buy, and new tasks for all
remaining setup". This is the one place to work from. Every "state today" below was checked at its source at that
time: the `ai-academy-prod` database and auth logs, the GitHub Actions runs on `main`, the Vercel project
`ai-academy-prod` and the Cloudflare account. Tick items here as they are done (the same way as
[NEXT-STEPS.md](NEXT-STEPS.md) and [RELEASE-PLAN.md](RELEASE-PLAN.md))._

Owner: **R** = Rishi (accounts, passwords, purchases, decisions, content). **C** = Claude (code, docs, checks, and
settings that Claude's connectors can change, on Rishi's word).

Rules that still hold: everything is under the sagebold99 account; the project is private and non-commercial; Vercel
Hobby (free) only. Passwords, app passwords and client secrets are typed by Rishi straight into Supabase, GitHub or
Vercel, never into a chat or this repo.

> **Update 2026-12-24, 8:30 PM IST:** the readiness suite ([testing/readiness-suite.md](testing/readiness-suite.md)) now
> checks these items at their source. Its latest results and the ordered list of what's left are in
> [testing/readiness-2026-12-24.md](testing/readiness-2026-12-24.md), which supersedes the "State today" column below.
> Done since Dec 22: A1 (custom SMTP), B1 (backups and restore), C1 (exams published), C2 (superadmin), C5, E1 and E2
> (agents and news run), G1 (business details), G2 (policy pages live; their business details still unset).

## Already done (no action)

| Item | Checked |
|---|---|
| Production runs the newest `main` (`cc00bf6`, PR #63) | Vercel production deployment |
| All 20 migrations applied on both `ai-academy-prod` and `ai-academy-dev` (agent team v2 included) | `supabase_migrations.schema_migrations` on both |
| Supabase Site URL: sign-in links land on the production site, not `localhost` | auth logs: links open `/auth/link` on prod |
| `sagebold99@gmail.com` is admin on production | `user_roles` |
| 3 courses published, one learning path | `courses`, `learning_paths` |
| Cloudflare account is sagebold99's (`Sagebold99@gmail.com's Account`), with the two LLM hub gateways `llm-hub` and `llm-hub-private` | Cloudflare API |

## A. Sign-in for everyone (do first, about 15 minutes)

| # | Step | Owner | State today | How |
|---|---|---|---|---|
| A1 | **Custom SMTP sender** in Supabase (Gmail, free, no domain needed) | R | **Not set**: the 08:00 UTC sign-in email still came from `noreply@mail.app.supabase.io`, Supabase's test sender, which only reaches the Supabase team and sends 2 emails an hour | [sign-in-email.md](sign-in-email.md) step 1: sagebold99 Google account > Security > 2-Step Verification on > App passwords > create one. Supabase > ai-academy-prod > Authentication > Emails > SMTP Settings > Enable custom SMTP: sender `sagebold99@gmail.com`, name `AI Academy`, host `smtp.gmail.com`, port `587`, username `sagebold99@gmail.com`, password = the app password. Save |
| A2 | **Email template with the 6-digit code** (Magic Link and Confirm signup) | R | Email has a link only (Rishi saw this) | Only editable after A1. Authentication > Emails > Templates > Magic Link, then Confirm signup: subject `Your AI Academy sign-in code`, body = `supabase/templates/magic_link.html` (also in [sign-in-email.md](sign-in-email.md) step 2) |
| A3 | Raise the email rate limit | R | 2 an hour | Authentication > Rate Limits > emails sent per hour: `30` |
| A4 | Check sign-in by link on a phone and by code | C | waits on A1 to A3 | Claude signs in with the test accounts and reports |

## B. Safety

| # | Step | Owner | State today | How |
|---|---|---|---|---|
| B1 | **Nightly backups**: secrets `BACKUP_DATABASE_URL` and `BACKUP_PASSPHRASE` | R, then C | **Not set**: the 02:19 UTC run skipped at "Skip when backups are not configured" | [prod-setup.md](prod-setup.md) section 1. Then Claude runs db-backup once and checks the file |
| B2 | Supabase organization owned by sagebold99 | R | Supabase login is still `rushipanchal2`'s | [accounts.md](accounts.md) step 1: Team > Invite the owner email as Owner, accept as sagebold99 |
| B3 | Two-step sign-in on GitHub, Supabase, Vercel, Cloudflare, Google | R | not checked (Claude can't see it) | Each site's security settings |

## C. Courses and the agent team (in the app, as `sagebold99@gmail.com`)

| # | Step | Owner | State today | How |
|---|---|---|---|---|
| C1 | **Publish the 3 final exams** | R | All 3 are drafts | Instructor > each course > Exams > read, edit, Publish |
| C2 | **Become the agent team's superadmin** | R | Nobody is (`superadmin_id` empty) | Admin > Agent team > **Make me the superadmin** |
| C3 | Write a few help notes for the Help desk | R | 0 notes | Admin > Agent memory > Student success: how to sign in, video problems, how payments work, who to contact |
| C4 | Decide which agents may run | R | 25 of 26 agents show as on; none run yet because their GitHub jobs skip without `CONTENT_DATABASE_URL` (E1). Once E1 is set, the built ones start. Nothing reaches a person without your approval | Admin > Agent team: switch off any you don't want before E1 |
| C5 | Admin > Users page fails to load | C | Bug found by the production test running now (ambiguous `user_roles` join); fixed in PR #69, live since Dec 22, 5:12 PM IST | Apply its database change on production (db-migrate-prod) |

## D. Domain and email from the academy's own address

Pick in [custom-domain.md](custom-domain.md) section 1. Recommended: `shipaiacademy.com` on Cloudflare,
USD 11.17 a year to buy and to renew.

| # | Step | Owner | State today | How |
|---|---|---|---|---|
| D1 | **Buy the domain** | R (Claude buys only on Rishi's yes) | Not bought. Cloudflare account has no zones | Cloudflare dashboard (sagebold99) > Domain Registration > Register Domains > search the name > Purchase. Card on the Cloudflare account |
| D2 | Connect it to the Vercel project | C on Rishi's word | n/a | [custom-domain.md](custom-domain.md) section 2: domain added to `ai-academy-prod`, the records Vercel asks for added in Cloudflare DNS (grey cloud, DNS only), `www` redirected to the main name |
| D3 | Point the app at it | C (Vercel), R (Supabase) | n/a | Vercel variable `NEXT_PUBLIC_SITE_URL` = `https://<domain>` and redeploy; Supabase > Authentication > URL Configuration: Site URL `https://<domain>`, keep `https://ai-academy-prod.vercel.app/**` in Redirect URLs and add `https://<domain>/**` |
| D4 | Support inbox `support@<domain>` forwarded to Gmail | R | n/a | Cloudflare > the domain > Email > Email Routing (free): add `support@` → the sagebold99 Gmail |
| D5 | Resend account and verified domain; sign-in emails switch from Gmail to Resend | R | No Resend account | Sign up at resend.com with sagebold99 (free: 100 emails a day, 3,000 a month, 3 domains). Add the domain, then add its DNS records in Cloudflare (Claude can on Rishi's word). In Supabase SMTP: host `smtp.resend.com`, port `465`, username `resend`, password = a Resend API key, sender `noreply@<domain>` |
| D6 | App emails (welcome, reminders, help answers, 8 AM digest) | R | Sender job built (`notify-email`, every 10 minutes); needs its login and secrets | Follow [email-sender.md](email-sender.md): `notify_app` login, secrets `NOTIFY_DATABASE_URL`, `SMTP_USER`, `SMTP_PASS`, variable `EMAIL_FROM`. Works with Gmail now; Resend after D5 |

## E. AI news, the agent team's jobs and the LLM hub (GitHub settings)

All on https://github.com/sagebold99-gif/Ai-academy/settings/secrets/actions, signed in as `sagebold99-gif`.

| # | Step | Owner | State today | How |
|---|---|---|---|---|
| E1 | **Content database login** and secret `CONTENT_DATABASE_URL` | R | **Not set**: content-ingest, ops-learning and content-video all skip at "Check setup"; role `content_app` does not exist on prod | [prod-setup.md](prod-setup.md) section 4, steps 1 to 3 |
| E2 | **LLM hub settings**: variables `CONTENT_LLM_MODE`=`api`, `CONTENT_LLM_BASE_URL`, `CONTENT_LLM_MODEL`=`hub-json`, `CONTENT_LLM_PRIVATE_GATEWAY`=`llm-hub-private`, `ACADEMY_SITE_URL`=`https://ai-academy-prod.vercel.app` (the domain after D3); secret `CONTENT_LLM_API_KEY` | R | Not set (Claude can't read Actions settings; every AI job skips) | [automation/v2-runtime.md](automation/v2-runtime.md) section 5 step 5, and [llm-hub.md](llm-hub.md) for the gateway address or the dashboard app key |
| E3 | First runs checked | C | waits on E1, E2 | Claude runs content-ingest and ops-agents once and reads Admin > Content, Inbox and Approvals |
| E4 | `DEV_DATABASE_URL` for the test database | R, optional | Not set (db-migrate-dev skips). The test database is in step today, and the test site is paused | [RELEASE-PLAN.md](RELEASE-PLAN.md) M1 1.2 |
| E5 | Videos, YouTube Shorts, Instagram | R | Off (`youtube_enabled`, `instagram_enabled` false) | After E1: NEXT-STEPS section 5 row 7. Every post waits for your approval |

### The operations clock (phase 0, 2026-12-24)

Six steps, in order, in [automation/clock-and-health.md](automation/clock-and-health.md) section 4 (R, with C checking each).

### Approvals on the phone (phase 1, 2026-12-24)

Four steps, in order, in [automation/approval-desk.md](automation/approval-desk.md) section 5 (R, with C checking each).

## F. Google, GitHub and LinkedIn sign-in

| # | Step | Owner | State today | How |
|---|---|---|---|---|
| F1 | Google OAuth client in project `ai-acedemy` | R | Off | [prod-setup.md](prod-setup.md) section 3 |
| F2 | GitHub OAuth app under `sagebold99-gif` | R | Off | same |
| F3 | LinkedIn app (needs a LinkedIn company Page; still undecided: personal profile or academy Page) | R decides | Off | same |
| F4 | Each button checked | C | waits | |

Use the domain (D3) as the homepage and origin if it is bought first. The Supabase callback address stays the same.

## G. Before anyone pays (not needed while everything is private)

| # | Step | Owner | State today | How |
|---|---|---|---|---|
| G1 | **Business details**: seller name, GST registered or not, GSTIN, state, address, support contact | R | Billing has "AI Academy", no GSTIN, state or address, GST 18%. Paid checkout closes until the GSTIN and state are saved (B12); 1 older order exists | Admin > Billing ([prod-setup.md](prod-setup.md) section 2). Saving the GSTIN and state opens paid checkout |
| G2 | Terms, privacy, refund and contact pages, linked in the footer and at checkout | C drafted (2026-12-24, branch `feat/policy-pages`), R reviews and fills the business details in Vercel | Drafted, waiting for review | [policy-pages.md](policy-pages.md). Needed for Cashfree activation |
| G3 | Error monitoring (Sentry) and an uptime check | R makes the free accounts, C wires them | Not set | Sentry: a project for Next.js, give Claude the DSN (not a secret). Uptime: Better Stack or UptimeRobot free on `/api/health` |
| G4 | Cashfree keys (Rishi's pick, 2026-12-23): sandbox first, production after KYC | R | Not created. Adapter built (branch `feat/cashfree-payments`) | [cashfree.md](cashfree.md). Live payments also need KYC, the G2 policy pages, the G1 GSTIN and a host that allows commercial use (Vercel Hobby does not). Razorpay stays as a test-only fallback ([razorpay-test-mode.md](razorpay-test-mode.md)) |

## Log

- 2026-12-22, 1:45 PM IST: checklist written; every state above checked at its source. Domain availability and
  prices checked on Cloudflare's registrar and Vercel Domains.
- 2026-12-24, 8:30 PM IST: readiness suite added (PR #98) and run; see testing/readiness-2026-12-24.md.
