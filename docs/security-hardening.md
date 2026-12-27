# Production hardening (NOW items, 2026-12-27)

Rishi asked on 2026-12-27 to build the NOW part of the production-readiness plan (13 items). This page covers the
seven security items: what is in the code, what was already there, and the steps that are Rishi's (Cloudflare,
Vercel, R2 and the production database). The six experience items are in [ux-polish.md](ux-polish.md).
Everything here costs nothing: Cloudflare Free, Vercel Hobby and the existing Supabase projects.

## What each item became

| # | Item | Status | Where |
| - | ---- | ------ | ----- |
| 1 | Cloudflare WAF and DDoS | Steps for Rishi below (dashboard settings, not code) | [Cloudflare steps](#cloudflare-steps-rishi) |
| 2 | SSRF guard | Built | `packages/shared/src/safe-fetch.ts`, used by news feed fetching |
| 3 | Signed expiring video links | Built, live once the R2 key is set | `apps/web/src/app/api/video/[lessonId]/route.ts`, `apps/web/src/lib/video/` |
| 4 | Same sign-in answers | Built (most was already there) | `apps/web/src/app/login/actions.ts` |
| 5 | Admin gateway | Built; Cloudflare Access is an optional second lock | `apps/web/src/lib/supabase/proxy.ts` |
| 6 | Audit log | Hash chain added (the table, viewer and most writes were already there) | migration `20270101100000_security_hardening.sql` |
| 7 | Per-person limits | Built, all changeable from Vercel | `apps/web/src/lib/limits.ts` |
| - | Cashfree webhook signature and idempotency | Already built (checked, nothing to add) | `apps/web/src/lib/payments/cashfree.ts`, `webhook.ts` |

### 2. SSRF guard

`safeFetch()` is the one way server code fetches an address someone else chose. It allows https only (http only when
a caller asks), the default port only and no `user:password@`. It resolves the host and refuses private, loopback,
link-local (169.254.169.254, the cloud metadata address), carrier-grade NAT, multicast, documentation and IPv6 forms
of all of these (`::ffff:127.0.0.1`, NAT64, 6to4). Redirects are followed by hand, at most 5, and every hop is checked
again. The whole call has a 5 second timeout and the body is capped at 2 MB (news feeds use 3 MB).

Where it is used: the news feed reader in `services/content` (feed addresses are typed by an admin). Ada and the
lesson tutor don't fetch any web address today, so there was nothing to wrap there; any future "read this link"
feature must use `safeFetch`. Tests: `packages/shared/tests/safe-fetch.test.ts` (metadata address, localhost by
name and address, a name that resolves to a private address, redirect to a private host, size cap, timeout) and
`services/content/tests/feed-ssrf.test.ts`.

Limit: Node's fetch looks the name up again when it connects, so a host that changes its DNS answer within those
milliseconds (DNS rebinding) is not fully covered. The fetchers run on GitHub Actions and Vercel, where there is no
private network to reach, which covers the rest.

### 3. Signed video links

Course videos are in the R2 bucket `ai-academy-videos`, and lessons store their public address on
`videos.shipaiacademy.com` (on 2026-12-27: 24 FDE and 12 Data Science lessons). Today anyone who has one of those
addresses can watch or download the video for ever.

Now the lesson player asks `/api/video/<lessonId>`. That route reads the lesson's video under the same database rule
as the lesson page (enrolled learner, staff, or a free-preview lesson) and redirects to an R2 link that stops working
after 10 minutes. When a link runs out mid-video, the player asks again and carries on from the same second, so
bookmarks and long videos keep working. YouTube lessons are unchanged.

Until the R2 read key is in Vercel the route redirects to the old public address, so nothing breaks before setup.
After the key works, Rishi turns off public access on the bucket (steps below), and paid videos can only be watched
through signed links. Free-preview videos keep working because they go through the same route.

### 4. Same sign-in answers

Already there: the email and SMS screens never said whether an account exists, and a wrong code always said "That
code is invalid or has expired." Added: every sign-in answer takes at least about 0.9 seconds (plus a little random
time), so timing doesn't tell either; a limit hit while checking a code gets the same answer as a wrong code; the SMS
answer now reads "If this number is on an account, we sent it a code."

### 5. Admin gateway

The proxy now turns away a signed-in person without the role before any `/admin` page or server action runs (also
`/instructor` and `/affiliate`, which have roles in the same list). Roles are read from the database on each
request, so a removed role stops working at once, and if the roles can't be read the answer is no. Each refused
`/admin` visit is written to the audit log as `admin.access_denied` (at most once a minute per person). The page
layout, every admin action and the database rules still check again.

Cloudflare Access (free for up to 50 people) can add a second lock: an email code from Cloudflare before `/admin`
even loads. It only works when the site goes through the Cloudflare proxy, so it waits on step C1 below.

### 6. Audit log

Already there: an `audit_log` table that the app can't write directly, that refuses UPDATE and DELETE, a viewer at
Admin > Audit log, and entries for role changes, suspensions, orders paid and refunded, payouts, course changes,
certificates, content approvals and settings.

Added by the migration:

- **Hash chain.** Each new entry gets a running number (`chain_seq`), the previous entry's hash and its own SHA-256
  hash. The entries written before the migration are chained once, in order. `verify_audit_chain()` walks the chain
  and names the first entry that was changed or removed. TRUNCATE is refused too.
- **Admin > Audit log** now shows whether the chain is intact and each entry's number.
- **Sign-in code events:** `auth.otp_requested`, `auth.otp_verified`, `auth.otp_failed` and `auth.otp_limited`, with
  the number or email masked (`+91******3210`, `r***@gmail.com`). The database refuses an unmasked value.
- **Denied admin visits:** `admin.access_denied`.
- `scripts/audit/verify-chain.mjs` checks the chain from outside and keeps a file of past newest hashes. The chain
  shows changes; it can't stop someone with the database owner's password from rewriting everything, which is why
  the newest hash is worth copying somewhere else now and then (a private Drive folder is enough).

### 7. Limits

All limits count in the database, fail open (a database hiccup never locks people out) and can be changed with an
environment variable in Vercel. They start generous.

| Limit | Default | Variable |
| ----- | ------- | -------- |
| Tutor and Ada questions per person per hour | 30 | `LIMIT_TUTOR_PER_HOUR` |
| Sign-in codes per phone number or email per hour | 5 | `LIMIT_OTP_PER_TARGET_PER_HOUR` |
| Sign-in codes per IP address per day | 20 | `LIMIT_OTP_PER_IP_PER_DAY` |
| Code checks per IP address per hour | 30 | `LIMIT_OTP_VERIFY_PER_IP_PER_HOUR` |
| Any signed-in form or API call per person per minute | 120 | `LIMIT_API_PER_USER_PER_MINUTE` |

Ada's existing limits (8 a minute, a daily cap by role) stay. Messages say how long to wait ("Please try again in
about 12 minutes."). Phone numbers, emails and IPs are stored only as salted SHA-256 keys; set `RATE_LIMIT_SALT` so
the keys can't be matched back by trying every number.

## Rishi's steps

Each step names the page to open. Steps in the same group go in order; the groups can be done on different days.

### A. Merge and apply the database change

1. Review and merge the security pull request at https://github.com/sagebold99-gif/Ai-academy/pulls.
2. Open https://github.com/sagebold99-gif/Ai-academy/actions/workflows/db-migrate-prod.yml, press **Run workflow**
   with **apply** unticked, and check the list shows `20270101100000_security_hardening.sql` (and
   `20270101000000_shared_tutor_answers.sql` if the experience pull request is merged too).
3. Run it again with **apply** ticked.
4. Open https://shipaiacademy.com/admin/audit and check the line under the title says "Hash chain intact".

Until step 3, the site works as before: the limits and audit events skip themselves quietly and the audit page says
the chain can't be checked yet.

### B. Signed video links (R2)

1. Open https://dash.cloudflare.com/c9c7b53bbfc274af5555177b5fb937ae/r2/api-tokens and press **Create API token**
   (Account API token).
2. Name it `academy-video-read`, choose **Object Read only**, and under **Specify bucket(s)** pick only
   `ai-academy-videos`. Leave TTL as forever (or a year), then press **Create API Token**.
3. Copy the **Access Key ID** and the **Secret Access Key** (the secret is shown only once).
4. Open https://vercel.com/sagebold99-3558/ai-academy-prod/settings/environment-variables and add, for Production:
   - `R2_ACCOUNT_ID` = `c9c7b53bbfc274af5555177b5fb937ae`
   - `R2_ACCESS_KEY_ID` = the Access Key ID
   - `R2_SECRET_ACCESS_KEY` = the Secret Access Key (mark it Sensitive)
   - `RATE_LIMIT_SALT` = any long random text (for item 7; mark it Sensitive)
5. Open https://vercel.com/sagebold99-3558/ai-academy-prod/deployments, open the newest production deployment's
   menu and press **Redeploy** so the new variables load.
6. Sign in as an enrolled test learner, open a paid FDE lesson with a video and check it plays. In the browser's
   address bar for the video (right-click > Copy video address) the link should start with
   `https://c9c7b53bbfc274af5555177b5fb937ae.r2.cloudflarestorage.com/`.
7. Only after step 6 works: open https://dash.cloudflare.com/c9c7b53bbfc274af5555177b5fb937ae/r2/default/buckets/ai-academy-videos/settings,
   and under **Custom Domains** disconnect `videos.shipaiacademy.com` (and turn off the `r2.dev` public URL if it is on).
   Old copied addresses then stop working. To undo, connect the custom domain again on the same page.

Before step 7, check nothing else uses `videos.shipaiacademy.com` directly (the course-video scripts upload through
the S3 API, which keeps working). If something does, leave the domain on: signed links still protect the lesson page,
only the stored addresses stay public.

### C. Cloudflare in front of the site (optional, with care)

The site's DNS is on Cloudflare. Whether `shipaiacademy.com` goes through the Cloudflare proxy (orange cloud) or
straight to Vercel (grey cloud) decides what Cloudflare can do:

- **Grey cloud (DNS only):** Cloudflare's firewall, rate-limit rule and Access do nothing for the site. Vercel's own
  DDoS protection still applies (it is on every Vercel plan), and the app's own limits above still apply.
- **Orange cloud (proxied):** Cloudflare's free managed rules, the rate-limit rule and Access work. Vercel advises
  against putting a proxy in front of it: certificates, Vercel's own firewall and analytics see Cloudflare instead of
  the visitor, and a wrong SSL mode causes endless redirects. It works when set up as below; keep the rollback ready.

If you choose orange cloud:

1. Open https://dash.cloudflare.com/c9c7b53bbfc274af5555177b5fb937ae/shipaiacademy.com/ssl-tls and set
   the encryption mode to **Full (strict)**. (Flexible causes a redirect loop with Vercel.)
2. Open https://dash.cloudflare.com/c9c7b53bbfc274af5555177b5fb937ae/shipaiacademy.com/dns/records. For the
   `shipaiacademy.com` and `www` records that point at Vercel, press **Edit**, switch **Proxy status** to Proxied and
   save. Leave `videos`, `hub`, mail (MX, DKIM, SPF) and any Vercel or Supabase verification TXT records as they are.
3. Open https://vercel.com/sagebold99-3558/ai-academy-prod/settings/domains and check both domains still show
   **Valid Configuration**. Open https://shipaiacademy.com, sign in, and open a lesson.
4. Open https://vercel.com/sagebold99-3558/ai-academy-prod/settings/environment-variables, add
   `TRUST_CF_CONNECTING_IP` = `1` for Production, and redeploy (as in B5). Without it the sign-in limits count every
   visitor as Cloudflare's address.
5. **Rollback** if anything breaks: in step 2's page switch the records back to DNS only, and remove
   `TRUST_CF_CONNECTING_IP`.

Then, still on orange cloud:

6. Managed rules: open https://dash.cloudflare.com/c9c7b53bbfc274af5555177b5fb937ae/shipaiacademy.com/security/settings
   and check **Cloudflare Free Managed Ruleset** is on (it is on by default for new zones).
7. One rate-limit rule (the Free plan allows one, matched on path only, counted over 10 seconds): open
   https://dash.cloudflare.com/c9c7b53bbfc274af5555177b5fb937ae/shipaiacademy.com/security/security-rules, press
   **Create rule** > **Rate limiting rules**, name it `login burst`, set **URI Path equals `/login`**, characteristic
   **IP**, **20 requests per 10 seconds**, action **Block** for 10 seconds, and deploy. The app's own limits do the
   finer counting (codes per number, per IP per day).
8. **Leave Bot Fight Mode off.** On the Free plan it can't be skipped for chosen paths, so it would challenge the
   Cashfree and Razorpay webhooks, Supabase's SMS hook and the GitHub Actions calls to `/api/ops`, and payments would
   stop being confirmed. The payment webhooks are protected by their signatures instead (no IP allow-list needed;
   Cashfree's signature check and replay window are in `lib/payments/cashfree.ts`).
9. Cloudflare Access for `/admin` (second lock, free up to 50 people):
   1. Open https://one.dash.cloudflare.com/c9c7b53bbfc274af5555177b5fb937ae/access/apps and press **Add an
      application** > **Self-hosted**.
   2. Name `Academy admin`, session 24 hours, add the public hostname `shipaiacademy.com` with path `admin`.
   3. Add a policy `Owner only`, action **Allow**, include **Emails** `sagebold99@gmail.com`. Under login methods keep
      **One-time PIN**. Save.
   4. Open https://shipaiacademy.com/admin in a private window: Cloudflare asks for an email code first, then the
      site's own sign-in and admin check follow.
   5. Rollback: delete the application on the same page.

## Tests

- `packages/shared`: 97 tests (safe-fetch adds 39).
- `services/content`: feed SSRF tests added; 290 tests pass.
- `apps/web`: video link signing checked against AWS's published SigV4 example, limit messages, Ada's hourly limit.
  `tests/cashfree.test.ts` fails on `main` too (it needs Supabase env values to import); unrelated to this work.
- Database: `supabase/tests/99_zzzzzzz_security_hardening_test.sql` (chain, tampering caught, truncate refused,
  keyed limits, admin-denied once a minute, masked auth events, who may call what). The whole `test:db` run passes,
  and the backfill was checked on a database that already had entries.
