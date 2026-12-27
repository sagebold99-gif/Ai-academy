# AI Academy status

_Last updated 2026-12-21, 6:40 PM IST. Snapshot image: [status/2026-12-19.png](status/2026-12-19.png)._

Don't add news to this page in a feature PR. Each PR adds its own short file in [status/updates/](status/updates/)
instead (how: [pr-workflow.md](pr-workflow.md)), so two open PRs never edit the same lines. Entries below 2026-12-27 are history.

![Status snapshot](status/2026-12-19.png)

## Summary

_2026-12-27: new logo PR open (Prompt Sail mark: site header and sidebar, favicon, phone icon, link previews; no database change): [brand.md](brand.md)._

_2026-12-27: production-readiness NOW items, two PRs open. Security: SSRF guard, 10-minute signed R2 video links, same sign-in answers and timing, admin gateway in the proxy, audit log hash chain, per-person and per-number limits (migration 20270101100000, not on prod yet; Cloudflare, R2 and Vercel steps are Rishi's): [security-hardening.md](security-hardening.md). Experience: Ctrl+K palette, onboarding tour, autosave drafts, lesson deep links and answer share links, tooltips, one place for INR and IST formats (migration 20270101000000, not on prod yet): [ux-polish.md](ux-polish.md)._

_2026-12-27: course videos and refresh PR open (16 new module videos for Intro, RAG and Agentic, "Video + reading" labels on course pages, a renderer that names each course; the lesson refresh and graded module projects wait for Rishi's word, course by course): [courses.md](courses.md#videos-module-projects-and-lesson-refresh-2026-12-27)._

_2026-12-27: playground languages PR open (JavaScript, TypeScript and SQL beside Python, on /playground and in lesson blocks; no database change): [coding-playground.md](coding-playground.md)._

_2026-12-26: coding playground PR open (VS Code editor with Python in the browser: a public /playground page, a `playground` lesson block with starter code and an output check, the same editor in the live class scratch pad; no database change): [coding-playground.md](coding-playground.md)._

_2026-12-25: agent team tested end to end as learner, instructor and admin; PR open (phone layout of course pages, a health check for daily agents, [TEST] courses out of the rota; migration 20261230000000, not on prod yet): [testing/agent-team-2026-12-25.md](testing/agent-team-2026-12-25.md)._

_2026-12-25: agent profile pictures merged (#128) (a picture and icon for each of the 26 agents, human-like characters, Ada a robot with a support profile; no database change): [automation/avatars.md](automation/avatars.md)._

_2026-12-25: Forward Deployed AI Engineer course published (24 weeks, 144 lessons, ₹99,999 + GST); its text stays out of this public repo on Rishi's choice. Lessons polished, outside videos and animated explainers added per week: [courses.md](courses.md#forward-deployed-ai-engineer-published-2026-12-25-content-kept-private), [scripts/course-videos](../scripts/course-videos/README.md)._

_2026-12-25: interactive lesson blocks PR open (scenarios, writing practice, calculators, checklists inside lesson Markdown; no database change). Needed before the Forward Deployed AI Engineer course is published: [interactive-lessons.md](interactive-lessons.md)._

_2026-12-25: one-click certificate PDF download merged (#125; certificate page and My certificates): [certificates.md](certificates.md#pdf-download)._

_2026-12-25, 2 AM IST: 3-day live simulation merged (#119; four runs a day as the [TEST] learner, instructor and admin, every page swept for each role, results and enhancements as comments on the issue "Live simulation results (3-day test)"; day 1 is the 09:00 IST run on Dec 25; #121 makes results survive the branch ruleset): [testing/live-sim.md](testing/live-sim.md)._

_2026-12-25: Ada floating support assistant PR open (Ask Ada on every page, streamed answers, 6 read-only tools on the person's own data, help desk hand-off; lesson tutor instant for all 10 daily questions): [ada.md](ada.md)._

_2026-12-25, 1:10 AM IST: certificate redesign PR open (new A4 layout with seal, QR code and LinkedIn sharing; old certificates show in it too): [certificates.md](certificates.md)._

_2026-12-24, 9 PM IST: automation review for running the academy live, with wave A built (live class reminders,
sitemap; both off until switched on): [automation/live-ops.md](automation/live-ops.md)._

_Production on Vercel, 2026-12-21, 10:50 PM IST: Google Cloud billing failed, so Rishi chose Vercel's free plan.
Vercel project `ai-academy-prod` (https://ai-academy-prod.vercel.app) is live since 10:49 PM IST on the `ai-academy-prod` database
(Rishi: "Deploy now"). Since Dec 22, 5:12 PM IST every `main` merge goes live on its own (one environment). Sign-in emails need the Auth URL step in
`ai-academy-prod` first.
At 11:05 PM IST production became the only live app: all three courses published there, test site paused.
What is on and off: [deploy-vercel-prod.md](deploy-vercel-prod.md#one-live-app-2026-12-21-1105-pm-ist). Cloud Run is parked._

_Dec 22, 12:45 AM IST: backups, invoices, social sign-in and the content engine are off on production until Rishi's
setup steps in [prod-setup.md](prod-setup.md) are done._

_Blockers check, 2026-12-21, 9:50 PM IST: nothing is deployed to production; the Cloud Run deploy skips on every push
because `GCP_PROJECT_ID` is not set. The test DB `ai-academy-dev` now has all 19 migrations (applied by Claude at 10:20 PM IST,
matching prod); `DEV_DATABASE_URL` is still unset, so set it to keep later migrations automatic. Advisors on dev:
no errors; leaked-password protection is off in Auth settings. PR #19 was merged at 9:53 PM IST and Dependabot is on. The old repo `rushipanchal2/Ai-academy-` is still getting work (its own LLM hub on Render, PR #30); the test
site builds only from this repo. Rishi decided at 9:49 PM IST that this repo (`sagebold99-gif/Ai-academy`) is the only
AI Academy repo; the old repo's hub is not used. Account moves to sagebold99: [accounts.md](accounts.md)._

_Next deployment (planned 2026-12-20): D0 refreshes the test site, D1 puts `main` on Cloud Run for a few invited
people with free courses only. Steps, owners and what stays off: [RELEASE-PLAN.md](RELEASE-PLAN.md), section 2.
On 2026-12-20 the test DB had 5 of 17 migrations and the prod DB none._

_Checked 2026-12-19, 11:35 PM IST (main at `961450b`)._

- Phases 1 to 6 and the free Phase 7 groundwork are merged to `main` (#5, #8 to #13, #15, #18). The
  social autopilot plan and video cost report (#21) were merged at 10:55 PM IST and are docs only.
- Test site: https://ai-academy-sepia.vercel.app (Vercel Hobby, sagebold99) builds from `main`. The latest
  `main` build is live and its health check answers ok. Vercel labels this deploy "Production", but it is the
  test site.
- Dev database `ai-academy-dev` has only 4 of 10 migrations (000100 to 000400). 000500 to 001000 are missing,
  so exams, scoring and certificates, referrals, payments, leaderboards and the Phase 7 grants fail on the
  test site. The `db-migrate-dev` workflow ran on the merge but skipped because the secret `DEV_DATABASE_URL`
  is not set. It runs again only when a migration file changes, so after adding the secret run it by hand:
  Actions > db-migrate-dev > Run workflow.
- Production database `ai-academy-prod` exists and is empty (no migrations).
- Courses (Dec 21 IST, Rishi's ask, PR open): *Shipping RAG to Production* expanded from 2 to 6 modules (20 lessons):
  choosing embedding, reranker and generator models, advanced retrieval, evals and observability, cost and a capstone.
  New course *Agentic System Design* at ₹1,50,000 + GST, seeded as a draft (not visible to learners, not in a path).
  Content is in `supabase/seed.sql`; no database has it until the seed is applied there. See `docs/courses.md`.
- New course (Dec 21, 6:10 PM IST, Rishi's ask "for AI architects"): *AI Systems Architecture*, 6 modules, 21
  lessons, seeded as a draft (PR open). Price ₹1,50,000 + GST (Rishi confirmed
  Dec 22). Not loaded into any database yet.
- Course price (Dec 20, 12:41 PM IST, Rishi's ask): *Shipping RAG to Production* is now ₹1,50,000 + 18% GST
  (₹1,77,000 total), was ₹4,999. Set on `ai-academy-dev` directly and in `supabase/seed.sql`. It is the only
  paid course. Checkout, GST and invoices read `courses.price_paise`, so nothing else holds a price.
- Test site database (Dec 20, 12:46 PM IST, Rishi's choice): Vercel's two Supabase settings point at
  `ai-academy-dev` again (they had been switched to another project) and `main` was redeployed. The new
  price shows on /courses.
- The server deploy (`Deploy` workflow, `test` and `production` jobs) fails on every `main` push: the web
  image build has no `NEXT_PUBLIC_*` settings for that environment. PR #25 makes it run only by hand, since
  production now goes to Cloud Run.
- Production hosting chosen (Dec 20 IST): Google Cloud Run in Mumbai (`docs/hosting-and-reliability.md`, PR #22
  merged). Google Cloud project created by Rishi: "AI ACEDEMY", id `ai-acedemy`, number `395335161231`.
  The deploy workflow and one-time setup script are in PR #25 (`docs/cloud-run.md`).
- There is no production site yet. It goes live once PR #25 is merged and the one-time Cloud Run setup is
  done; real payments also wait on a domain and live Razorpay keys.

## Phases

_Checked 2026-12-22, 1:00 AM IST on production (https://ai-academy-prod.vercel.app); builds waiting to be promoted
and the signed-in prefetch error found on 2026-12-22, 12:30 PM IST are in the log of NEXT-STEPS.md. Full test and plan:
[NEXT-STEPS.md](NEXT-STEPS.md)._

| Phase | Scope | Status |
|---|---|---|
| 1 | Sign-in, roles, profiles, admin area | Live on production; email sign-in needs the Auth URL step |
| 2 | Course builder, live sessions, assignments, progress | Live; no live sessions or assignments entered yet |
| 4 | Timed exams | Live; final exams drafted for all 3 courses (PR #53), not yet published |
| 5 | Scoring, certificates, opt-in leaderboards | Live; certificates rest on lessons and quizzes until an exam is published |
| 6 | Referrals, commissions, payouts | Live for tracking |
| 3 | Payments framework, manual UPI, GST invoices, Razorpay test mode | Checkout live; billing details not filled; Razorpay off |
| 7 | Hardening, hosting, backups, monitoring | Production on Vercel Hobby; backups, monitoring, domain and email not set up |

## Other work (open PRs)

| Item | PR | Status |
|---|---|---|
| Free test deploy guide and roadmap | #1 | In review |
| Architecture views and gaps | #2 | Draft |
| News videos and Instagram Reels (track C, stage C2) | #27 | Merged 2026-12-20; off until owner setup in `docs/content-engine/c2-video.md` |
| YouTube Shorts (track C, stage C3) | #27 (with #29) | Merged 2026-12-20; off until owner setup in `docs/content-engine/c3-youtube.md` |
| Video insights and the AI news page (track C, stage C4) | #33 | Merged 2026-12-20; off until owner setup in `docs/content-engine/c4-insights.md` |
| sagebold99 as account of record | #14 | In review; account steps are Rishi's |
| GitHub secrets and Vercel variables list | #17 | In review |
| Old repo's Dec 19 changes | #19 | One check waits on Dependency graph being turned on |
| Cloud Run deploy, keyless GitHub sign-in, private email service | #25 | Merged 2026-12-20 |
| Sign in with GitHub and LinkedIn | #32 | Merged 2026-12-20; buttons stay hidden until the owner switches each provider on (`docs/social-sign-in.md`) |
| Trust basics: test courses out of lists, About the instructor, moderated reviews, honest live-class copy | #88 | Merged and live 2026-12-24; migration applied to prod (`docs/trust-basics.md`) |
| Learner support: course discussion, 1:1 session requests, career help page | #89 | Merged and live 2026-12-24; migration applied to prod (`docs/learner-support.md`) |
| Two tiers per course: self-paced and live cohort | #93 | Merged and live 2026-12-24; migration 20261226300000 applied to prod; prices are Rishi's (`docs/course-tiers.md`) |
| Career page phase 1: practice scenes, private skill check, practice plan | #132 | In review (migration 20261231000000, after main's 20261230000000); the check opens once its content is loaded and the course is published (`docs/career-skills.md`) |
| Mobile number sign-in with an SMS code (Supabase's Send SMS hook, MSG91 or 2Factor), off until Phone is on in Supabase | #140, MSG91 in a follow-up | Merged 2026-12-26; Jio header SHIPAI submitted, waiting for approval; then template, MSG91 and keys (`docs/phone-sign-in.md`) |

## Rishi's to-do, in order

The current list, with Claude's part beside each step, is in [NEXT-STEPS.md](NEXT-STEPS.md), section 5: Auth URL
settings, backups, billing details, exams, social sign-in, then the content engine and AI Shorts. Click-by-click
steps: [prod-setup.md](prod-setup.md).

## Next

- Claude's suggested improvements (keep-alive for the free database, exam drafts, honest home page copy, uptime
  check, email without a separate host): [NEXT-STEPS.md](NEXT-STEPS.md), section 6. Each starts on Rishi's word.
