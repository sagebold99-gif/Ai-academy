# Roadmap and status

Single unified SaaS for the AI Academy: users and RBAC, Razorpay payments with GST invoices, LMS, exams and
certificates, referrals and payouts. Stack: Next.js (App Router, TypeScript), Tailwind + shadcn/ui, Supabase
(Postgres + RLS + Auth), Razorpay, Cloudflare Stream or Bunny, Resend, Vercel / Docker.

Everything lives under one owner account: GitHub `sagebold99-gif` (this repo, `sagebold99-gif/Ai-academy`), Vercel
`sagebold99-3558` (Hobby) and the Supabase org Boldsage. First version uses free tiers only; a server and domain come
in a later phase.

Each phase ships migration → server actions / API → UI → verification checklist, and the next phase starts only
after the owner approves the current one.

_Each item below carries its own date, so no PR needs to edit a "last updated" line here._

Production test and the plan from here (2026-12-22): [NEXT-STEPS.md](NEXT-STEPS.md). It lists what was tested, the
bugs fixed, the gaps, and every feature still off (AI Shorts and Reels included) with what Rishi and Claude each do.

Course catalog (2026-12-21): *Shipping RAG to Production* grew to 6 modules / 20 lessons (model selection, advanced
retrieval, evals, cost, capstone) and *Agentic System Design* (₹1,50,000 + GST) was added as a draft. A fourth course,
*AI Systems Architecture* for AI architects (6 modules / 21 lessons, draft, ₹1,50,000 + GST), was added the same day.
Outlines and how to publish: [courses.md](courses.md).

Trust basics on course pages (Rishi, 2026-12-24, after the market gap report; merged and live as #88): test courses
left out of public lists, an "About the instructor" section, moderated learner reviews, and live-class claims that follow
the calendar. [trust-basics.md](trust-basics.md).

Learner support (Rishi, 2026-12-24, same ask; merged and live as #89): a discussion per course answered by the
instructor, 1:1 session requests (capstone review, mock interview, resume review, career chat, doubt session) for
paid-course learners, and a career help page. [learner-support.md](learner-support.md).

Two tiers per course (Rishi, 2026-12-24, "Two tiers per course"; merged and live as #93): a self-paced price and an
optional live cohort price per course, with seats, cohort-only live classes and 1:1 sessions for the cohort.
[course-tiers.md](course-tiers.md).

Student batches (Rishi, 2026-12-27): admins group a course's students into batches with dates, seats, an instructor and
their own live classes, and see an overview of each. Attendance isn't recorded yet. [student-batches.md](student-batches.md).

Instructor side test and fixes (Rishi, 2026-12-27, "Build them"): a scheduled class can be edited, Delete asks first
and also removes the uploaded files, and a Present window for screen sharing leaves the speaker notes out. The other five
("Build the five"): Word and PowerPoint in the page, "View as learner", files in lessons with a preview of the notes,
quieter notebook output, Ask Ada out of the way. Merged as #164 and #165, live and checked on
production with migration `20270111000000_instructor_files.sql`. Sharing a screen inside a joined meeting is still untested.
[live-class-toolkit.md](live-class-toolkit.md).

Production-readiness NOW items (Rishi, 2026-12-27, "Can we implement this?" about his production-ready plan): 13 items
in two pull requests. Security (SSRF guard, signed video links, same sign-in answers, admin gateway, audit hash chain,
limits; Cloudflare and R2 steps are Rishi's): [security-hardening.md](security-hardening.md). Experience (command
palette, onboarding tour, autosave, deep links and share links, tooltips, INR and IST helpers):
[ux-polish.md](ux-polish.md). The plan's NEXT, LATER and SKIP items wait for Rishi's word.

Release plan for the first production launch (milestones, owners, merge order): [RELEASE-PLAN.md](RELEASE-PLAN.md).

Agent team that runs content, marketing, learner support and admin work, with one approval inbox (plan, 2026-12-20):
[automation/agent-team.md](automation/agent-team.md). Stages S0 to S6 there; each starts only on the owner's word.
S1 (orchestrator: Admin > Inbox, Admin > Agent team, daily digest) was merged on 2026-12-20 (PR #36): [automation/s1-orchestrator.md](automation/s1-orchestrator.md).
S2 (Planner: weekly plan you approve once, which the writer and video maker follow) was merged on 2026-12-20 (PR #40): [automation/s2-planner.md](automation/s2-planner.md).
S4 (learning team: lesson and quiz drafts you accept, a tutor that answers learners from the course, reminder emails; all off until switched on) was merged on 2026-12-20 (PR #41): [automation/s4-learning.md](automation/s4-learning.md).

Weekly search numbers (Rishi, 2026-12-27: "utilise google serch free tier", "Build it"; merged as #160, off until three GitHub secrets are added): a Thursday job reads Google Search Console with a read-only sign-in and Admin > Search numbers shows each week's clicks, times shown, position and top search words, pages, countries and devices. [search-numbers.md](search-numbers.md).

Search fixes, visit counting and warm learners (Rishi, 2026-12-27: "Add it to the site fixes"; merged as #155, everything new is off until switched on): link preview images, search titles and breadcrumbs on course pages, a guides section that waits for its first guide, a cookie notice with optional Cloudflare, Google and Meta tags, the sign-up source, and a score for learners most likely to want a paid course, with a dashboard card and an opt-in email. [marketing-tracking.md](marketing-tracking.md), [automation/warm-learners.md](automation/warm-learners.md), [guides.md](guides.md), [search-console.md](search-console.md).

First-week emails and a stop link in every reminder (Rishi, 2026-12-25, phase 2 of the agent operations design; all off until he approves each text): [automation/first-week-emails.md](automation/first-week-emails.md).
Version 2 (Rishi, 2026-12-22): 7 departments, a deterministic task runtime with typed hand-offs, scoped memory and one approval desk for the superadmin, on the LLM hub. Design: [automation/departments.md](automation/departments.md). Step R2 (runtime, help-ticket chain, Approvals, Agent memory, Help page; new agents paused): [automation/v2-runtime.md](automation/v2-runtime.md). R3 (earlier agents onto the task table) and R4 (later agents by department) on Rishi's word.
Phase 0 of the agent-run academy (Rishi, 2026-12-24; live since 2026-12-24, 7-day trial until 2026-12-31): a clock outside GitHub, health checks on results, jobs that fail loudly, a nightly restore test, separate learner and content model keys. [automation/clock-and-health.md](automation/clock-and-health.md). Phases 1 to 5 each start on Rishi's word.
Phase 1 (Rishi, 2026-12-24; pending in its pull request): one approval list, a policy table where anything unknown asks, approvals in a private Telegram chat, a stop switch and a Sunday review. No agent gains freedom. [automation/approval-desk.md](automation/approval-desk.md).
Phase 2 (Rishi, 2026-12-25; merged in #130, off until he switches it on): help replies fully covered by a help note may go out after a 2 hour wait, with a test set, weekly checks and an automatic step back. [automation/help-autonomy.md](automation/help-autonomy.md).
Auditor on the clock (2026-12-25, merged in #87): the daily audit runs inside the clock's tick instead of waiting for a GitHub start, so it runs without the clock's GitHub token. Migration `20261225090000_ops_auditor_on_clock.sql` waits for Rishi's yes on production.
Step R4 (Rishi, 2026-12-24, "Complete the agentic implementation feature and push"; merged in #90, applied to production, all 26 agents switched on 2026-12-24): the 12 later agents are built: Trust and safety, Ops and reliability, Compliance officer, Sales and finance clerk, Assessment designer, Curriculum reviewer, Instructor success, Grading assistant, Admissions advisor, Designer, Community manager, Email marketer (with a `/newsletter` sign-up). Scanners turn new work into tasks; everything outward still waits on Admin > Approvals. [automation/r4-agents.md](automation/r4-agents.md). The approval desk's stop switch also holds their comment replies and emails (#92, applied).

AI models through the shared LLM hub (repo `rushipanchal2/LLM-hub` (public today; moving it to `sagebold99-gif` and making it private is in [accounts.md](accounts.md)); Rishi, 2026-12-20): the content and
learning workers can call the hub instead of one free API or Ollama, with each call tagged by job. Switch-over steps:
[llm-hub.md](llm-hub.md). Since 2026-12-22 the workers can also call through the hub's dashboard with the academy's own
app key (its own limit, every call on the dashboard's Activity page by job); the switch is two GitHub settings, in
llm-hub.md "Through the hub dashboard". Since 2026-12-24 news summaries go to the hub as background jobs and are
collected when they finish (llm-hub.md "Background jobs for news summaries"); brand drafts, video scripts and course
drafts can move the same way next.

The day's model budget (Rishi, 2026-12-25: use the hub's 500 calls every day, mostly for marketing and learning content, with a reserve for live work; #103, applied to production 2026-12-24): the worker counts each hub call per team (live 150, never stopped; marketing 180; learning 140; everything else 30), sizes batches by what is left today, and queues AI drafts for published lessons with no notes or quiz into the instructors' review queue. The superadmin changes shares on Admin > Agent team. [automation/llm-budget.md](automation/llm-budget.md).

The agent team around the clock (Rishi, 2026-12-24: run the academy fully agentic on the LLM hub, 24/7, with Rishi as the only person in the loop): plan in [automation/agents-24x7.md](automation/agents-24x7.md). Phase A (now, free hub models): each agent's model route from the database, a 06:00 IST day plan per team, a 03:30 IST night top-up that spends what's left of the day's shares on backlog work, and a morning report on the approval desk. Phase A live on production (PR #107, migration 20261226700000_ops_agents_24x7.sql applied 2026-12-25 00:20 IST on Rishi's "Apply after merge"; first night top-up 03:30 IST, first day plan and morning report 06:00 IST).

Occasion campaigns (Rishi, 2026-12-27: periodic sales campaigns, 5 to 10% off by occasion, owned by the agents, with analytics to improve the next one): a campaign calendar on Admin > Campaigns, a 27th agent (the Campaign manager, Esha) that proposes each occasion 14 days ahead, writes the banner line and the offer email, closes the campaign and reports its numbers, and the limits (5 to 10%, at most 7 days, one offer at a time) held by the database. Every discount and offer email waits on the approval desk. PR open; then the migration on production, the calendar and switching the agent on are Rishi's. [automation/campaigns.md](automation/campaigns.md).

Live class toolkit (Rishi, 2026-12-25: instructors get each live class's topic, speaker notes, deck and notebooks, with live code): a class plan page per live session (topic, instructor-only speaker notes, class notes, starter code, decks and notebooks by link or upload), a teaching console (deck and notebook tabs, live Python in the browser, speaker notes, class clock) and a learner class page. Python runs in the browser with Pyodide, so it costs nothing on Vercel. [live-class-toolkit.md](live-class-toolkit.md). Migration 20261226900000 is applied to production only on Rishi's word.

Coding practice (Rishi, 2026-12-27: connect HackerRank and other interview coding sites, for free): part 1 is a public `/practice` page that links to 217 problems in 24 modules on eight outside sites, and a private coding profile with totals from the two sites that have an open API. Part 2 is timed coding tests at `/dashboard/coding/tests`, marked by hidden tests in a throwaway Vercel Sandbox on the free plan; they are practice and count toward nothing. Next, only if Rishi asks: count them toward certificates after weeks of clean results. [coding-practice.md](coding-practice.md), [coding-tests.md](coding-tests.md).

Playground languages (Rishi, 2026-12-27: "add few more languages"): JavaScript, TypeScript and SQL (SQLite) next to Python, in the /playground language picker and in lesson `playground` blocks (`language:` line). All run in the learner's browser. [coding-playground.md](coding-playground.md).

Coding playground (Rishi, 2026-12-26: "Integrate IDE and coding playground", in one PR): the VS Code editor (Monaco) with Python running in the learner's browser through the live class toolkit's Pyodide runner, so it costs nothing to serve. A public `/playground` page (examples, open a `.py` or `.ipynb` from the computer, download), a `playground` lesson block with starter code and an optional output check, and the same editor in the live class scratch pad. No database change. [coding-playground.md](coding-playground.md).

Agent activity (Rishi, 2026-12-28: observability for the agents, how they coordinate, and better collaboration): Admin > Agent activity shows who hands work to whom, every step of one piece of work and what is stuck. Quality gate hand-backs are rewritten in the same run, and the Assessment designer reads the Curriculum reviewer's note and skips lessons with no text. No new personas or skills were needed. Migration 20270112000000 is applied to production only on Rishi's word. [automation/agent-activity.md](automation/agent-activity.md).

Hand-overs (Rishi, 2026-12-28: hand the agents more responsibilities from the approvals page, with the tools they need): routine reports, exam question drafts, help notes, instructor checklists, grading suggestions, course questions and site faults can each be finished by the agents, each with its own switch at `/admin/approvals/handed-over`, all off at first. Vera answers drafted exam questions blind, Ojas tests a lesson's page and video, Zoya reads the article behind a story, and a wrong story comes off the news page with one button. Migration 20270113000000 is applied to production only on Rishi's word. [automation/hand-overs.md](automation/hand-overs.md).

Agent personas (Rishi, 2026-12-25: "give name to each agent ... define their detailed persona, work actions, dos and donts ... all persona templates should be reliable and updated"): every one of the 26 agents has a name, manner, work, rules, hand-offs and what waits for the superadmin, in [automation/personas.md](automation/personas.md), written from `packages/shared/src/personas.ts`. Each model prompt starts with its agent's persona and the team rules (an AI never claims to be a person), Admin > Agent team shows each persona, and the tutor is **Ada · AI tutor** in the lesson chat. Every agent works daily (same PR, migration 20261226800000): support and the other on-call agents round the clock, compliance daily, the planner every evening, the newsletter weekly; the morning report lists each agent's last 24 hours. Standing daily work (migration 20261231200000, see [automation/agents-24x7.md](automation/agents-24x7.md) "Standing work"): learners' work first, then 12 news write-ups and 3 AI papers a day for a new "AI papers explained" section on /news (shown only after the superadmin approves the day's item), daily LinkedIn and Instagram post drafts, a daily lesson refresh per course, and three help notes a day; the morning report says what each agent finished. Tests fail if a persona, the prompts or the doc fall out of step. Phase B: three small models on a free Oracle Arm server (owner's sign-up first). Phase C: a lead per department.

Ada, the floating support assistant (Rishi, 2026-12-25: "one stop support for all solution ... give some tools to utilise", and "dont delay llm calls"): an Ask Ada button on every page opens a streamed chat that answers from 28 help articles and the person's own courses, orders, certificates, help requests and (for instructors) teaching, through `hub-private` with no queue, and, when she can't settle something, offers to raise a ticket, writes the summary and asks for the missing details ([ticket-handover.md](ticket-handover.md)). On a lesson page she explains the lesson herself, finds checked web resources, and the help desk answers with the specialists' look-ups ([automation/desk-tools.md](automation/desk-tools.md), migration 20270108000000). Payment, onboarding and incoming email questions are answered from the records, with every path starting switched off ([automation/operations.md](automation/operations.md), migration 20270110000000). The lesson tutor now answers all 10 daily questions instantly (was 3). [ada.md](ada.md).

AI features through the hub (Rishi, 2026-12-22, "think of utilizing LLMhub inside ai academy to enable ai" and "Enable agentic implementation"): what is built, what each feature costs on free plans, the switch-on order and the ranked list of new features are in [ai-features-plan.md](ai-features-plan.md). Rishi picked the instant tutor first (answers in seconds through `hub-private`, off until three Vercel settings): [automation/instant-tutor.md](automation/instant-tutor.md).

## Phases
| Phase | Scope | Status |
|---|---|---|
| P1 | Auth (email link; mobile SMS code, off until switched on; Google, GitHub, LinkedIn), RBAC (student, instructor, admin, affiliate), profiles (GSTIN, state), admin shell, audit log | Merged; live on production. Social sign-in off until the OAuth apps exist |
| P2 | Course builder, modules, video player, live session links, assignments, progress tracking | Merged; live. No live sessions or assignments entered yet |
| P3 | Payments framework: manual UPI orders, coupons, 18% GST invoices; Razorpay test adapter; Cashfree adapter (Rishi's pick, 2026-12-23, [cashfree.md](cashfree.md)) | Merged; paid checkout closed until the GSTIN and state are saved. Cashfree built (sandbox by default), off until Rishi sets keys; Razorpay off |
| P4 | Timed MCQ exams, auto-evaluation | Merged; live. One final exam per course drafted 2026-12-22 (PR #53), waiting for Rishi to publish |
| P5 | Scoring, leaderboards, QR-verifiable certificates | Merged; live. Until an exam is published, certificates rest on lessons and quizzes only |
| P6 | Referral codes, commission ledger, payout approvals | Merged; live for tracking. No payouts until tax advice |
| P7 | Hardening, rate limiting, production deploy | Groundwork merged; production live on Vercel Hobby since 2026-12-21. Backups, monitoring, domain and email to do |

## Side track C: content engine (AI news to YouTube Shorts and Instagram Reels)
Collects AI news, writes short scripts, renders one 9:16 video per story and posts it as a YouTube Short and an
Instagram Reel after admin approval. Built in this repo (Rishi, 2026-12-18) beside P2 to P6 in its own `content`
schema and `services/content` worker, so it doesn't block them. Full plan and the rules for working alongside the
phase builds: [content-engine/instagram-reels-plan.md](content-engine/instagram-reels-plan.md).

| Stage | Scope | Status |
|---|---|---|
| C0 | Rishi: Instagram professional account + Meta app, Google Cloud project with YouTube Data API (OAuth app in production); free AI key only if not running Llama locally | Plan proposed 2026-12-18; 4 decisions waiting |
| C1 | News in: `content` schema, sources, fetch/de-duplicate/rank/summarise/script jobs, `/admin/content` story list | Merged: PR #6 (2026-12-19); off until owner setup in `docs/content-engine/c1-news-in.md` |
| CB | Branding agents: LinkedIn and Instagram posts about the academy (facts, picked news, tips) on a weekly schedule, approval queue at `/admin/content/brand`, publisher every 15 minutes | Merged: PR #6 with C1 (2026-12-19); off until owner setup in `docs/content-engine/branding-agents.md` |
| C2 | Video + Instagram: native render, quality gate, review and approval, Instagram publish, token reminder | Merged in PR #27 (2026-12-20); off until owner setup in `docs/content-engine/c2-video.md` |
| C3 | YouTube: upload the same video, scheduled publishing; old Shorts tool can retire | Merged with C2 in PR #27 (2026-12-20); off until owner setup in `docs/content-engine/c3-youtube.md` |
| C4 | Insights, trial Reels, posting-time tuning, "AI news" page on the academy site | Merged in PR #33 (2026-12-20): insights, posting-time view, trial Reels and the AI news page; off until owner setup in `docs/content-engine/c4-insights.md`. News page redesigned 2026-12-27 (cards with a drawn picture and their own header, swipe row, newsletter sign-up in the top section): [news-page.md](news-page.md) |
| C5 | Worker moves to the production server with the other services | Not started (needs P7 hosting) |
| CR | Research Shorts: recent AI papers by topic, animated 60-second videos, Instagram (armadillo.14245158) first, YouTube later, per-learner topic feed on the site. Plan and phases R0 to R5: `docs/content-engine/research-shorts-plan.md` | R0 merged (PR #65); Instagram account decided (news and research on armadillo.14245158); R1 setup is Rishi's; R2 (daily research videos into the review queue, Admin > Content > Research) in review, off until switched on; nothing posts without approval |

## Environments
| Environment | Web | Database / Auth | Status |
|---|---|---|---|
| Local | `pnpm dev` | any Supabase project | see README |
| Free test | Vercel Hobby, https://ai-academy-sepia.vercel.app, see [deploy-vercel-test.md](deploy-vercel-test.md) | `ai-academy-dev` | live from `main` (2026-12-18); email sign-up and sign-in by link tested and working 2026-12-19 (PR #3 merged) |
| Production | Vercel Hobby project `ai-academy-prod`, https://ai-academy-prod.vercel.app, see [deploy-vercel-prod.md](deploy-vercel-prod.md) | `ai-academy-prod` | live 2026-12-21, 10:49 PM IST; later builds wait to be promoted |
| Server test / production | Docker + Caddy over SSH, see [deploy.md](deploy.md) | `ai-academy-dev` / `ai-academy-prod` | not set up (needs a server, domain and GitHub environment secrets) |

Vercel Hobby is for non-commercial use. Before Cashfree (or Razorpay) goes live (P3 in production), move the web app to the
server path or a paid Vercel plan.

## Open follow-ups
- [ ] Running the academy live (2026-12-24): wave A built (live class reminders, sitemap); waves B and C wait on
      Rishi's word, see [automation/live-ops.md](automation/live-ops.md) section 5.
- [ ] Deploy workflow (`.github/workflows/deploy.yml`) on the new repo: GHCR images now publish under `sagebold99-gif`;
      check package permissions once a server exists. Old note: `notifications-image` push to GHCR fails with `denied` (run 50258326919). Likely the
      package `ai-academy-notifications` is not linked to this repo or Actions lacks write access to it
      (GitHub → package settings → Manage Actions access). Blocks only the server path.
- [x] Revoke `EXECUTE` on trigger functions `handle_new_user`, `handle_user_email_change`, `audit_profile_update`
      from `authenticated`, and index `user_roles.granted_by`: both in migration `20261218000400` (P2, PR #5), already
      applied to `ai-academy-dev` (checked 2026-12-19). Lands in the repo when PR #5 merges.
- [x] Supabase Auth URL config for `ai-academy-dev` (Site URL, redirect URLs), done 2026-12-18. Email templates need custom SMTP; until then the default link email works via PR #3. See
      [deploy-vercel-test.md](deploy-vercel-test.md#supabase-settings-ai-academy-dev-dashboard).
- [ ] Google OAuth client in Google Cloud, then enable the Google provider in Supabase.
- [ ] Sign in with GitHub and LinkedIn: code merged in PR #32 (2026-12-20). Owner creates
      the GitHub OAuth app and the LinkedIn app, then switches both on in Supabase: [social-sign-in.md](social-sign-in.md).
- [ ] Custom SMTP (for example Resend free tier, needs a new account by the owner) for Supabase Auth emails: unlocks the code email template and higher email limits. Needed before inviting real users.
- [ ] Invite `sagebold99@gmail.com` to the Supabase Boldsage org as Owner (org is under the `rushipanchal2` Supabase login today).
- [x] Run `supabase/bootstrap_admin.sql` for the owner's account on `ai-academy-dev`: done 2026-12-19 with the owner's approval (roles: student, admin; audit row `role.granted`). Repeat on `ai-academy-prod` once it exists.
- [ ] Notifications service has no free host in the Vercel test setup; welcome emails stay in `notify.outbox`.
- [ ] Branch `feat/p1-auth-rbac-admin` (superseded P1 attempt): keep until the owner has tested in test and production.

## Security notes
- 2026-12-18 GitGuardian flagged 2 "secrets" in commits that came over from the old repo (both commits are in this
  repo's history too). Checked 2026-12-19, neither is a real credential, so nothing to rotate:
  - `c71b432`, `.github/workflows/ci.yml`: the password of the throwaway Postgres container in CI (the image's
    default). CI now uses trust auth with no password.
  - `c1005ee`, `apps/web/.next/cache/.rscinfo`: a Next.js build-cache key generated on the build machine, which
    expires 2027-01-01. It isn't used by any deployment (Vercel builds make their own), and `.next/` is no longer tracked.
  Mark both as false positives in the GitGuardian dashboard. Rewriting history isn't worth it for these.

## Decision log
- 2026-12-18: Repo moved from `rushipanchal2/Ai-academy-` to `sagebold99-gif/Ai-academy` with all branches and full
  history (heads identical). Old repo left untouched. Old PRs #3 (P2) and #4 (`docs/status.md`) exist only as branches
  here (`claude/project-thread-c2emeb`, `feature/docs-project-status`); reopen them as PRs when needed.
- 2026-12-21: Production on Vercel Hobby (project `ai-academy-prod`, staged deploys promoted by hand) because Google Cloud billing failed; Cloud Run parked.
- 2026-12-18: Vercel project `ai-academy` on Hobby, function region `bom1` (Mumbai) to sit next to `ai-academy-dev`.
- 2026-12-18: P1 kept from PR #1 (monorepo, `audit_log`); the parallel P1 branch was not merged.
- 2026-12-18: Free test environment on Vercel Hobby against `ai-academy-dev` until a server and domain exist.
