# Roadmap and status

Single unified SaaS for the AI Academy: users and RBAC, Razorpay payments with GST invoices, LMS, exams and
certificates, referrals and payouts. Stack: Next.js (App Router, TypeScript), Tailwind + shadcn/ui, Supabase
(Postgres + RLS + Auth), Razorpay, Cloudflare Stream or Bunny, Resend, Vercel / Docker.

Everything lives under one owner account: GitHub `sagebold99-gif` (this repo, `sagebold99-gif/Ai-academy`), Vercel
`sagebold99-3558` (Hobby) and the Supabase org Boldsage. First version uses free tiers only; a server and domain come
in a later phase.

Each phase ships migration → server actions / API → UI → verification checklist, and the next phase starts only
after the owner approves the current one.

_Last updated: 2026-12-18_

## Phases
| Phase | Scope | Status |
|---|---|---|
| P1 | Auth (email OTP, Google), RBAC (student, instructor, admin, affiliate), profiles (GSTIN, state), admin shell, audit log | Merged (PR #1). Migrations applied to `ai-academy-dev`. Awaiting owner testing on the test deploy. |
| P2 | Course builder, modules, video player, live session links, assignments, progress tracking | Approved by the owner 2026-12-18; in progress. Earlier draft work is on branch `claude/project-thread-c2emeb` (was PR #3 on the old repo). |
| P3 | Razorpay checkout, HMAC-verified webhooks, coupons, 18% GST invoice PDFs | Not started |
| P4 | Timed MCQ exams, coding / AI assessments, auto-evaluation | Not started |
| P5 | Scoring dashboard, leaderboards, QR-verifiable certificates | Not started |
| P6 | Referral codes, commission ledger, wallet credits, payout approvals | Not started |
| P7 | Hardening, rate limiting, production deploy | Not started |

## Side track C: content engine (AI news to YouTube Shorts and Instagram Reels)
Collects AI news, writes short scripts, renders one 9:16 video per story and posts it as a YouTube Short and an
Instagram Reel after admin approval. Built in this repo (Rishi, 2026-12-18) beside P2 to P6 in its own `content`
schema and `services/content` worker, so it doesn't block them. Full plan and the rules for working alongside the
phase builds: [content-engine/instagram-reels-plan.md](content-engine/instagram-reels-plan.md).

| Stage | Scope | Status |
|---|---|---|
| C0 | Rishi: Instagram professional account + Meta app, Google Cloud project with YouTube Data API (OAuth app in production); free AI key only if not running Llama locally | Plan proposed 2026-12-18; 4 decisions waiting |
| C1 | News in: `content` schema, sources, fetch/de-duplicate/rank/summarise/script jobs, `/admin/content` story list | In review: PR #6 (2026-12-18), now also carries CB; owner setup in `docs/content-engine/c1-news-in.md` |
| CB | Branding agents: LinkedIn and Instagram posts about the academy (facts, picked news, tips) on a weekly schedule, approval queue at `/admin/content/brand`, publisher every 15 minutes | In review in PR #6: PR #16 merged into it (2026-12-19); owner setup in `docs/content-engine/branding-agents.md` |
| C2 | Video + Instagram: native render, quality gate, review and approval, Instagram publish, token refresh | Not started |
| C3 | YouTube: upload the same video, scheduled publishing; old Shorts tool can retire | Not started |
| C4 | Insights, trial Reels, posting-time tuning, "AI news" page on the academy site | Not started |
| C5 | Worker moves to the production server with the other services | Not started (needs P7 hosting) |

## Environments
| Environment | Web | Database / Auth | Status |
|---|---|---|---|
| Local | `pnpm dev` | any Supabase project | see README |
| Free test | Vercel Hobby, https://ai-academy-sepia.vercel.app, see [deploy-vercel-test.md](deploy-vercel-test.md) | `ai-academy-dev` | live from `main` (2026-12-18); Supabase URL config done; email sign-in works by link once PR #3 merges |
| Server test / production | Docker + Caddy over SSH, see [deploy.md](deploy.md) | `ai-academy-dev` / `ai-academy-prod` | not set up (needs a server, domain and GitHub environment secrets) |

Vercel Hobby is for non-commercial use. Before Razorpay goes live (P3 in production), move the web app to the
server path or a paid Vercel plan.

## Open follow-ups
- [ ] Deploy workflow (`.github/workflows/deploy.yml`) on the new repo: GHCR images now publish under `sagebold99-gif`;
      check package permissions once a server exists. Old note: `notifications-image` push to GHCR fails with `denied` (run 50258326919). Likely the
      package `ai-academy-notifications` is not linked to this repo or Actions lacks write access to it
      (GitHub → package settings → Manage Actions access). Blocks only the server path.
- [ ] Migration: revoke `EXECUTE` on trigger functions `handle_new_user`, `handle_user_email_change`,
      `audit_profile_update` from `authenticated` (Supabase advisor; not exploitable but noisy).
- [ ] Index `user_roles.granted_by` (advisor, minor).
- [x] Supabase Auth URL config for `ai-academy-dev` (Site URL, redirect URLs), done 2026-12-18. Email templates need custom SMTP; until then the default link email works via PR #3. See
      [deploy-vercel-test.md](deploy-vercel-test.md#supabase-settings-ai-academy-dev-dashboard).
- [ ] Google OAuth client in Google Cloud, then enable the Google provider in Supabase.
- [ ] Custom SMTP (for example Resend free tier, needs a new account by the owner) for Supabase Auth emails: unlocks the code email template and higher email limits. Needed before inviting real users.
- [ ] Invite `sagebold99@gmail.com` to the Supabase Boldsage org as Owner (org is under the `rushipanchal2` Supabase login today).
- [ ] Run `supabase/bootstrap_admin.sql` for the owner's account after first sign-in.
- [ ] Notifications service has no free host in the Vercel test setup; welcome emails stay in `notify.outbox`.
- [ ] Branch `feat/p1-auth-rbac-admin` (superseded P1 attempt): keep until the owner has tested in test and production.
- [ ] Content engine (track C): Rishi to answer the 4 open decisions in
      [instagram-reels-plan.md](content-engine/instagram-reels-plan.md#12-decisions-waiting-for-rishi).

## Decision log
- 2026-12-19: Rishi asked for two more features: a LinkedIn branding agent and an Instagram branding agent with the
  whole system automated. Built as track C stage CB on the C1 worker; every post waits for admin approval unless an
  admin turns on auto-approve (off by default).
- 2026-12-18: Track C stage C1 started. Summaries and scripts use a local Llama model or a free API key, no paid
  key (Rishi). The worker speaks the OpenAI-compatible chat format, so either works without code changes.
- 2026-12-18: Instagram Reels from the AI news feed planned as side track C (own schema and worker, official
  Instagram API with Instagram login, human approval on every Reel). Plan only; awaiting Rishi's decisions.
- 2026-12-18: Track C widened on Rishi's word to build the whole chain in this repo: news extraction, scripts, one
  9:16 render, YouTube Shorts (Data API v3) and Instagram Reels, with rules for working alongside the P2 to P6 build.
- 2026-12-18: Repo moved from `rushipanchal2/Ai-academy-` to `sagebold99-gif/Ai-academy` with all branches and full
  history (heads identical). Old repo left untouched. Old PRs #3 (P2) and #4 (`docs/status.md`) exist only as branches
  here (`claude/project-thread-c2emeb`, `feature/docs-project-status`); reopen them as PRs when needed.
- 2026-12-18: Vercel project `ai-academy` on Hobby, function region `bom1` (Mumbai) to sit next to `ai-academy-dev`.
- 2026-12-18: P1 kept from PR #1 (monorepo, `audit_log`); the parallel P1 branch was not merged.
- 2026-12-18: Free test environment on Vercel Hobby against `ai-academy-dev` until a server and domain exist.
