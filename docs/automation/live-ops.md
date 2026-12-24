# Running the academy live: automation review and plan

- Asked for by Rishi on 2026-12-24 (IST): "review as architecture what more automation can be possible to run live
  academy, what services, plugins, skills etc. need to be connected, analyse, ultra plan, implementation and execute".
- Status: **review and plan**, written 2026-12-24. Wave A is built in the pull request that adds this page (section 5).
  Everything else starts only on Rishi's word, one item per pull request, as before.
- The rule does not change: **Rishi is the only human in the loop.** Anything that reaches a person outside the team,
  goes public or touches money still waits in the approval desk ([approval-desk.md](approval-desk.md)).
- Builds on [departments.md](departments.md) (26 agents), [clock-and-health.md](clock-and-health.md) (phase 0),
  [approval-desk.md](approval-desk.md) (phase 1) and the readiness run of the same day
  ([../testing/readiness-2026-12-24.md](../testing/readiness-2026-12-24.md)).

## 1. Where things stand (production, 2026-12-24, 8:30 PM IST)

Read from `ai-academy-prod` and the readiness run; nothing was changed to get these numbers.

| Area | State |
|---|---|
| Health checks | 10 of 10 green: clock, GitHub starts, private model route, help desk, tutor, email, news, agents, backup, restore |
| Clock | Cloudflare Worker ticking every 2 minutes; last tick 8:32 PM IST |
| Agents on (14) | orchestrator, auditor, dispatcher, quality-gate, support-desk, tutor, learner-success, course-assistant, scout, planner, writer, video-producer, publisher, analyst |
| Agents built but off (12) | admissions-advisor, assessment-designer, curriculum-reviewer, instructor-success, grading-assistant, designer, community, email-marketer, finance-clerk, compliance, reliability, trust-safety |
| Learning switches | tutor on with confident answers sent; quiet-learner and certificate emails **off** |
| Learners | 5 accounts, 1 enrollment, 0 cohort learners, 0 paid orders, 0 upcoming live classes |
| Stop switch | off |

So the machine runs; what is missing for a *live* academy is mostly (a) automations around live cohorts and selling,
(b) outside signals the team can't see yet (errors, uptime, search, analytics), and (c) Rishi's account steps that
switch on what is already built.

## 2. The operating loop as built

```mermaid
flowchart LR
  CLK[Cloudflare clock<br/>every 2 min] -->|signed tick| WEB[Website /api/ops/run]
  CLK -->|workflow_dispatch| GH[GitHub jobs<br/>email, news, posts, videos, backup]
  WEB --> DB[(Supabase prod<br/>ops, learn, notify, content)]
  GH --> DB
  DB -->|scanners: SQL every N min| TASKS[ops.tasks<br/>typed hand-offs]
  TASKS --> AG[26 agents in 7 departments<br/>LLM hub models]
  AG -->|outward drafts| DESK[Approval desk<br/>Admin > Approvals, Telegram]
  DESK -->|Rishi: yes / no / stop| DB
  DB -->|notify.outbox| MAIL[Email sender<br/>SMTP]
  DB -->|health_eval| ALERT[ntfy alert, daily digest]
```

What makes this sound: one clock outside the site, work claimed in Postgres so a double tick does nothing twice, every
outward act behind the desk, a stop switch, nightly backup with a restore drill, and a weekly read-only readiness run.

## 3. Gaps, by step of a learner's life

Owner: **C** = Claude builds it (code, PR, Rishi merges). **R** = needs Rishi's account, key, money or decision.
**Built** = on `main`, only needs switching on.

| Step | Runs today | Missing for a live academy | Next automation | Owner |
|---|---|---|---|---|
| Attract | News scout, writer, posts, videos, research shorts (all behind approval) | Social keys; search engines can't find the site; no traffic numbers | Sitemap (wave A); Search Console and Vercel Web Analytics after the domain; social keys switch on the publisher | C, then R |
| Convert | Course pages with two tiers, checkout, GST invoices, Cashfree adapter | Cashfree keys; no "book a call" for ₹1,50,000 courses; no lead follow-up | Admissions advisor (built, off); booking link on cohort pages; lead follow-up drafts (B3) | R keys, C build |
| Onboard | Welcome email, enrolment on payment, course suggestions (built, off) | Cohort onboarding: start date, what to prepare, calendar invite | Cohort welcome email when a cohort seat is bought (B1) | C |
| Teach live | Live classes with join window, cohort-only classes, recordings field | **No reminders**, no calendar invites, recordings turned into notes by hand | Reminders a day and an hour before (**wave A, built here**); calendar invites (B2); recording to notes and quiz (B4) | C |
| Learn | Tutor (on), course assistant, quizzes, exams, assignments, grading assistant (off) | Quiet-learner and certificate emails off; assignment due reminders | Switch on the two learner emails; due-date reminders (B1) | R switch, C build |
| Support | Help desk, dispatcher, quality gate, trust and safety (off), discussion, 1:1 requests | Support email on the domain doesn't reach the help desk | Forward `support@` into help tickets (B5) | R mailbox, C build |
| Certify and grow | Certificates, leaderboards, referrals ledger, newsletter agent (off) | Review requests, testimonial collection | Ask finishers for a review (B1) | C |
| Money and compliance | Finance clerk and compliance officer (off), auditor (on) | Nothing reconciles payments yet; no monthly GST export run | Switch on finance clerk and compliance; monthly export to a Google Sheet (B6) | R switch, C build |
| Run the platform | Clock, health checks, backups, readiness weekly, reliability (off) | No error tracking, no outside uptime monitor, no synthetic learner journey | Sentry (B7); uptime monitor; weekly signed-in journey check with a test learner (B8) | R accounts, C build |

## 4. What to connect

### 4.1 Platform services (the academy itself uses them)

| Service | Why | Cost | Status | Who |
|---|---|---|---|---|
| Domain `shipaiacademy.com` on Cloudflare DNS | Brand, email, sign-in apps, search | Bought | Bought 2026-12-24; nameservers to Cloudflare pending | R, then C adds records |
| Zoho Mail (`support@`) | Support and sender address | Free plan | Picked | R |
| Cashfree | Payments (sandbox first) | Per transaction | Adapter built, off | R keys, KYC |
| Sentry (Next.js) | Error tracking with alerts | Free developer plan | Not wired | R account and DSN; C wires it (B7) |
| Better Stack or UptimeRobot | Outside uptime check on `/api/health/clock` | Free plan | Not set | R |
| Telegram bot | Approvals on the phone | Free | Built, no token | R |
| Google Search Console | Indexing, search queries | Free | Needs domain and `ALLOW_INDEXING=true` at launch | R verifies (C adds the DNS record) |
| Vercel Web Analytics | Page views, top pages, referrers without cookies | Included on Hobby within its limit | Not on | C adds the component on R's word |
| Cloudflare Turnstile | Stops bot sign-ups and form spam before the help desk sees them | Free | Not used | C builds; R or C creates the site key in Cloudflare |
| Google Calendar (service account) or Zoom | Calendar invites with the class link (B2) | Free (Meet) | Not used | R decides Meet or Zoom |
| Paid host (Vercel Pro or other) | Selling is not allowed on Vercel Hobby | Paid | Before the first real payment | R |

Not recommended now: a separate CRM (HubSpot, Zoho CRM), Mailchimp or Klaviyo, Zoho Desk, Intercom, Datadog or
PagerDuty. The academy already has a help desk, newsletter, outbox, health checks and alerts; a second system would
split the data and the approvals. Revisit a CRM when there are more than about 50 open leads a month.

### 4.2 Claude Duet side (Claude works for Rishi with these)

| Connector or plugin | Connected | Use for the academy |
|---|---|---|
| GitHub | Yes | Every build, PR checks, readiness runs |
| Supabase | Yes | Read-only checks, migrations on Rishi's word |
| Vercel | Yes | Deploy status, runtime errors, environment variables on Rishi's word |
| Cloudflare | Yes | DNS records for the domain, Zoho, Search Console; the clock Worker |
| Gmail, Google Calendar | Yes | Reading recruiter and academy mail, drafting replies; class invites from the calendar (B2 alternative with no code) |
| Google Sheets, Drive | Yes | Monthly GST and payout exports for the CA (B6) |
| Claude in Chrome | Yes | Dashboard steps that have no API, with Rishi present |
| Canva (plugin) | Installed | Optional: course banners and carousel templates for the Designer |
| Fireflies or Zoom (plugins) | Installed | Optional: live class transcripts for B4, if classes run on Zoom |
| Google Analytics, Search Console skills (hireotto) | Installed | After launch: weekly SEO and traffic review |

### 4.3 Skills worth using (already installed)

| Skill | When |
|---|---|
| `small-business:speed-to-lead`, `lead-triage` | Once sign-ups and enquiries arrive: who to call first for a ₹1,50,000 course |
| `small-business:review-reputation` | Answering course reviews (drafts only) |
| `small-business:business-pulse` / `monday-brief` | Weekly numbers: sign-ups, enrolments, revenue, content reach |
| `marketing:email-sequence`, `campaign-plan`, `seo-audit` | Cohort launch emails and the launch campaign; an SEO audit once indexing is on |
| `engineering:incident-response`, `deploy-checklist` | When a health check fails or before switching on payments |
| `cloudflare:turnstile-spin`, `vercel:vercel-firewall`, `vercel:botid` | Bot and abuse protection (wave B) |
| `supabase:supabase-postgres-best-practices` | Index and advisor checks as data grows |

### 4.4 Claude Duet scheduled tasks (set from the main chat on Rishi's word)

| Scheduled task | What it does | When |
|---|---|---|
| Academy health watch | Reads `ops.health_checks`, Vercel runtime errors and failed GitHub jobs; messages Rishi only when something is wrong | Every 3 hours, 9 AM to 10 PM IST |
| Weekly academy pulse | Sign-ups, enrolments, orders, help tickets, tutor answers, content reach, with one suggestion | Mondays 9 AM IST |
| Cohort launch countdown | For each cohort start date: seats sold, classes scheduled, exams published, reminders on | Daily in the 2 weeks before a cohort starts |

## 5. Build plan

### Wave A: built in this pull request (no new account, nothing sends until switched on)

| # | What | How | Switch |
|---|---|---|---|
| A1 | **Live class reminders** | Scanner `live-reminders` (Learner success, every 10 minutes inside the clock tick, no runner) queues an email about a day before (20 to 26 hours) and about an hour before (30 to 75 minutes) each scheduled class, to enrolled learners; cohort-only classes go to cohort learners only. One email per learner, class time and kind; a moved class is reminded at its new time. The email links the course page and never carries the join link. Migration `20261226400000_live_class_reminders.sql`, template `live_session_reminder`, tests `supabase/tests/99_live_reminders_test.sql` | Admin > Learning: "Remind learners before live classes" (off by default), and Learner success on in Agent team (it is on) |
| A2 | **Sitemap** | `/sitemap.xml` lists the public pages, published courses and learning paths. It lists nothing while `ALLOW_INDEXING` is not `true`, the same switch robots.txt uses, so it never advertises the site early | `ALLOW_INDEXING=true` on launch day |
| A3 | This review | This page, with pointers from [../ARCHITECTURE.md](../ARCHITECTURE.md) and [../STATUS.md](../STATUS.md) | — |

### Wave B: Claude builds next, one PR each, on Rishi's word

| # | What | Needs from Rishi |
|---|---|---|
| B1 | Cohort and learner emails: cohort welcome on a cohort seat (start date, what to prepare), assignment due reminders 48 hours before, review request a week after finishing | Approve each template once (agent-team.md section 4) |
| B2 | Calendar invites for live classes: an `.ics` attachment in the reminder, or Google Calendar events through a service account | Pick: `.ics` only (no account) or Google Calendar |
| B3 | Lead follow-up: "Talk to us about the live cohort" on cohort pages creates a lead; the admissions advisor drafts a reply for the desk; a booking link | A booking page (Google Calendar appointment schedule or Zoho Bookings) |
| B4 | Recording to notes: when a class gets a recording link, the course assistant drafts a summary, chapters and 3 quiz questions as drafts | Where recordings live (YouTube unlisted, Drive or Zoom) |
| B5 | `support@` into the help desk: inbound mail becomes a help ticket, so the dispatcher, help desk and quality gate handle it like site tickets | Zoho Mail forwarding to an address on a subdomain (for example `help.shipaiacademy.com`) that Claude routes through Cloudflare Email Routing to the site; Zoho keeps the main domain's mail |
| B6 | Monthly finance pack: orders, invoices, credit notes and GST totals to a Google Sheet for the CA, prepared by the finance clerk | Switch on finance clerk; the Sheet's owner account |
| B7 | Sentry in the website and the clock Worker, with release tags from Vercel | Sentry account and DSN |
| B8 | Weekly signed-in journey check: a test learner signs in, opens a free lesson, takes a quiz, checks the certificate page; results go to the readiness report | A dedicated test learner on production |
| B9 | Turnstile on sign-up, newsletter, help and discussion forms | Turnstile site key (Claude can create it in Cloudflare on your word) |

### Wave C: Rishi's switches (already built, no code)

In this order, from the readiness report: Cashfree sandbox keys; cohort price and start date on each paid course;
`PROD_DATABASE_URL` for migrations; Telegram bot; quiet-learner and certificate emails on; then the off agents that
contact no one (assessment designer, curriculum reviewer, reliability, compliance, finance clerk, trust and safety);
social keys; domain, Zoho, Search Console; paid hosting before real money.

## 6. What stays with Rishi, always

Prices and coupons, refunds and payouts, publishing a course or exam, every public post, broadcast emails, new
accounts and keys, paid plans, and raising any agent's level on the approval desk. Wave A and B add no exception.

## 7. Files touched by wave A

| Piece | Path |
|---|---|
| Migration (setting, scanner, admin switch) | `supabase/migrations/20261226400000_live_class_reminders.sql` |
| Database tests | `supabase/tests/99_live_reminders_test.sql` |
| Email template and test | `services/notifications/src/templates.ts`, `services/notifications/tests/notifications.test.ts` |
| Admin switch | `apps/web/src/app/(app)/admin/learning/` |
| Sitemap | `apps/web/src/app/sitemap.ts` |
