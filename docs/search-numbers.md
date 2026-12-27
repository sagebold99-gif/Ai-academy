# Weekly search numbers from Google Search Console

- Status: **built, off until three secrets are added**. Migration `20270106180000_search_console.sql`. Asked for by
  Rishi on 2026-12-27 ("utilise google serch free tier", then "Build it").
- What it does: every Thursday a job reads Google Search Console for the last complete weeks and saves the totals.
  Admins see them at Admin > Search numbers (`/admin/search`).
- Cost: nothing. Google's Search Console API is free of charge
  (https://developers.google.com/webmaster-tools/pricing) and one run makes about 20 small calls.
- Read-only: the sign-in has the scope `webmasters.readonly`, and the only call made is `searchAnalytics.query`
  (https://developers.google.com/webmaster-tools/v1/searchanalytics/query). Nothing in Search Console can be
  changed with it, and nothing is sent to Google.

Getting the site into Google in the first place is in [search-console.md](search-console.md).

## 1. What is saved

Per week (Monday to Sunday on Google's calendar, which is Pacific Time), web search only:

| Table | What it holds |
|---|---|
| `content.search_weeks` | clicks, times shown (impressions) and average position for the week |
| `content.search_rows` | the week's top rows: up to 50 search words, 50 pages, 25 countries, the devices |
| `content.search_state` | when the read last ran, when it last worked, and the reason if it failed |

These are Google's totals for the site. Nothing is about a person. Google itself leaves out search words that very
few people typed, so the search words never add up to the week's total.

Each run reads the last four complete weeks again and replaces them, because Google corrects recent days. A week
counts as complete once its Sunday is three days old, which is why the job runs on Thursday (08:40 IST).

## 2. Switching on

The Google steps are Rishi's: they need his sign-in, and the values are secrets that only go into GitHub.

1. Open https://console.developers.google.com with the Google account that owns the academy's Cloud project and pick
   that project at the top.
2. In the left menu open APIs & services, then Library. Search for Search Console API, open it and press Enable.
   Google's help: https://support.google.com/googleapi/answer/6158841
3. Open https://console.developers.google.com/auth/audience. If Google asks to set the app up first, give it a name
   and a support email and choose External. Then press **Publish app**, so the status reads In production. In
   Testing, Google ends the sign-in after 7 days (https://support.google.com/cloud/answer/15549945) and the weekly
   read would stop.
4. Open https://console.developers.google.com/auth/clients, press Create client and choose Web application. Under
   Authorised redirect URIs add `https://developers.google.com/oauthplayground`, press Create, and keep the client
   ID and client secret. The secret is shown only once.
5. Open https://developers.google.com/oauthplayground. Press the gear icon, tick **Use your own OAuth credentials**
   and enter the client ID and secret. In Step 1 type `https://www.googleapis.com/auth/webmasters.readonly`, press
   **Authorize APIs** and sign in with the Google account that can open the site in Search Console. Google may show
   "Google hasn't verified this app"; as the owner you can continue. In Step 2 press **Exchange authorization code
   for tokens** and copy the refresh token.
6. Open https://github.com/sagebold99-gif/Ai-academy/settings/secrets/actions and add `GSC_CLIENT_ID`,
   `GSC_CLIENT_SECRET` and `GSC_REFRESH_TOKEN`. Paste them only there.
7. Run the production database update: https://github.com/sagebold99-gif/Ai-academy/actions/workflows/db-migrate-prod.yml
8. Try it: open https://github.com/sagebold99-gif/Ai-academy/actions/workflows/search-console.yml, press **Run
   workflow**, wait for the green tick, then open https://shipaiacademy.com/admin/search.

If the project already has an app and a client for YouTube ([content-engine/c3-youtube.md](content-engine/c3-youtube.md)),
skip steps 3 and 4 and reuse that client, as long as its redirect list has the playground address. Make a separate
refresh token in step 5 all the same: the YouTube one has other scopes.

The job also needs `CONTENT_DATABASE_URL`, the secret the other content jobs use.

A different property: set the repository variable `GSC_SITE` (default `sc-domain:shipaiacademy.com`; for an address
property write the full address with the closing slash).

## 3. When it is not set up, or fails

| What you see | Why | What to do |
|---|---|---|
| The workflow run is green with the notice "not set up yet" | One of the three secrets is missing | Steps 1 to 6 |
| Admin > Search numbers says "Not ready yet" | The database update has not run | Step 7 |
| "The Search Console refresh token expired or was revoked" | The app was left in Testing, or access was removed in the Google account | Step 3, then a new token (step 5) |
| "The signed-in Google account can't read this site" | The token was made with an account that has no access to the property, or the API is not enabled | Step 2, or step 5 with the right account |
| "Search Console doesn't know this site" | `GSC_SITE` is not the property's name | Fix the variable |

A failed run is red in GitHub, and the reason shows on the admin page above the last numbers that were read.

To switch it off, delete the three secrets. The saved weeks stay.

## 4. Limits to know about

- The newest week on the page is one to two weeks old by design: Google's final numbers are slow, and a number that
  changes after you have read it is worse than a late one.
- The repository is public, so the job's log shows counts only. Search words are never logged.
- Not built: sending these numbers by email, and using them in the agents' weekly plan. Both can read the same tables.

## 5. Where the code is

| File | What it does |
|---|---|
| `supabase/migrations/20270106180000_search_console.sql` | tables, the worker's two functions, the admin read |
| `supabase/tests/99_zzzzzzzzzz_search_console_test.sql` | who may save and who may read, as SQL assertions |
| `services/content/src/search/console.ts` | the weeks to read, the sign-in, the calls, the weekly run |
| `services/content/tests/search-console.test.ts` | the same, as tests with a stand-in for Google |
| `.github/workflows/search-console.yml` | the Thursday schedule |
| `apps/web/src/app/(app)/admin/search/page.tsx`, `src/lib/search-numbers.ts` | the admin page |
