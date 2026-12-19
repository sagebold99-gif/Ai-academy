# Free test environment: Vercel Hobby + Supabase free

A zero-cost preview of `apps/web` for clicking through each phase before the server-based pipeline in
[deploy.md](deploy.md) is set up. It runs only the web app; `services/notifications` is not deployed here, so
`notify.outbox` rows stay `pending` and no welcome emails go out beyond Supabase Auth's own emails.

| | |
|---|---|
| Host | Vercel Hobby (free, personal and non-commercial use only; move to the server path or Vercel Pro before taking payments) |
| Database / Auth | Supabase `ai-academy-dev` (`dcqwtkahhvyiguhbsack`, ap-south-1, free tier) |
| Branch | `main` → production deployment of the Vercel project; other branches → preview deployments |
| Accounts | One owner account for everything: GitHub `sagebold99-gif`, Vercel `sagebold99-3558` (Hobby), Supabase org Boldsage |
| Repo | `sagebold99-gif/Ai-academy` (moved from `rushipanchal2/Ai-academy-` on 2026-12-18 with all branches and history) |
| URL | https://ai-academy-sepia.vercel.app |

Live URL: https://ai-academy-sepia.vercel.app (Vercel project `ai-academy`, function region `bom1` Mumbai, next to the database)

## Vercel project settings
Project `ai-academy` in the `sagebold99-3558` Vercel account is linked to `sagebold99-gif/Ai-academy`. Every push to
`main` deploys production; every other branch and PR gets a preview. To recreate it, import the repo at
https://vercel.com/new (the Vercel GitHub app needs access to this repo only).

| Setting | Value |
|---|---|
| Framework preset | Next.js |
| Root Directory | `apps/web` (keep "Include files outside the root directory" on: the build needs `packages/shared`) |
| Build Command | `cd ../.. && turbo run build --filter=@academy/web` (builds `@academy/shared` first via `^build`) |
| Install Command | default (pnpm, detected from `pnpm-lock.yaml`) |
| Output Directory | default |
| Node.js | 22.x |
| Function region | `bom1` (Mumbai) |

`output: "standalone"` in `next.config.ts` is for the Docker image; Vercel ignores it.

### Environment variables (Production and Preview)
All three are public (inlined at build time); RLS is the security boundary. Never add the service-role key.

| Name | Value |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | `https://dcqwtkahhvyiguhbsack.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | `sb_publishable_h_0faX3AtnpdzJxlJl0nnA_GCTv82uY` |
| `NEXT_PUBLIC_SITE_URL` | `https://ai-academy-sepia.vercel.app` (production alias; changing it needs a redeploy) |

Deployment Protection (Vercel Authentication, standard) is on: preview and per-deployment URLs ask for a Vercel
login; the production alias above is public. Preview deployments get their own URLs but still use `NEXT_PUBLIC_SITE_URL` for auth redirects, so the email
link always lands on the production alias. Test sign-in on the production alias.

## Supabase settings (ai-academy-dev dashboard)
Auth settings are not in the migrations; set them once in the dashboard. Status on 2026-12-18: items 1 and 3 done.

Who can open the dashboard: the Boldsage org (Free plan, projects `ai-academy-dev` and `ai-academy-prod`) belongs to
the Supabase login made with GitHub `rushipanchal2`. The Supabase login for `sagebold99@gmail.com` has no
organizations yet. To finish the one-account setup, invite `sagebold99@gmail.com` to Boldsage as Owner
(Organization → Team).

1. **Authentication → URL Configuration** (done 2026-12-18)
   - Site URL: `https://ai-academy-sepia.vercel.app`
   - Redirect URLs: `https://ai-academy-sepia.vercel.app/auth/callback`, `https://ai-academy-sepia.vercel.app/auth/confirm`,
     `https://ai-academy-sepia.vercel.app/**`, and `http://localhost:3000/**` for local dev.
2. **Authentication → Emails → Templates**: on the free built-in sender, Supabase does not allow editing templates
   ("Set up custom SMTP to edit templates"). The default Magic Link and Confirm signup emails contain only a link
   (`{{ .ConfirmationURL }}`, no code). With the PKCE flow that link lands on `/auth/confirm?code=…`, which the app
   handles since PR #3 (merged; sign-up and sign-in tested on the live link 2026-12-19). So on the test link: **sign in by opening the link in the email**, in the same browser where
   you asked for it. The code box on the login page only helps once custom SMTP and this template are in place:
   ```html
   <h2>Your AI Academy sign-in code</h2>
   <p>Enter this code: <strong>{{ .Token }}</strong></p>
   <p>Or <a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email">sign in with this link</a>.</p>
   ```
   Use it for both **Magic Link** (existing users) and **Confirm signup** (first sign-in creates the user).
3. **Authentication → Sign In / Providers** (checked 2026-12-18): Email on, sign-ups allowed, Confirm email on.
   Google stays off until a Google Cloud OAuth client exists (the Google button will error until then).

Free-tier limits that matter for testing: Supabase's built-in email sender allows only a few auth emails per hour
and is meant for testing. Add a custom SMTP (Resend) before inviting real users. Free Supabase projects pause after
a week without activity; restore from the dashboard.

## Smoke test after each deploy
1. `GET /api/health` → 200.
2. Anonymous `/dashboard` → redirected to `/login?next=/dashboard`.
3. Sign up with a new email: code arrives, wrong code rejected, right code lands on `/dashboard`.
4. `profiles` row and `student` role exist; `audit_log` has `user.signed_up`.
5. Sign out, sign in again with a fresh code.
6. Optional: run `supabase/bootstrap_admin.sql` for your email, then check `/admin`.

## Rollback
Vercel dashboard → Deployments → pick the previous production deployment → Promote. Schema changes are not
rolled back by this; migrations stay forward-only.
