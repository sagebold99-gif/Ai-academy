# Accounts of record

**Rule:** every service, login and paid plan for AI Academy belongs to one owner account: the **sagebold99**
Google (Gmail) account, with GitHub user **`sagebold99-gif`** and Vercel account **`sagebold99-3558`**. Free tiers
for the first version; a server and domain come in a later phase. Any new service (Google Cloud, Resend, Razorpay,
YouTube, Instagram/Meta, domain registrar, server host) is created by signing up with the sagebold99 Google account.

This repository is public, so the full email address is not written here. Use the sagebold99 Gmail address wherever a
step below says "the owner email".

_Last checked: 2026-12-19._

## Status by service
| Service | What | Account today | On sagebold99? |
|---|---|---|---|
| GitHub | repo `sagebold99-gif/Ai-academy` (public, default `main`) | owner `sagebold99-gif` | Yes |
| GitHub Actions / GHCR | CI, image registry `ghcr.io/<owner>/ai-academy-*` | follows the repo owner (`GITHUB_REPOSITORY_OWNER`) | Yes |
| Vercel | project `ai-academy`, Hobby, https://ai-academy-sepia.vercel.app | `sagebold99-3558`, linked to GitHub `sagebold99-gif` | Yes |
| Supabase | org "Boldsage Private Limited" (Free): `ai-academy-dev`, `ai-academy-prod` | Supabase login made with GitHub `rushipanchal2` | **No**: step 1 |
| Supabase `eavcyvnrwrgkcunjqaxx` ("ai-academy-test") | named as the test database only in the old repo (Dec 19); this repo still tests on `ai-academy-dev` | another Supabase login, not in the Boldsage org | Not used: on 2026-12-19 the owner chose to keep `ai-academy-dev` as the test database |
| Claude's GitHub link | pushes branches and opens PRs | `rushipanchal2`, added as a collaborator | **No**: step 2 |
| Claude's Supabase link | applies migrations, reads advisors | same Supabase login as the org | **No**: step 3 (after step 1) |
| App admin on the test site | first `admin` in `ai-academy-dev` (`supabase/bootstrap_admin.sql`) | none yet; the only user is a personal Gmail account (student) | **No**: step 4 |
| Old repo `rushipanchal2/Ai-academy-` | earlier copy, public, still has branch `feat/p1-auth-rbac-admin` | `rushipanchal2` | **No**: step 5 (later) |
| Supabase Auth email sender | built-in sender today; Resend (custom SMTP) later | n/a | Create Resend under sagebold99 |
| Google Cloud | project "AI ACEDEMY", id `ai-acedemy`, number `395335161231`; Cloud Run in `asia-south1` (docs/cloud-run.md) | created 2026-12-19 by Rishi; owning Google login not recorded here | Check: should be sagebold99 |
| Google OAuth (Sign in with Google) | Google Cloud OAuth client | not created yet | Create under sagebold99 |
| GitHub OAuth app (Sign in with GitHub) | OAuth app `AI Academy (test)`, callback on `ai-academy-dev` ([social-sign-in.md](social-sign-in.md)) | not created yet | Create under GitHub `sagebold99-gif` |
| LinkedIn app (Sign in with LinkedIn) | LinkedIn developer app with "Sign In with LinkedIn using OpenID Connect"; needs a LinkedIn company Page | not created yet | Create with the sagebold99 LinkedIn login |
| Razorpay | test keys, later live account (business KYC) | not created yet | Create under sagebold99 |
| Content engine (YouTube, Instagram/Meta) | see the content engine plan | not created yet | Create under sagebold99 |

The `EMAIL_FROM` value (`noreply@<domain>`) is a sending address on the future domain, not a login, so it stays a
placeholder until the domain exists.

## Steps to finish the move (owner only)
These change who can sign in to or own a service, so the owner does them; nothing here is automated.

1. **Supabase org to sagebold99.** Sign in to https://supabase.com/dashboard with GitHub `rushipanchal2` →
   organization "Boldsage Private Limited" → **Team** → **Invite** the owner email with role **Owner**. Accept the
   invite while signed in to Supabase as `sagebold99-gif` (the invite must match that login's email). Check that
   both projects show under the new login. Optional later: remove `rushipanchal2` from the org team.
2. **Claude's GitHub link to `sagebold99-gif`.** On github.com as `rushipanchal2`: Settings → Applications →
   Authorized OAuth Apps → revoke Claude. Then sign in to github.com as `sagebold99-gif` and connect GitHub in Claude
   (https://claude.ai/connect-github), and install the Claude GitHub app on `sagebold99-gif/Ai-academy` only.
   After that, `rushipanchal2` can be removed as a collaborator (repo Settings → Collaborators). Note: this link is
   shared by all of the owner's Claude chats, so other projects on `rushipanchal2` repos would lose push access.
3. **Claude's Supabase link.** After step 1, disconnect and reconnect the Supabase connector in Claude while signed in
   to Supabase as `sagebold99-gif`.
4. **Admin account.** Sign up on the test site with the owner email, then run `supabase/bootstrap_admin.sql` in the
   `ai-academy-dev` SQL editor with that email in place of `YOUR_EMAIL_HERE`. Repeat on `ai-academy-prod` when
   production goes live.
5. **Old repo.** When the owner has finished testing (see the note on `feat/p1-auth-rbac-admin` in the roadmap),
   archive `rushipanchal2/Ai-academy-` (Settings → Archive) so nobody pushes there by mistake. Archive, don't delete.

When a step is done, update the table above and the date.
