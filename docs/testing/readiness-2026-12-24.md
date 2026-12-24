# Readiness run, 2026-12-24 (8:15 to 8:30 PM IST)

_Suite: [readiness-suite.md](readiness-suite.md). Read only: nothing was changed, signed in, paid, emailed or posted._

How it ran: the `readiness` workflow on PR #98 (GitHub run 51608522246) checked the live site, the LLM hub and the
GitHub jobs: **39 pass, 0 fail, 5 to do, 5 not checked**. The groups it could not reach yet (database, Vercel, sign-in
settings) were checked by Claude the same evening with the same queries, through the Supabase, Vercel and Supabase
log connectors.

## Working (no action)

| Area | What was checked |
|---|---|
| Website | all public pages 200, health endpoint, security headers (HSTS, CSP, nosniff, referrer), TLS 35 days left, dashboard and admin closed to visitors |
| Courses | 3 real courses published and their pages open; all 3 final exams published |
| Sign-in | email code sign-in works (test admin signed in by code at 8:10 PM IST), custom SMTP in use |
| Payments | business details saved (GSTIN, state 27, address); paid checkout open; checkout sends visitors to sign-in; Cashfree and Razorpay webhook addresses exist |
| LLM hub | dashboard answers; refuses calls without a key (401); private route answered at 3:10 PM IST; instant tutor on with auto answer; `TUTOR_HUB_URL` and `TUTOR_HUB_KEY` set in Vercel |
| Operations | all 10 health checks green: clock ticking, clock can start GitHub jobs, help desk, tutor, emails, news, agents, backup (2:52 PM IST), restore checked today |
| Agents | superadmin set, stop switch off, daily digest on (sent today), 14 of 26 agents on, none failing |
| Email | app email sender runs; 10 emails sent, none waiting, none gave up |
| Content | 142 AI news items, newest 6:47 PM IST, 7 sources on |
| Database | all 36 migrations applied on production |
| GitHub jobs | backup, keep-alive, email, news, posts, videos, agents, learning, digest, plan, security alerts: latest runs succeeded |

## What's left, in order

Owner: **R** = Rishi (accounts, keys, purchases, decisions). **C** = Claude (code, checks, settings through Claude's
connectors on Rishi's word).

### Before the private beta

| # | Step | Owner | Found | How |
|---|---|---|---|---|
| 1 | Hide the test course | R decides, C can do it on your word | `test-functional-course` is published on production | Instructor > course > Details > unpublish (it is not in the catalogue list, but its page is public) |
| 2 | Domain (buying on Namecheap) | R buys; C connects | site only on `ai-academy-prod.vercel.app` | After buying: point Namecheap's name servers at Cloudflare (free, so Claude can add records), then [../custom-domain.md](../custom-domain.md) section 2: add to Vercel, `NEXT_PUBLIC_SITE_URL`, Supabase Site URL and Redirect URLs. Then set the GitHub variable `READINESS_DOMAIN` so the suite checks DNS and HTTPS |
| 3 | Email on the domain (Zoho Mail free, your pick) | R | no domain yet | Zoho account, then MX, SPF, DKIM and DMARC records (Claude can add them in Cloudflare on your word); `support@` inbox |
| 4 | Business details on the policy pages | R | contact page shows no email or phone; none of the 6 variables set | Vercel > ai-academy-prod > Environment Variables: `LEGAL_NAME`, `LEGAL_ADDRESS`, `SUPPORT_EMAIL` (the domain address after step 3), `SUPPORT_PHONE`, `GRIEVANCE_OFFICER`, `JURISDICTION_CITY`; redeploy ([../policy-pages.md](../policy-pages.md)) |
| 5 | Cashfree sandbox keys | R | `CASHFREE_CLIENT_ID`, `CASHFREE_CLIENT_SECRET`, `CASHFREE_ENV` not in Vercel; 0 gateway events | [../cashfree.md](../cashfree.md); then C runs one sandbox payment with the test student |
| 6 | Live cohort price and start date | R | 0 of 2 paid courses have them | Instructor > course > Details > Live cohort ([../course-tiers.md](../course-tiers.md)) |
| 7 | Migrations through the workflow | R | `db-migrate-prod` stops: `PROD_DATABASE_URL` not set in the `production-database` environment (today's migrations were applied by hand) | GitHub > Settings > Environments > production-database > secret `PROD_DATABASE_URL` (Session pooler string) |
| 8 | Uptime monitor and error tracking | R makes the free accounts, C wires Sentry | no monitor or Sentry seen | Better Stack or UptimeRobot on `https://ai-academy-prod.vercel.app/api/health/clock`; a Sentry Next.js project (send Claude the DSN, it is not a secret) |
| 9 | Approvals on the phone | R | `TELEGRAM_BOT_TOKEN` not in Vercel; desk not linked | [../automation/approval-desk.md](../automation/approval-desk.md) section 5 |

### When you want the rest switched on

| # | Step | Owner | Found | How |
|---|---|---|---|---|
| 10 | Choose which agents run | R | 12 off: assessment-designer, curriculum-reviewer, admissions-advisor, instructor-success, grading-assistant, designer, community, email-marketer, finance-clerk, compliance, reliability, trust-safety | Admin > Agent team. Start with those that contact no one |
| 11 | Planner and Analyst have never finished a run | C | both on, no successful run recorded (`ops-plan` itself succeeded 4 days ago) | Claude checks why, separately |
| 12 | Social posting keys | R | LinkedIn, Instagram, YouTube all off | GitHub secrets `LINKEDIN_ACCESS_TOKEN`, `LINKEDIN_AUTHOR_URN`, `IG_ACCESS_TOKEN`, `IG_USER_ID`, `YT_CLIENT_ID`, `YT_CLIENT_SECRET`, `YT_REFRESH_TOKEN`, then Admin > Content. Every post still waits for your approval |
| 13 | Google, GitHub, LinkedIn sign-in | R | last known off (not checked today) | [../social-sign-in.md](../social-sign-in.md); use the domain from step 2 as the app homepage |
| 14 | Test database migrations | R, optional | `DEV_DATABASE_URL` not set | [../RELEASE-PLAN.md](../RELEASE-PLAN.md) M1 1.2 |
| 15 | Let the weekly run check everything | R, optional | database, Vercel, sign-in settings showed "not checked" in GitHub | [readiness-suite.md](readiness-suite.md) section 3: read-only login, `SUPABASE_ACCESS_TOKEN`, `VERCEL_TOKEN`, two variables |

### Before taking real money (not needed while private)

| # | Step | Owner | Found | How |
|---|---|---|---|---|
| 16 | Cashfree KYC and production keys | R | sandbox not set up yet | Cashfree dashboard, after steps 2 to 5 |
| 17 | A host that allows selling | R | Vercel Hobby is for non-commercial use | Vercel Pro, or another host, before the first real payment |
| 18 | Open the site to search engines | R on launch day; sitemap added 2026-12-24 ([../automation/live-ops.md](../automation/live-ops.md) A2), empty until indexing is on | robots.txt closes the site (right while private); `/sitemap.xml` is 404 | Vercel `ALLOW_INDEXING=true` |

## Other findings

- `/admin/week` failed once at 5:24 PM IST ("Failed to load the week review"); the fix for that page went live later
  the same evening. Nothing since then in Vercel's error list.
- The [TEST] accounts and the help ticket from the Dec 22 functional test are still on production (step 1 covers the
  course; the rest is your call).
