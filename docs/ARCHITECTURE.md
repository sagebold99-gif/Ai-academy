# Architecture

Snapshot of what exists, what is missing and where the platform is going. As of 18 December 2026.

> **Newer picture (2026-12-24):** how the academy runs itself today (clock, 26 agents, approval desk), the gaps for
> running it live and what to connect next are in [automation/live-ops.md](automation/live-ops.md). Sections 1 and 2
> below are kept as the 18 December record.
Update this file in the same PR as any change to modules, services, data or hosting.

![AI Academy architecture: today, gaps, final application, plan and collaboration](architecture.png)

## 1. What exists today

```mermaid
flowchart TB
  U[Students and admins] -->|HTTPS, 6-digit email code| V[Vercel test site<br/>builds main]
  V --> W[apps/web Next.js 16<br/>login, profile, admin console<br/>proxy + DAL + Zod]
  W -->|as the signed-in user, RLS| S[(Supabase ai-academy-dev<br/>Auth, profiles, user_roles,<br/>audit_log, notify.outbox)]
  N[services/notifications<br/>Hono outbox worker]:::miss -.->|polls outbox, not hosted| S
  N -.-> R[Resend email / WhatsApp stub]
  P3[PR #3 Phase 2 LMS<br/>courses, player, quizzes]:::pr -.-> W
  G[GitHub sagebold99-gif/Ai-academy<br/>CI: lint, tests, build, RLS] --> V
  D[Server path: GHCR + SSH + Caddy]:::miss
  classDef miss stroke:#d9472f,stroke-dasharray:3 3,color:#d9472f
  classDef pr stroke:#b07800,stroke-dasharray:5 3
```

**People**: Students (sign up, edit profile); Admins (roles, suspend, audit log); Instructors, affiliates (role exists, no screens) [missing]

  ↓ _HTTPS, sign in with a 6-digit email code_

**Hosting**: Vercel test site (builds main on push); Server + Caddy path (workflow fails at image push) [missing]

  ↓ _Next.js renders pages and runs server actions_

**Web app (apps/web, Next.js 16)**: Login (email code, magic link); Profile (mobile, state, GSTIN); Admin console (users, roles, audit); Security layers (proxy, DAL, Zod checks); Courses, player, quizzes (Phase 2, open PR #3) [PR #3]

  ↓ _queries as the signed-in user, RLS checks rows_

**Supabase ai-academy-dev (Mumbai)**: Auth (email code on; Google, GitHub and LinkedIn built but off); Identity tables (profiles, user_roles, audit_log); Admin functions (set role, suspend); notify.outbox (welcome emails queue); LMS tables (in PR #3, not applied) [PR #3]; File storage (no buckets yet) [missing]

  ↓ _worker polls the outbox (not running anywhere)_

**Services**: Notifications (Hono) (code done, no host) [missing]; Resend email (no key set) [outside]; WhatsApp (stub only) [outside]; Shared package (events, RBAC, signing)

**Delivery**: GitHub repo (sagebold99-gif/Ai-academy); CI checks (lint, tests, build, RLS)

## 2. Gaps against the full plan

### Before you can test the site (blocks testing)

1. Supabase sign-in settings for the test site: site address, redirect addresses, and an email template that shows the 6-digit code.
2. No admin account yet: run supabase/bootstrap_admin.sql after your first sign-in.
3. Google sign-in is off until a Google Cloud client exists.
4. Sign-in emails go through Supabase's built-in sender, which is rate-limited and meant for testing. Set up Resend SMTP before real users.
5. The notifications service has no host, so welcome emails wait in the outbox.

### Missing against the 7-phase plan

6. Phase 2 sits in open PR #3. Its tables aren't in the dev database yet.
7. Phase 2 still lacks the drag-and-drop course builder, live session links and assignments. Courses come from seed data.
8. Video plays from YouTube or a file link. Cloudflare Stream or Bunny with signed links isn't chosen or wired.
9. Phase 3: no Razorpay checkout, webhooks, coupons or GST invoice PDFs.
10. Phase 4: no timed exams, code sandbox or AI grading.
11. Phase 5: no scoring dashboard, leaderboards or QR certificates.
12. Phase 6: the affiliate role exists, but no referral codes, commission ledger, wallet or payouts.
13. Phase 7: no rate limiting, error monitoring, backup plan or load test.

### Platform and process

14. The design rule is unclear: ADR 0001 plans a service and schema per area, but Phase 2 puts LMS tables in the public schema inside the web app.
15. Vercel runs only the web app. Notifications and future workers need a host.
16. Vercel Hobby is for non-commercial use, so hosting has to move before Razorpay takes real payments.
17. The server deploy path doesn't work yet: the workflow fails at the image push, and there's no server, domain or secrets.
18. The production database ai-academy-prod is empty, with no migrations applied.
19. Migrations reach the dev database by hand. Nothing applies them when a PR merges.
20. No file storage buckets yet for course images, invoice PDFs and certificates.
21. Security clean-up is pending: revoke 3 trigger functions from signed-in users and index user_roles.granted_by.
22. The roadmap and test-deploy guide wait in PR #1 of the new repo, and the status doc is only in PR #4 of the old repo.

## 3. Final application

```mermaid
flowchart TB
  P[Students, instructors, admins, affiliates,<br/>anyone verifying a certificate] -->|HTTPS| E[Domain, CDN, firewall, rate limits]
  E --> W[Web app: UI + gateway]
  W -->|reads as the user, RLS| DB
  W -->|signed internal calls| SV
  subgraph SV[Services, one per area, own schema]
    ID[identity P1]
    NO[notifications P1]
    LMS[lms P2]
    BI[billing + GST invoices P3]
    EX[exams + AI grader P4]
    CE[certificates P5]
    RF[referrals + payouts P6]
  end
  SV -->|data + event in one transaction| DB[(Supabase Postgres<br/>schemas, outbox, Auth, Storage)]
  BI <-->|orders, webhooks| RZ[Razorpay]
  LMS -->|signed playback| VID[Cloudflare Stream / Bunny]
  NO --> MSG[Resend, WhatsApp]
  EX --> SB[Code sandbox, AI model API]
```

**People**: Students; Instructors [planned]; Admins; Affiliates [planned]; Anyone checking a certificate (QR) [outside]

  ↓ _HTTPS_

**Edge and hosting**: Domain, CDN, firewall (rate limits (P7)) [planned]; Web hosting (Vercel test, server or paid prod) [planned]

  ↓ _pages, server actions, API routes_

**Web app (UI + gateway)**: Catalog, cart, checkout [planned]; Learn: player, progress [PR #3]; Course builder [planned]; Exams and coding tests [planned]; Scores, leaderboards [planned]; Affiliate portal [planned]; Admin console: users, money, payouts, audit [planned]

  ↓ _as the user via RLS, or signed internal calls_

**Services (one per area, own schema)**: identity (P1); notifications (P1); lms (P2) [PR #3]; billing, GST invoices (P3) [planned]; exams + AI grader (P4) [planned]; certificates (P5) [planned]; referrals, payouts (P6) [planned]

  ↓ _write data + event in one transaction_

**Data (Supabase)**: Postgres schemas (public, lms, billing, exams…) [planned]; Event outbox (services react to events) [planned]; Auth (email code, Google, GitHub, LinkedIn); Storage (invoices, certificates) [planned]

  ↓ _outside providers_

**Outside providers**: Razorpay (checkout, webhooks) [outside]; Cloudflare Stream / Bunny (signed video) [outside]; Resend + WhatsApp (messages) [outside]; Code sandbox + AI API (run and grade) [outside]; Monitoring (errors, logs, uptime) [outside]

### Key flows

**Buying a course (P3)**

1. The student picks a course and the web app asks billing for a Razorpay order.
2. The student pays in Razorpay checkout.
3. Razorpay calls the billing webhook. Billing checks the signature, saves the payment and GST invoice, and writes a "payment captured" event in the same transaction.
4. LMS enrolls the student, referrals credits any affiliate, and notifications emails the invoice.

**Learning (P2)**

1. The player asks LMS for a short-lived signed video link.
2. Progress is saved per lesson, and course completion is recalculated.

**Exam to certificate (P4, P5)**

1. Exams starts a timed attempt with a server-side clock.
2. Code answers run in a sandbox; open answers go to the AI grader.
3. A "result ready" event updates scores and leaderboards.
4. Certificates issues a PDF with a QR code that anyone can check on a public page.

**Referral payout (P6)**

1. A referral link records who sent the student.
2. When the payment is captured, a pending commission goes into the ledger.
3. It becomes payable once the refund period ends, and an admin approves the payout.

## 4. Plan and collaboration

| Phase | Scope | State |
|---|---|---|
| P1 | Auth, roles, profiles, admin | Merged. Waits on sign-in settings and your sign-off. |
| P2 | Courses, video, progress | Open PR #3. Builder, live links and assignments still to come. |
| P3 | Razorpay, GST invoices | Not started. |
| P4 | Exams, coding tests, auto-grading | Not started. |
| P5 | Scores, leaderboards, certificates | Not started. |
| P6 | Referrals, commissions, payouts | Not started. |
| P7 | Hardening, rate limits, production | Not started. |

Each phase runs the same loop: Rishi approves the phase → a Claude task thread builds it on a branch (migration, code, tests, docs) → draft PR with CI and a Vercel preview → Rishi reviews and merges → migration applied to `ai-academy-dev`, test site updates from `main` → Rishi tests and signs off → next phase. Production (`ai-academy-prod`, domain) comes at Phase 7.

| Who | Does |
|---|---|
| Rishi | Approves each phase, merges PRs, tests the site, and does every dashboard sign-in and money or legal step (Razorpay, GST, Google). |
| Claude, main channel | Keeps the plan and memory, starts one task thread per job and tells you what needs you. |
| Claude, task threads | Each does one job on its own branch: migration, code, tests and docs, then a draft PR. |
| GitHub | sagebold99-gif/Ai-academy is the one source of truth. main is what the test site runs. |
| Vercel | Builds the test site from main and a preview link for each PR. |
| Supabase | ai-academy-dev for testing now, ai-academy-prod at Phase 7. |

One owner account (Boldsage) holds the GitHub repo, Vercel and Supabase. Claude pushes as `rushipanchal2`, a collaborator.

## Decisions waiting

1. **Separate services or modules inside the web app?** I suggest one schema per area (lms, billing, exams…) but running inside the web app until load needs a split. It fits free hosting and needs only a small change to PR #3, moving its tables into an lms schema. Decide before Phase 3.
2. **Video provider** Cloudflare Stream or Bunny. Needed to finish Phase 2 with paid, signed video.
3. **Production hosting** Your own server with Caddy, as in docs/deploy.md, or a paid Vercel plan. Needed before Razorpay goes live.
