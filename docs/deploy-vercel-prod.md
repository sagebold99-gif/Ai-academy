# Production on Vercel Hobby (free)

_Decided 2026-12-21, 10:40 PM IST: Rishi, "Vercel's free plan is only choice for now". Google Cloud billing could not
be set up, so production moves off Cloud Run. Rishi also said everything here is private and non-commercial, which is
what Vercel Hobby allows. At 10:43 PM IST Rishi said to use the Supabase projects already connected and carry on, so
production uses `ai-academy-prod` and the test site stays on `ai-academy-dev` (the earlier plan to move to
`eavcyvnrwrgkcunjqaxx` is on hold)._

Production is a **second Vercel project** next to the test site, in the same Vercel account (`sagebold99-3558`) and
built from the same repo. The two never share settings, variables or a database.

| | Test site | Production |
|---|---|---|
| Vercel project | `ai-academy` | `ai-academy-prod` (created 2026-12-21) |
| Address | https://ai-academy-sepia.vercel.app | https://ai-academy-prod.vercel.app |
| Builds | paused; Git builds show as blocked | every push to `main` goes live on its own (since 2026-12-22, 5:12 PM IST); no previews |
| Database | `ai-academy-dev` (`dcqwtkahhvyiguhbsack`) | `ai-academy-prod` (`svspqgjnfktwywpcgcta`): all 19 migrations and the seed, intro course published, paid courses drafts, no users (checked 2026-12-21) |
| Who can open it | anyone with the address | anyone with the address; only invited people can sign up (see step 4 below) |

## One live app (2026-12-21, 11:05 PM IST)

Rishi chose the production site as the only live app ("Production site", "make sure all features till today are up
in production"). Done the same night:

- Production promoted to the newest `main` build (`99b4d9c`).
- All three courses published on `ai-academy-prod`: Intro to LLM Engineering (free), Shipping RAG to Production and
  Agentic System Design (₹1,50,000 + GST each). Both status changes are in `audit_log`.
- The test site (Vercel project `ai-academy`, https://ai-academy-sepia.vercel.app) is **paused**, not deleted; it
  answers "deployment paused". Unpause it in Vercel (project > Settings > General > Resume) if a test site is needed
  again. `ai-academy-dev` is untouched.

### What is on in production and what still needs a setup step

| Feature | State | Step to turn it on |
|---|---|---|
| Email-link sign-in, roles, profiles | On, but sign-in links land on `localhost:3000` until the Auth URL is set | Rishi: `ai-academy-prod` > Authentication > URL Configuration, Site URL `https://ai-academy-prod.vercel.app`, redirect `https://ai-academy-prod.vercel.app/**` |
| Admin area, course builder, Inbox, Agent team page | On for admins | Rishi's account needs the admin role (`supabase/bootstrap_admin.sql`) |
| Courses, lessons, quizzes, exams, certificates, leaderboards, referrals | On | |
| Checkout by manual UPI with GST invoices | On (paid courses are published) | Seller name, GSTIN and state in Admin > Billing; terms, privacy and refund pages are still to be written |
| Google, GitHub, LinkedIn sign-in | Off (buttons hidden) | OAuth apps with the `ai-academy-prod` callback, then switch each provider on in `ai-academy-prod` ([social-sign-in.md](social-sign-in.md)) |
| Razorpay | Off on purpose | Vercel Hobby is non-commercial; needs a paid host and Razorpay KYC |
| App emails (welcome, reminders) | Off | The email service has no host here; needs Resend (with a domain) and a scheduled drain job |
| AI news, videos, Reels, Shorts, insights, agent digest, weekly planner, learning team | Off | GitHub secret `CONTENT_DATABASE_URL` for `ai-academy-prod` (`content_app` role) plus each guide's keys ([content-engine](content-engine/), [automation](automation/)) |
| Nightly backups | Off | GitHub secrets `BACKUP_DATABASE_URL` (prod) and `BACKUP_PASSPHRASE` |

## One environment, auto go-live (2026-12-22, 5:12 PM IST)

Rishi asked that all changes deploy to one environment, and chose "Go live". Done:

- Why deploys looked blocked: **Auto-assign Custom Production Domains** was off on `ai-academy-prod`, so six `main`
  builds (`c972c67` to `54c283a`, PR #64, #67, #69) were ready but staged, and the live site stayed on `cc00bf6`
  (PR #63). The red **Vercel – ai-academy** status on every push comes from the paused test project, which blocks
  each Git build. It is not the production build.
- The PR #69 build (`54c283a`) was promoted; `/api/health` answered `{"ok":true}`.
- **Auto-assign Custom Production Domains** is now on, so every merge to `main` goes live as soon as its build is
  ready. There is no staging step any more: `ai-academy-prod` is the one environment.
- Still open (Rishi): to stop the red status, open Vercel > `ai-academy` > Settings > Git > **Disconnect**, or delete
  the paused project. Neither changes production.
- A merge with a new migration goes live before the migration runs. Run db-migrate-prod (or apply it through the
  Supabase connector on Rishi's word) right after merging, or merge the migration first.

## Why a second project

- Production gets its own Supabase settings. With one project, the test site and production would have to be the
  "preview" and "production" sides of it, and the test site's address would change.
- Until 2026-12-22 production waited for approval: **Auto-assign Custom Production Domains** was off, so each `main`
  build was staged until someone pressed **Promote**. It is now on (see above), so merging to `main` is the approval.
- Rollback is one press: Deployments > the previous production deployment > **Instant Rollback**. Hobby can roll back
  only to the deployment just before the current one; for anything older, promote that older deployment instead.

## Project settings (`ai-academy-prod`)

| Setting | Value |
|---|---|
| Git repository | `sagebold99-gif/Ai-academy`, production branch `main` |
| Root Directory | `apps/web`, files outside the root directory included (the build needs `packages/shared`) |
| Build Command | `cd ../.. && turbo run build --filter=@academy/web` (same as the test site) |
| Node.js | 22.x |
| Function region | `bom1` (Mumbai) |
| Preview deployments | off (the test project already builds previews) |
| Auto-assign Custom Production Domains | **on** since 2026-12-22 (every `main` build goes live) |
| Ignored Build Step | none (cleared 2026-12-21 after Rishi's "Deploy now"); every `main` push builds and goes live |
| Deployment Protection | Vercel's default: the production address is public, per-deployment addresses ask for a Vercel login |

### Environment variables (Production only)

| Name | Value | State |
|---|---|---|
| `NEXT_PUBLIC_SITE_URL` | `https://ai-academy-prod.vercel.app` (change it when a domain is added, then redeploy) | set 2026-12-21 |
| `NEXT_PUBLIC_SUPABASE_URL` | `https://svspqgjnfktwywpcgcta.supabase.co` | set 2026-12-21 |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | `sb_publishable_3VxzOcYWJ6A5niegfK_gRg_1hK1BGjv` (`ai-academy-prod`; public, RLS is the boundary) | set 2026-12-21 |

Not set yet: `SUPABASE_SECRET_KEY`, `TUTOR_HUB_URL` and `TUTOR_HUB_KEY` (the instant tutor, [automation/instant-tutor.md](automation/instant-tutor.md); the video preview also uses the secret key). Not set on purpose: all `RAZORPAY_*` values
(no payments on production; test keys would unlock real course access), `APP_ENV` and `INTERNAL_HMAC_SECRET` (those
belong to the email service, which has no host here). Never point production at `ai-academy-dev`.

## Steps to the first production deploy

| # | Step | Owner | Notes |
|---|---|---|---|
| 1 | Create `ai-academy-prod` with the settings above | C | **Done 2026-12-21.** |
| 2 | Production database ready: all migrations and the seed in `ai-academy-prod`, paid courses drafts | C | **Done 2026-12-21** (morning, checked again 10:45 PM IST). |
| 3 | Put the two Supabase values above into the Vercel project | C | **Done 2026-12-21.** |
| 4 | `ai-academy-prod` > Authentication > URL Configuration: Site URL `https://ai-academy-prod.vercel.app`, redirect URLs `https://ai-academy-prod.vercel.app/**`. For invite-only: Sign In / Providers > turn off "Allow new users to sign up", then invite people from Authentication > Users > Invite user. Turn on the leaked-password check. | R | Claude has no tool for Auth settings. |
| 5 | First production build of `main` and **Promote** | C on Rishi's yes | **Done 2026-12-21, 10:49 PM IST** (Rishi: "Deploy now"): `main` at `13cd352` live; `/api/health` ok, `/dashboard` sends to sign-in, `/courses` lists only the free intro course. |
| 6 | Smoke test: `bash scripts/smoke-test.sh https://ai-academy-prod.vercel.app` and `/api/health` | C if reachable, else R | |
| 7 | Rishi signs up (or sends an invite to their own email), then `supabase/bootstrap_admin.sql` with that email | R, C runs the SQL on R's word | |
| 8 | Click through sign-in, enrol, lesson, quiz with the free course | R | |
| 9 | Backups: `BACKUP_DATABASE_URL` (Session pooler string of `ai-academy-prod`) and `BACKUP_PASSPHRASE` as GitHub secrets; Actions > db-backup > Run workflow once | R | Before inviting anyone. |
| 10 | Invite the first few people | R | |

## Each later release

1. Merge to `main`. `ai-academy-prod` builds it and it goes live when the build is ready (no test site, no promote).
2. Check the build finished: the **Vercel – ai-academy-prod** status on the commit, or Vercel > Deployments.
3. New migration files? Back up first (db-backup), then apply them to the production database (db-migrate-prod with
   `PROD_DATABASE_URL` pointing at `ai-academy-prod`, or Claude through the Supabase connector on Rishi's word).
4. If something is wrong, Instant Rollback in Vercel (see above).
5. Smoke test.

## What Vercel Hobby doesn't cover

- **Emails from the app** (welcome and course emails): the email service (`services/notifications`) ran on Cloud Run.
  On this setup sign-in emails still work (Supabase sends them), but app emails wait in `notify.outbox`. A free fix,
  when needed: a scheduled GitHub Actions job that runs the service with `WORKER_MODE=drain` every 15 minutes.
- **Payments**: Hobby is for non-commercial use only. Before real money, move to Vercel Pro or another host.
- **Limits** worth knowing: one build at a time across both projects, 100 deployments a day, Supabase's built-in
  sender allows only a few sign-in emails an hour (Resend fixes that, with a domain).
- **Custom domain**: can be added to `ai-academy-prod` later (Settings > Domains); see [custom-domain.md](custom-domain.md).

## Cloud Run

The Cloud Run workflow (`deploy-cloudrun.yml`) stays in the repo but is parked: it skips on every push while the
variable `GCP_PROJECT_ID` is empty. Leave that variable empty. [cloud-run.md](cloud-run.md) is kept for when a paid
host is needed.
