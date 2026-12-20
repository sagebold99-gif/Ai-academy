# Sign in with GitHub and LinkedIn

_Added 2026-12-20 (branch `feat/social-sign-in-linkedin-github`)._

The login page offers **Continue with Google**, **Continue with GitHub** and **Continue with LinkedIn** next to the
email sign-in link. Each button shows only while that provider is switched on in Supabase, so nothing breaks while
a provider is still being set up. Today all three are off on `ai-academy-dev`, so the page looks the same as before
until the owner finishes the steps below.

## How it works

| Piece | Where | What it does |
|---|---|---|
| Buttons | `apps/web/src/app/login/login-form.tsx` | One button per switched-on provider, in the order Google, GitHub, LinkedIn. |
| On/off check | `apps/web/src/lib/auth/providers.ts` | Reads Supabase's public `/auth/v1/settings` (cached 60 s). `external.github` and `external.linkedin_oidc` decide the buttons. If the settings can't be read, the buttons show. |
| Start | `apps/web/src/app/login/actions.ts` | `signInWithOAuth({ provider })` with `redirectTo = NEXT_PUBLIC_SITE_URL/auth/callback`. Checks the provider is still on first. |
| Return | `apps/web/src/app/auth/callback/route.ts` | Exchanges the code for a session. A cancelled sign-in or an account with no verified email comes back to `/login` with a plain message. |
| New account | `supabase/migrations/20261222000100_auth_social_profile.sql` | Same student role and profile as an email sign-up. Takes the name (GitHub username if no display name) and photo (LinkedIn sends it as `picture`). |

No app variable is needed: switching a provider on or off in Supabase shows or hides its button within a minute,
with no Vercel or Cloud Run change and no redeploy.

Supabase's provider names are `github` and `linkedin_oidc`. The old `linkedin` provider was retired by Supabase in
January 2024 and must not be used.

People who sign in with GitHub or LinkedIn using the same verified email as an existing account land in that same
account (Supabase links the identities), so they keep their courses and roles.

## Owner's steps, in order

Everything here is a sign-in to a dashboard, so the owner does it. Use the sagebold99 accounts, as in
[accounts.md](accounts.md).

The callback address for `ai-academy-dev` is:

```
https://dcqwtkahhvyiguhbsack.supabase.co/auth/v1/callback
```

(Supabase shows the same address under Authentication > Sign In / Providers > GitHub or LinkedIn > Callback URL.)

### 1. GitHub OAuth app

1. Signed in to GitHub as `sagebold99-gif`, open Settings > Developer settings > OAuth Apps > **New OAuth App**.
2. Application name: `AI Academy (test)`. Homepage URL: `https://ai-academy-sepia.vercel.app`.
3. Authorization callback URL: the callback address above. Leave **Enable Device Flow** off.
4. Register, copy the **Client ID**, then **Generate a new client secret** and copy it (GitHub shows it once).

### 2. LinkedIn app

1. Open the LinkedIn Developer portal (linkedin.com/developers/apps) and choose **Create app**. LinkedIn asks for a
   LinkedIn company Page to attach the app to; use the AI Academy page, or create one first.
2. App name `AI Academy`, add the logo, save.
3. Products tab: request **Sign In with LinkedIn using OpenID Connect** (self-serve, usually approved at once).
4. Auth tab: under **Authorized redirect URLs for your app**, add the callback address above. Check that the
   scopes `openid`, `profile` and `email` are listed.
5. Copy the **Client ID** and **Primary Client Secret** from the Auth tab.

### 3. Switch them on in Supabase

1. Supabase dashboard > project `ai-academy-dev` > Authentication > Sign In / Providers.
2. **GitHub**: switch on, paste the GitHub client ID and secret, Save.
3. **LinkedIn (OIDC)**: switch on, paste the LinkedIn client ID and secret, Save. (Not the plain "LinkedIn" entry,
   if the dashboard still lists one.)
4. Authentication > URL Configuration already allows `https://ai-academy-sepia.vercel.app/**`, so nothing changes
   there for the test site.

### 4. Apply the profile update to the dev database

Migration `20261222000100_auth_social_profile.sql` lands with the other pending dev migrations: the
`db-migrate-dev` workflow applies it once the `DEV_DATABASE_URL` secret is set (see [STATUS.md](STATUS.md)).
Sign-in works without it; only LinkedIn photos, GitHub usernames as names and the 120-character name cut wait on it.

### 5. Test

Open https://ai-academy-sepia.vercel.app/login. The GitHub and LinkedIn buttons show within a minute of step 3.
Sign in with each; you should land on the dashboard as a student, with your name on the profile.

## Production (later)

The callback goes to Supabase, not to the app, so each Supabase project needs its own entry:

- **GitHub** allows one callback URL per OAuth app: create a second app, `AI Academy`, with the callback of
  `ai-academy-prod` and the production homepage.
- **LinkedIn** allows several redirect URLs: add the `ai-academy-prod` callback to the same app.
- Switch both on in `ai-academy-prod` and add the production site (Cloud Run address, later the domain) with
  `/**` to its redirect URLs.

## Troubleshooting

| What you see | Why | Fix |
|---|---|---|
| No GitHub or LinkedIn button | Provider is off in Supabase, or switched on less than a minute ago | Step 3, then reload after a minute |
| "We couldn't get a verified email address from that account" | The GitHub account has no verified email (or LinkedIn returned none) | Verify an email on GitHub, or use the email link |
| "Sign-in was cancelled" | Cancel was pressed on GitHub or LinkedIn | Try again |
| GitHub shows a `redirect_uri` error | Callback URL in the GitHub app doesn't match | Paste the exact callback address from step 1 |
| LinkedIn shows a `redirect_uri` error | Callback not added on the Auth tab | Step 2.4 |
