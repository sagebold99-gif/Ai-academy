# Production test and the plan from here

_Written 2026-12-22, 1:00 AM IST (2026-12-21 19:30 UTC) for Rishi's ask: "test the production site, plan further
improvement, remaining features like AI Shorts and all, and update in docs". Production is
https://ai-academy-prod.vercel.app (Vercel Hobby project `ai-academy-prod`, database `ai-academy-prod`, `main` at
`99b4d9c`). Keep this page current: tick items as they are done, the same way as [STATUS.md](STATUS.md) and
[RELEASE-PLAN.md](RELEASE-PLAN.md)._

Owner column: **R** = Rishi (accounts, settings, merges, decisions, content), **C** = Claude (code, docs, checks).

## 1. Test result in one line

The live site works: no crashes, no runtime errors in the last 7 days, every public page loads, signed-in pages
send visitors to sign-in, and all 242 automated tests pass. Four small bugs are fixed in PR #51. The bigger gaps are
thin content (no exams or live classes; certificates rest only on lesson quizzes that learners can retake) and setup
steps that only Rishi can do.

## 2. What was tested (2026-12-21, signed out, no accounts or orders made)

| Check | Result |
|---|---|
| `/api/health` | `{"ok":true}` |
| Home, `/courses`, `/paths/applied-llm-engineering`, each course page | Load; all 3 courses published; prices show (Intro free, RAG and Agentic ₹1,50,000 + GST) |
| `/news` | Loads; "No news yet" (content engine off) |
| `/certificates/<bad code>` | Clear "We couldn't find that certificate" message |
| Unknown course, unknown page | 404 page |
| `/admin`, `/learn/...`, `/dashboard` while signed out | Redirect to `/login?next=...` |
| `/login` | Email-link form only (Google, GitHub and LinkedIn are off, so their buttons are hidden, as designed) |
| Vercel runtime errors, last 7 days | None. Runtime logs, last 50 minutes: none (Hobby keeps 1 hour) |
| Vercel variables (production) | Supabase URL, publishable key and `NEXT_PUBLIC_SITE_URL=https://ai-academy-prod.vercel.app` are set correctly. So the sign-in link that went to `localhost:3000` comes from Supabase's Auth URL settings, not the app |
| Database `ai-academy-prod` | 3 courses published, 0 enrollments, 0 exams, 0 live sessions, 0 assignments; quiz questions 21 / 24 / 28. Billing settings: name "AI Academy", no GSTIN, state or address, GST 18% |
| Supabase security advisors | No errors. Every `admin_*` function checks the admin role inside (`admin_require`), checked by hand. Minor: anyone can call `is_staff(uuid)` to ask whether an id is staff. Leaked-password check is off (no passwords are used, so low risk) |
| `pnpm test`, `pnpm typecheck`, `pnpm lint`, `next build` | 242 tests pass (web 92, content 97, shared 41, notifications 12); clean |

Not tested: anything after sign-in (lesson player, quizzes, exams, certificates, leaderboards, referrals, checkout,
admin pages), because that needs an account and the brief was to make none. Those flows have unit and database
tests in the repo; Rishi's click-through (step R3 below) covers them on production.

## 3. Bugs found

| # | Bug | Fix |
|---|---|---|
| B1 | Home page shows the internal label "(Phase 5)" on the certificates card | PR #51 |
| B2 | Home page button "Start the free path" opens a path whose second course costs ₹1,50,000 + GST | PR #51: "Start the free course", opens Intro to LLM Engineering |
| B3 | Course page says "Google or email code. No password." but Google sign-in is off and sign-in is by email link | PR #51: "Sign in with an email link. No password." |
| B4 | `/robots.txt` is a 404, so search engines may index the site while it is invite-only | PR #51: robots.txt keeps crawlers out until `ALLOW_INDEXING=true` is set in Vercel at launch (then redeploy) |

PR #51 goes live only after it is merged and the new `main` build is promoted in Vercel.

## 4. Gaps that matter more than the bugs

| # | Gap | Why it matters | Who |
|---|---|---|---|
| G1 | **No exams on any course** | With no published exam, a certificate needs only every lesson finished and a 60% quiz average, and quizzes can be retaken until passed, so the certificate proves little | **Drafted 2026-12-22 (PR #53):** one final exam per course, 20 questions, 15 per attempt, 70% to pass. They are in `ai-academy-prod` as drafts; R reads them in Instructor > course > Exams and publishes each |
| G2 | **No live sessions or assignments** | Home page says "Live on weekends" and "New cohort" | R adds sessions in the course builder, or C changes the copy on Rishi's word |
| G3 | **Paid checkout is open with 18% GST and no GSTIN** | Any signed-in person can place a ₹1,77,000 order, and an invoice would charge GST without a GST registration. Rishi chose to publish the paid courses with checkout | R: fill Admin > Billing (or GST rate 0 if not registered), see [prod-setup.md](prod-setup.md) section 2 (PR #50) |
| G4 | **Sign-in links go to `localhost:3000`** | Nobody can sign in by email on production | R: Supabase > ai-academy-prod > Authentication > URL Configuration (prod-setup.md, section 3, step 0) |
| G5 | **The free database pauses after about a week with little use** | Supabase pauses Free projects with low activity over 7 days (it emails a warning first; resume from the dashboard). With no users yet, production can go to sleep | Built 2026-12-22: daily `db-keepalive` workflow opens the live course list (PR #55); live once R merges it |
| G6 | **Agentic System Design is in no learning path and has no exam** | Learners can't reach it from the path page | R decides the path; C adds it |
| G7 | **The repo is public** | Rishi wants everything private. Making it private limits GitHub Actions to 2,000 free minutes a month, and the content engine's 15-minute and 4-hourly jobs plus video renders would use that up | R decides; C can slow the schedules first |

## 5. What is still off, and what each needs

In the order to do them. Most of Rishi's steps are written out click by click in [prod-setup.md](prod-setup.md)
(arrives with PR #50).

| Order | Feature | State | What Rishi does | Then Claude |
|---|---|---|---|---|
| 1 | Email sign-in on production | Works for Supabase team members only (built-in sender) | Custom SMTP sender + email template with the code, see [sign-in-email.md](sign-in-email.md); optionally sign-ups off for invite-only | Checks a link opened on a phone and a code both sign in |
| 2 | Nightly backups | Off | GitHub secrets `BACKUP_DATABASE_URL`, `BACKUP_PASSPHRASE` | Runs `db-backup` once, checks the file |
| 3 | Invoices | Defaults only (G3) | Admin > Billing: business name, GSTIN or GST 0, state, address | Checks the order preview and invoice |
| 4 | Exams and certificates | Final exams drafted (G1, PR #53) | Read each exam in Instructor > course > Exams, edit anything, then publish it | Done: drafts loaded into `ai-academy-prod` |
| 5 | Google, GitHub, LinkedIn sign-in | Off | 3 OAuth apps + switch each on in Supabase (prod-setup.md section 3) | Checks each button |
| 6 | AI news and the agent team (C1, S1, S2, S4: news summaries, inbox, weekly plan, course assistant, tutor) | Off | `content_app` login + secret `CONTENT_DATABASE_URL` (prod-setup.md section 4); then the LLM hub settings in [llm-hub.md](llm-hub.md) (4 variables + secret `CONTENT_LLM_API_KEY`, the academy's Cloudflare token; the client speaks the Cloudflare gateway since PR #55); then the switches in Admin > Learning (tutor) and Admin > Content (news page) | Runs `content-ingest` and `ops-learning`, checks Admin > Content and Inbox, asks one tutor question |
| 7 | **AI Shorts and Reels (C2 videos, C3 YouTube, Instagram)** | Code merged, off | After step 6: secrets `SUPABASE_URL`, `SUPABASE_SECRET_KEY`; for YouTube a Google OAuth client in project `ai-acedemy` and connecting the channel in Admin > Content > Videos ([c3-youtube.md](content-engine/c3-youtube.md)); for Instagram a professional account + Meta app + token ([branding-agents.md](content-engine/branding-agents.md)). Choose: existing Shorts channel or a new one; voice; posting times | Makes the first video by hand, checks the render, then Rishi approves the first post. Every post waits for Rishi's approval |
| 8 | LinkedIn and Instagram brand posts (CB) | Off | LinkedIn: personal profile or academy page (still open); the app and token | First post as a draft for approval |
| 9 | App emails (welcome, reminders, 8 AM digest) | Off: the email sender has no host on Vercel free | A domain + Resend free account | Moves sending into a Vercel function or GitHub job so no extra host is needed |
| 10 | Agent team S3 (comment replies, email list, newsletter) | Not built | Instagram comments permission; Resend from step 9 | Builds S3 on Rishi's word |
| 11 | Agent team S5 (sales and finance clerk, weekly health check) | Not built | Nothing to set up; say when | Builds S5 on Rishi's word |
| 12 | Online payments (Razorpay) | Test adapter only, off | Business details, KYC, live keys, and a host that allows commercial use (Vercel Hobby doesn't) | Live-mode switch and webhook |
| 13 | Agent team S6 (workers off GitHub Actions, auto-approve) | Not built | Needs a paid or always-on host | Later |

## 6. Improvements Claude suggests (no new accounts, no cost)

| # | Improvement | Size |
|---|---|---|
| I1 | ~~Daily keep-alive job so the free database doesn't pause (G5)~~ Built 2026-12-22, PR #55 | Small |
| I2 | ~~Exam drafts for all three courses (G1)~~ Done 2026-12-22, PR #53 | Medium |
| I3 | Honest home page copy until live classes and cohorts exist (G2) | Small |
| I4 | Add Agentic System Design to a learning path, or a second path "Agents in production" (G6) | Small |
| I5 | Uptime check on `/api/health` with a free monitor, plus a weekly health report in Admin (start of S5) | Small |
| I6 | ~~Send app emails without a separate host~~ Done: GitHub job `notify-email` drains the outbox through SMTP ([email-sender.md](email-sender.md)) | Medium |
| I7 | Policy pages (terms, privacy, refunds) once the business details exist; footer links | Small |
| I8 | Revoke `anon` access to `is_staff(uuid)`; turn on the leaked-password check | Small |
| I9 | `sitemap.xml` when indexing is turned on at launch | Small |

## 7. Log

- 2026-12-22, 1:45 PM IST: every open setup step is now in one ordered list, each checked against production:
  [SETUP-CHECKLIST.md](SETUP-CHECKLIST.md). Domain shortlist and prices: [custom-domain.md](custom-domain.md)
  (recommended `shipaiacademy.com` on Cloudflare, USD 11.17 a year). Still not set today: custom SMTP (sign-in emails
  still come from Supabase's test sender), backup secrets, `CONTENT_DATABASE_URL`, LLM hub settings, superadmin;
  exams still drafts.

- 2026-12-22, 2:15 AM IST: on Rishi's ask to switch on everything already built: every AI and agent job runs in
  GitHub Actions and waits on `CONTENT_DATABASE_URL`; the model client now calls the Cloudflare LLM hub, and a daily
  keep-alive guards the free database (PR #55). All switches on production are still off (checked in the database).

- 2026-12-22, 1:00 AM IST: production test done, bugs B1 to B4 fixed in PR #51, this plan written.
- 2026-12-22, 1:15 AM IST: correction: certificates *can* be earned today (lessons + 60% quiz average); with no
  published exam the exam rule doesn't apply. Final exams drafted on Rishi's ask ("Draft the exams"), PR #53, and
  loaded into `ai-academy-prod` as drafts.

- 2026-12-22: sign-in failures traced in Supabase's auth logs: PKCE links failed when opened in another browser or
  on a phone, emails had no code, and the built-in sender only reaches the Supabase team. Links now work on any
  device (`/auth/link`); SMTP and template steps are in [sign-in-email.md](sign-in-email.md).

- 2026-12-22, 12:30 PM IST: check after Rishi merged #59, #60, #61 and #62. Production
  (https://ai-academy-prod.vercel.app) still serves the build of #57 (`c1abf67`, sign-in links on any device). Six newer
  `main` builds are ready and wait to be promoted; the newest, `572cdd9` (#62), carries all of them: the agent team v2
  (#58), the hourly email limit message (#60), the AI Systems Architecture draft (#61), pinned actions (#59) and the
  LLM hub app key (#62). Only docs PR #49 is still open. Vercel's error log showed one bug for signed-in visitors:
  "Next.js encountered the unstable value `Date.now()` while prerendering" on /dashboard, /admin, /paths/[slug],
  /checkout/[slug] and more, because supabase-js reads the clock while loading the session during a runtime
  prefetch. Fixed by `await connection()` in `lib/supabase/server.ts` (PR `fix/session-read-at-request-time`);
  live once merged and promoted.

- 2026-12-22, 4:00 PM IST: full signed-in functional test on production with three `[TEST]` accounts (student,
  instructor, admin), on Rishi's ask. Plan and case-by-case results:
  [testing/prod-functional-test-plan.md](testing/prod-functional-test-plan.md) and
  [testing/prod-functional-test-results.md](testing/prod-functional-test-results.md). Two critical bugs: "Make me the
  superadmin" and eight other admin saves fail (Supabase blocks an UPDATE with no WHERE), and Admin > Users & roles
  crashes. Nothing fixed yet; Rishi picks what to build from the bugs and enhancements lists. Security findings and the
  plan for agents and a 500-student cohort are in Rishi's private plan document, not in this public repo.

- 2026-12-22, 5:30 PM IST: Rishi picked the "Fix first" list. First fix (PR #69): B10, every function that
  updated a one-row settings table now says `where id`, so Supabase's safeupdate guard lets it through (17 functions,
  migration `20261224150000_fix_update_without_where.sql`, which sorts after the research migration already on prod).
  A new database test fails the build if any function updates or deletes without a WHERE. B2, Admin > Users & roles
  names which link to `user_roles` it follows. The migration was applied to the prod database at 5:20 PM IST on
  Rishi's "Apply the fix to prod" (all 17 functions checked; none left with a bare UPDATE); the dev database still
  needs it.
- 2026-12-22, 6:00 PM IST: second fix from the "Fix first" list, B11 (branch `feat/help-queue`). New page Admin > Help
  requests: admins read every help ticket with who sent it, answer it (the answer shows on the person's Help page and
  an email is queued) or close it. Open requests show in the Inbox. Answering or closing cancels queued agent work on
  that ticket, and an agent reply that waited for approval can no longer overwrite a person's answer. The Help page
  now tells learners a person answers them. Its migration was applied to the prod database at 5:25 PM IST on Rishi's
  "Apply to prod" (one test ticket now shows in the Inbox); the email itself goes out once the email sender (B19) is
  set up.
- 2026-12-22, 6:30 PM IST: third fix from the "Fix first" list, B19 (branch `feat/email-sender`). A GitHub job,
  `notify-email`, runs the notifications service in drain mode every 10 minutes and sends the app's queued emails
  through SMTP (Gmail now, Resend once a domain exists). It skips emails older than 72 hours and logs counts only.
  Setup is Rishi's: one database login and three secrets, in [email-sender.md](email-sender.md).
- 2026-12-22, 7:00 PM IST: fourth fix from the "Fix first" list, B9, B3 and B21 (branch `fix/phone-menu-and-forms`).
  The public header gets a menu button on phones. A shared hook, `useActionForm`, snapshots a form when it is sent
  and puts the values back after React resets it, so a validation error no longer wipes typed text (profile,
  lesson editor and every FormShell form, the Help form) and the quiz editor keeps its correct-answer ticks after
  saving. Checked with React in a test DOM: plain useActionState loses the text and the tick; the hook keeps both.
- 2026-12-22, 7:30 PM IST: B12, GST without a GSTIN (branch `fix/gst-block-checkout`). Rishi chose "Block paid
  checkout". Until Admin > Billing has the seller GSTIN and state, paid courses show "not on sale yet", checkout
  can't quote or place an order, and an admin can't record a manual payment, so no invoice charges GST without a
  GSTIN. Free courses are unaffected. The migration was applied to the prod database at 5:30 PM IST on Rishi's
  "Apply to prod". Opening sales is Rishi's step: save the GSTIN and state in Admin > Billing.
- 2026-12-23, 8:30 AM IST: payment gateway (branch `feat/cashfree-payments`). Rishi compared zero-fixed-cost options
  and picked Cashfree (no setup or yearly fee; 0% platform fee on the first ₹20 lakh of domestic sales until
  31 Mar 2027 for new merchants). New adapter `lib/payments/cashfree.ts`, sandbox by default, live only with
  `CASHFREE_ENV=production`; webhook `/api/payments/cashfree`; shared webhook handling in `lib/payments/webhook.ts`;
  Cashfree is used ahead of Razorpay when both have keys. No database change. Still needed before real sales: Cashfree
  account and KYC (Rishi), policy pages (G2), the GSTIN and state (G1, paid checkout stays closed until then) and a
  host that allows commercial use. See [cashfree.md](cashfree.md).
- 2026-12-24, 3:30 PM IST: policy pages (branch `feat/policy-pages`), on Rishi's "Draft the pages". `/terms`,
  `/privacy`, `/refunds` (with delivery) and `/contact`, linked in the footer and at checkout. Business details come
  from Vercel env vars (`LEGAL_NAME`, `LEGAL_ADDRESS`, `SUPPORT_EMAIL`, `SUPPORT_PHONE`, `GRIEVANCE_OFFICER`,
  `JURISDICTION_CITY`); unset ones are left out. Refund window, liability cap and retention periods are proposals
  for Rishi to confirm. See [policy-pages.md](policy-pages.md).
