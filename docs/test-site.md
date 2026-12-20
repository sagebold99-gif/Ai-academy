# Test site: sign-in and what to test

_Last updated 2026-12-20, 2:55 AM IST._

Test site: https://ai-academy-sepia.vercel.app (Vercel Hobby, built from `main`). Test database: `ai-academy-dev`.

## Sign-in

| Way in | Works? | Notes |
|---|---|---|
| Email sign-in link | Yes | Last checked in the auth logs on Dec 19 (sagebold99@gmail.com signed in at 7:18 PM IST). Open the link in the same browser where you asked for it. |
| Continue with GitHub / LinkedIn | No | Buttons are on `main` (PR #32) and stay hidden until each provider is switched on in Supabase. Steps in [social-sign-in.md](social-sign-in.md). |
| Continue with Google | No | Google is switched off in Supabase for `ai-academy-dev`. Supabase answered every Google try on Dec 19 with "provider is not enabled". |

Why the email link has to be opened in the same browser: without a custom email sender, Supabase sends its default
link, which uses the PKCE flow. The browser that asked for the link holds a one-time verifier cookie. Opening the
link somewhere else (another device, or a phone mail app's built-in browser) can't finish the sign-in. On Dec 19 one
sign-up link failed this way (`bad_code_verifier`).

Since `fix/login-google-off-and-link-errors`, the login page:

- hides the Google button while Google is off in Supabase (read from Supabase's public auth settings, cached 60 s),
  and the button comes back by itself once Google is switched on;
- says "Email me a sign-in link" instead of "Email me a code";
- tells you why a link failed: expired or already used, opened in another browser, or another problem.

### Turning on Google sign-in (owner's step)

1. In Google Cloud (the project planned for Cloud Run works), open APIs & Services > OAuth consent screen and
   set it up as External with the app name and a support email.
2. Credentials > Create credentials > OAuth client ID > Web application.
   Authorised redirect URI: `https://dcqwtkahhvyiguhbsack.supabase.co/auth/v1/callback`.
3. In Supabase, `ai-academy-dev` > Authentication > Sign In / Providers > Google: switch on, paste the client ID
   and client secret, save.
4. Reload the test site's login page. The Google button shows again within a minute.

Redirect URLs in Supabase already allow `https://ai-academy-sepia.vercel.app/**`, so nothing else changes.

## Which database the test site uses

**Now (2026-12-20, 12:46 PM IST):** back on `ai-academy-dev`. Both Vercel variables were set to
`ai-academy-dev` and `main` was redeployed. The history below explains the earlier switch.

On 2026-12-20 at 2:17 AM IST, a sign-in on the test site sent its email from Supabase project
`eavcyvnrwrgkcunjqaxx` (the old repo's "ai-academy-test", on another Supabase login), not `ai-academy-dev`.
So the Vercel variables `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` now point there.
That project isn't in the Boldsage org, so this repo's migrations, the admin accounts and the checks above don't
reach it, and enrolling there fails. To go back to `ai-academy-dev` (the owner's choice on 2026-12-19):

1. Vercel > ai-academy > Settings > Environment Variables: set `NEXT_PUBLIC_SUPABASE_URL` to
   `https://dcqwtkahhvyiguhbsack.supabase.co` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` to `ai-academy-dev`'s
   publishable key (Supabase > ai-academy-dev > Project Settings > API Keys).
2. Deployments > the latest production deployment > Redeploy (the values are built into the app).

## What's ready to test

`ai-academy-dev` has 5 of its 12 updates (000100 to 000500). The other 7 (000600 to 000800, the content
migrations 20261218090000 and 20261219100000, 000900 and 001000) are applied by the `db-migrate-dev` workflow once
the `DEV_DATABASE_URL` repo secret is set, or one by one through the Supabase approval prompt.

Works now, on `ai-academy-dev`:

- Sign-up, sign-in by email link, sign-out, profile page.
- Admin area: users, roles, suspend (both test accounts are admins).
- Course catalogue, learning paths, course pages.
- Course builder: modules, lessons, quizzes, publishing.
- Free enrolment, lessons, quizzes and progress.
- Live sessions and assignments (submit, grade, return).
- Timed exams (000500).

Shows empty or fails until the remaining updates are applied:

- Scores and certificates, including certificate checks (000600).
- Referrals, commissions and payouts (000700).
- Checkout, coupons, GST invoices, manual UPI and refunds (000800). Razorpay also needs its test keys.
- AI news and branding agents under /admin/content (content migrations).
- Course leaderboards (000900).
- Database rate limits and the refund webhook (001000). Until then, rate limits are skipped, not enforced.
