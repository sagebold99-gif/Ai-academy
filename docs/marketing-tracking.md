# Visit counting, ad tags and sign-up source

Added on 2026-12-27. Everything here is off until an id is set in Vercel. Opening the accounts and setting the
ids are Rishi's steps; nothing in the code does them.

## What was added

1. **Visit counting without cookies** (Cloudflare Web Analytics). One script on every page, public site and
   signed-in app. It sets no cookies and stores nothing in the browser, so it does not wait for the cookie notice.
2. **A cookie notice for advertising cookies.** A small card with two equal buttons, "Allow" and "No thanks". It
   shows only when a Google or Meta id is set and the visitor has not answered yet.
3. **Google's tag and the Meta Pixel**, loaded only after a visitor presses Allow. They make it possible to show
   the academy's ads on Google and Meta to people who visited the site.
4. **Sign-up source.** When someone arrives through a link with `utm_source`, the site remembers it in its own
   cookie and records it against the account after sign-in. No ad network is involved.

## The three settings

All three are optional and public (they end up in the page, like any tag id). Unset, empty or badly shaped means
off, and nothing is rendered.

| Variable | What it is | Shape that is accepted |
| --- | --- | --- |
| `NEXT_PUBLIC_CF_ANALYTICS_TOKEN` | Cloudflare Web Analytics site token | 32 characters, `0-9` and `a-f` |
| `NEXT_PUBLIC_GOOGLE_TAG_ID` | Google tag id | `G-` and 6 to 16 capitals or digits (Analytics 4), or `AW-` and 6 to 16 digits (Google Ads) |
| `NEXT_PUBLIC_META_PIXEL_ID` | Meta Pixel id | 6 to 20 digits |

They are read in `apps/web/src/lib/env.ts` and checked by `apps/web/src/lib/tracking-ids.ts`. A value of any other
shape is treated as unset, so a typo can't break the build or put anything unexpected into a script tag. The
values are built into the site at deploy time, so a change needs a redeploy.

## The consent rule

- No request goes to Google or Meta before the visitor presses **Allow**. The scripts are not in the page's HTML;
  they are added by `components/consent/tag-loader.tsx` after the answer is "Allow".
- The answer is kept in a first-party cookie `aia_consent` (`ads` or `none`) for 180 days.
- The notice shows by itself on the public pages and the policy pages. It does not interrupt sign-in, checkout,
  lessons or exams.
- **Cookie choices** (`<CookieChoicesButton />`, meant for the footer) opens the notice again. Changing from Allow
  to No thanks tells both scripts at once, deletes their cookies (`_ga`, `_ga_*`, `_gid`, `_gcl_*`, `_fbp`, `_fbc`)
  and stops every later call. From the next page load the scripts are not loaded at all.
- A browser that sends **Global Privacy Control** counts as No thanks. It never sees the notice, and the signal
  wins over a stored Allow.

## What is sent, and what never is

Sent, only after Allow:

- **Page views of public pages**: `/`, `/courses`, course pages, `/paths/...`, `/guides`, `/news`, `/careers`,
  `/playground`. The path only.
- **Four events**, each with at most the course slug:

| Our event | Google | Meta | Where it comes from |
| --- | --- | --- | --- |
| `view_course` | `view_item` | `ViewContent` | a course page is opened |
| `begin_checkout` | `begin_checkout` | `InitiateCheckout` | checkout is opened |
| `sign_up` | `sign_up` | `CompleteRegistration` | the dashboard is opened by an account under 30 minutes old, once per browser |
| `finish_free_course` | `finish_free_course` | `FinishFreeCourse` (custom) | the dashboard is opened after a free course is finished, once per browser and course |

Never sent:

- Names, email addresses, phone numbers, account ids, anything a person typed. The loader drops every event
  property except a course slug (`mapAdEvent` in `apps/web/src/lib/tracking.ts`).
- Any page under `/auth`, `/login`, `/email`, `/newsletter`, `/share`, `/certificates`, `/checkout`, `/dashboard`,
  `/learn`, `/admin`, `/profile`, or any other page not in the list above. The scripts are not added on those
  pages and are never called there.
- Query strings and `#` fragments (referral codes, campaign tags, search words, sign-in tokens).

How the query string is kept out:

- **Analytics 4** (`G-` id) accepts the address from us. Automatic page views are off (`send_page_view: false`) and
  every page view and event carries `page_location` set to the site and the path, with a cleaned referrer and the
  path as the title.
- **Google Ads** (`AW-` id) and the **Meta Pixel** read the browser's address bar themselves, and neither has a
  documented way to be given another address. So they are only called when the address bar is already clean: a
  public page with no query string and no fragment. A visitor who lands on `/?utm_source=...` is counted by them
  from the next page they open.
- Events that happen on a private page (`begin_checkout`, `sign_up`, `finish_free_course`) wait in the browser
  (name, course slug and time only, at most 10, for 30 days) and are sent from the next public page. That way the
  tags never learn which private page someone was on.
- The Meta Pixel's own page view on every address change is switched off (`disablePushState`), and so is its
  automatic collection of button text and page details (`autoConfig`).

Two settings in Google's and Meta's own dashboards complete this. The code can't set them, so they are part of
"Switching on" below: Enhanced measurement off in Analytics, and Automatic advanced matching off in Meta.

## Sign-up source

- `apps/web/src/lib/supabase/proxy.ts` (`rememberSource`) reads `utm_source`, `utm_medium` and `utm_campaign` from
  the first link a visitor arrives with, plus the landing path, and stores them in an httpOnly cookie `aia_src` for
  30 days. First touch wins. Values are lower-cased and must be 1 to 40 characters of `a-z 0-9 _ . -`; the path
  must be plain and at most 120 characters. Nothing is stored without a usable `utm_source`.
- After sign-in, the app layout calls `claimSourceFromCookie` once. It calls the database function
  `learn_note_source(_source, _medium, _campaign, _landing)`, which keeps the first value for an account, and then
  removes the cookie. If the function is not in the database yet, nothing breaks and the cookie stays for the
  next visit.
- The function ships in migration `20270105000000_warm_learners.sql`. Admin > Learning team lists sign-ups by
  source for the last 30 days ([automation/warm-learners.md](automation/warm-learners.md)).
- Use it by adding tags to links you share, for example
  `https://shipaiacademy.com/courses/data-science?utm_source=linkedin&utm_medium=post&utm_campaign=ds_launch`.

## Switching on

Do these in any order. Each one works without the others. The accounts are Rishi's to open.

### A. Cloudflare Web Analytics (free, no cookies, no notice)

1. Open https://dash.cloudflare.com/?to=/:account/web-analytics and sign in with the academy's Cloudflare account.
2. Press **Add a site**, type `shipaiacademy.com`, pick it from the list and press **Done**.
3. Open **Manage site**. The snippet shown there contains `"token": "..."`. Copy the 32 characters between the
   quotes. The snippet itself is already in the code.
4. If the page offers a choice of installation, pick the JS snippet (manual) one. The site is not behind the
   Cloudflare proxy today. If the proxy is turned on later, keep this choice so visits are not counted twice.
5. Open https://vercel.com/sagebold99-3558/ai-academy-prod/settings/environment-variables and add
   `NEXT_PUBLIC_CF_ANALYTICS_TOKEN` with that value, for Production.
6. Press **Redeploy** in the notice Vercel shows after saving. The value is built into the site, so it needs a
   new build.
7. Open https://shipaiacademy.com, click through two or three pages, then check the numbers at
   https://dash.cloudflare.com/?to=/:account/web-analytics a few minutes later.

Cloudflare's guide: https://developers.cloudflare.com/web-analytics/get-started/

### B. Google Analytics 4 (needs the cookie notice, which appears by itself)

1. Open https://analytics.google.com and sign in with sagebold99@gmail.com. Create an account and a property
   (Google's steps: https://support.google.com/analytics/answer/9304153).
2. Open https://analytics.google.com/analytics/web/#/?pagename=admin-streams, press **Add stream**, pick **Web**,
   enter `shipaiacademy.com` and create the stream.
3. On the stream's page, switch **Enhanced measurement** to **Off**
   (https://support.google.com/analytics/answer/9216061). This matters: left on, Google's script reports page
   changes by itself, including pages inside the signed-in app. Our code already sends the page views that should
   be sent.
4. Copy the **Measurement ID** from the same page. It starts with `G-`.
5. Open https://vercel.com/sagebold99-3558/ai-academy-prod/settings/environment-variables and add
   `NEXT_PUBLIC_GOOGLE_TAG_ID` with that value, for Production. Press **Redeploy**.
6. Open https://shipaiacademy.com in a private window, press **Allow** on the notice, open a course page, and
   check Realtime in https://analytics.google.com.

Leave "user-provided data collection" off in Analytics. The privacy page says we don't send names, email
addresses or phone numbers to ad networks.

### C. Google Ads remarketing (optional, and it costs money to run ads)

A Google Ads account asks for payment details when it is created. Opening one, and any ad spend, is Rishi's
decision. Nothing in the code needs it.

1. Open https://ads.google.com/home/ and create the account (Google's steps:
   https://support.google.com/google-ads/answer/6366720).
2. Link it to the Analytics property from step B and allow personalised advertising
   (https://support.google.com/analytics/answer/9379420 and https://support.google.com/analytics/answer/9313634).
   Google signals has to be on for the property (https://support.google.com/analytics/answer/9445345).
3. Build the audiences in Analytics (https://support.google.com/analytics/answer/9267572), for example "viewed a
   course in the last 30 days" (`view_item`), "started checkout" (`begin_checkout`) and "finished a free course"
   (`finish_free_course`). They show up in Google Ads within about two days.
4. In Google Ads the lists appear at https://ads.google.com/aw/audiences/management
   (https://support.google.com/google-ads/answer/2454064).

With this route the `G-` id from step B is all the site needs. An `AW-` id also works in
`NEXT_PUBLIC_GOOGLE_TAG_ID` instead of the `G-` id (https://support.google.com/google-ads/answer/2476688), but
then there are no Analytics reports, and visits to addresses with a query string are skipped (see above).

### D. Meta Pixel (needs the cookie notice)

1. Open https://business.facebook.com/events_manager and sign in to the academy's Meta business account.
2. Create a pixel (Meta calls it a dataset) for `shipaiacademy.com`. Meta's steps:
   https://www.facebook.com/business/help/952192354843755. Choose to install the code yourself; the code is
   already in the site, only the id is needed.
3. Copy the pixel id (digits only).
4. In the pixel's settings, leave **Automatic advanced matching** off
   (https://www.facebook.com/business/help/1993001664341800). Turned on, the pixel looks for email addresses and
   phone numbers in forms, which the privacy page says we don't send.
5. Open https://vercel.com/sagebold99-3558/ai-academy-prod/settings/environment-variables and add
   `NEXT_PUBLIC_META_PIXEL_ID` with that value, for Production. Press **Redeploy**.
6. Open https://shipaiacademy.com in a private window, press **Allow**, open a course page, and check the
   pixel's events at https://business.facebook.com/events_manager.
7. To show ads to past visitors, create a custom audience from website events
   (https://www.facebook.com/business/help/666509013483225). Running ads needs an ad account with a payment
   method, which is Rishi's decision.

### Switching off

Remove the variable at https://vercel.com/sagebold99-3558/ai-academy-prod/settings/environment-variables and
redeploy. With both `NEXT_PUBLIC_GOOGLE_TAG_ID` and `NEXT_PUBLIC_META_PIXEL_ID` gone, the notice and "Cookie
choices" disappear too.

## Where the code is

| File | What it does |
| --- | --- |
| `apps/web/src/lib/tracking-ids.ts`, `lib/env.ts` | the three ids and their shapes |
| `apps/web/src/lib/consent.ts` | the `aia_consent` cookie, Global Privacy Control, which cookies to delete |
| `apps/web/src/lib/tracking.ts` | which pages and events may be sent, and to which tag |
| `apps/web/src/lib/analytics.ts` | `trackEvent`, the only way a page raises an event |
| `apps/web/src/components/consent/` | the notice, "Cookie choices", the tag loader, the calls to the two scripts |
| `apps/web/src/components/track-on-mount.tsx` | `<TrackOnMount event=... course=... />` for pages |
| `apps/web/src/components/track-milestones.tsx` | `sign_up` and `finish_free_course`, fired once per browser from the dashboard |
| `apps/web/src/app/layout.tsx` | mounts the Cloudflare script, the notice and the loader |
| `apps/web/src/lib/source-cookie.ts`, `lib/signup-source.ts`, `app/(app)/source-actions.ts` | sign-up source |
| `apps/web/tests/tracking.test.ts`, `tests/signup-source.test.ts` | the rules above, as tests |

The security headers in `apps/web/next.config.ts` (frame-ancestors, base-uri, object-src) do not restrict
scripts, so nothing there had to change. If a full script policy is added later, it has to allow
`static.cloudflareinsights.com`, `www.googletagmanager.com` and `connect.facebook.net`, and the addresses those
scripts report to.

## Limits to know about

- `sign_up` and `finish_free_course` fire when the dashboard is opened, and are remembered in the browser
  (`aia_seen_events`). A learner who finishes a free course and never opens the dashboard in that browser is not
  counted by the ad tags. The database score in [automation/warm-learners.md](automation/warm-learners.md) does
  not depend on this.
- Cloudflare's script follows page changes inside the app by itself, so it counts every page, including signed-in
  ones. It records the path without the query string, and nothing about who is signed in.
- If Enhanced measurement is left on (step B3), Google's script may report page changes by itself. The code also
  sets Google's own switch `ga-disable-<id>` whenever the visitor is on a private page, as a second guard, but the
  setting is the one to rely on.
- The privacy page (`/privacy`, "Cookies and measurement") describes all of this. Update it and
  `POLICIES_UPDATED` in `apps/web/src/lib/legal.ts` if a tag or an event is added.
