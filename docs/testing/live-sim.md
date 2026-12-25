# 3-day live simulation

_Added 2026-12-25. Rishi asked (1:44 AM IST): "simulate live testing for 3 days, like student login as student one
instructor session and all this academy functioning by agents, can we perform this long test and record results".
At 1:53 AM IST Rishi added: "test all functionalities from each user's perspective thoroughly and record results and
enhancements required"._

## What it does

The workflow `live-sim` (`.github/workflows/live-sim.yml`) runs `scripts/live-sim/sim.mjs` four times a day on the
live site, for three days, as the `[TEST]` accounts in [test-accounts.md](test-accounts.md):

| Run (IST) | Slot |
|---|---|
| 09:00 | morning |
| 13:00 | midday |
| 19:10 | class (the day-2 class starts 19:15) |
| 22:00 | evening |

Day 1 is the first full run that signs a `[TEST]` user in; that run always uses the day-1 morning plan. Runs before it
(for example while the secret key is missing) stop at once and don't use up a day. After day 3 each run stops at its
first step, so the workflow can be deleted any time after.

**Start times.** GitHub's own schedule proved unreliable (the 09:00 IST run on 2026-12-25 started 53 minutes late and
the 19:10 run never started), so the academy's clock ([../automation/clock-and-health.md](../automation/clock-and-health.md))
also starts the four runs, from the `live-sim-*` rows in `ops.clock_jobs` (migration `20261231100000`). Whichever
starts a slot first runs it; a second start of the same slot does nothing. After the test:
`update ops.clock_jobs set enabled = false where key like 'live-sim-%';`

| Day | Learners | Instructor | Admin |
|---|---|---|---|
| 1 | Dashboard, enroll in the free course, lessons, quiz, lesson tutor, Ada, a `[TEST]` help request, enroll in the `[TEST]` course, class page before the class | Schedule `[TEST] Sim live class` for day 2 at 19:15 IST, write speaker notes, class notes, starter code, one learner link and one instructor-only link | Admin pages |
| 2 | More lessons, quiz, Ada, help request, class page before, during (join link, run the starter code) and after (recording), a `[TEST]` discussion question | Teaching console at class time: speaker notes, Live code runs; save a placeholder recording link | Admin pages |
| 3 | Finish the `[TEST]` course, get its certificate, check the public certificate page, help request, Ada | Instructor pages | Admin pages |

Every run also checks `/api/health` and the agent team (below). Across the three days every page is swept once or
more for each kind of user (`PAGES` in `scripts/live-sim/lib.mjs`: 16 public pages, 11 learner pages, 10 instructor
pages, 22 admin pages) for errors, load time over 3 s, browser console errors, a page that is wider than a 390 px phone
screen, a missing page title, and `[TEST]` items on public pages. Role guards are checked too (a learner can't open
`/admin` or `/instructor`, an instructor can't open `/admin`, a visitor is sent to sign-in), and so is privacy on the
class page (a learner never sees speaker notes or instructor-only material).

Each failed step and each sweep finding is recorded with the enhancement it calls for.

## Safety

- **Sign-in:** the run makes a one-time sign-in link with the Supabase admin API (`generateLink`, which sends no
  email) and opens it on the site's own `/auth/confirm` route. It does this only for the allowlisted addresses in
  `lib.mjs`, and only while the account's name on the site starts with `[TEST]`, it is not suspended and it is not a
  superadmin. Real accounts (sagebold99, rushipanchal50) are never used.
- **Never:** payments (the checkout page is only opened, which quotes a price), publishing, approving anything on the
  approval desk, changing prices, or mail to anyone but the test inboxes.
- **Writes, all `[TEST]`-marked:** enrollments of test accounts in free courses, lesson progress, quiz attempts, one help
  request a day per learner (these go through the help desk agents to the approval desk, so they appear there), one
  discussion question a day in the `[TEST]` course, the `[TEST] Sim live class` and its notes, and a certificate for
  `[TEST] Student` on the `[TEST]` course.
- **Model calls:** about 3 Ada questions and 1 lesson-tutor question a day per learner, well inside the learner limits
  (60 Ada, 10 tutor) and the hub's 500 a day.
- **Public results:** the repository is public, so results hold step names, timings and counts only. Tokens are
  stripped (`redact` in `lib.mjs`) and admin pages are only timed, never copied.
- Pull requests that change the harness run it in **smoke** mode: sign in and read pages, nothing submitted, no model
  calls. Fork pull requests never run it.

## Settings

| Kind | Name | Needed | Notes |
|---|---|---|---|
| secret | `SIM_SUPABASE_SECRET_KEY` | yes, unless `SUPABASE_SECRET_KEY` already is the production key | Supabase → ai-academy-prod → Project Settings → API keys → create a secret key named `live-sim`. Separate from the Vercel one so it can be revoked alone after the test. |
| secret | `SIM_DATABASE_URL` | optional | read-only login for the agent checks; falls back to `READINESS_DATABASE_URL`, which can read `ops.agents` only. Without either, Claude checks the agents by hand each day. |
| variable | `ACADEMY_SITE_URL` | no | defaults to https://shipaiacademy.com |

Without the Supabase key a full run stops red and uses up no slot (since 2026-12-25; the first run that day had
passed with every signed-in step skipped).

## Results

- Issue **"Live simulation results (3-day test)"** (the workflow opens it on its first run): one comment per run with
  the table of steps, the findings with their enhancements, which job steps failed and the end of the run's log. The
  newest comment written by the workflow also holds the state (start day, runs so far); comments by anyone else are
  ignored. The branch ruleset doesn't let workflows push branches, which is why results live in an issue.
- Smoke runs on a pull request comment on that pull request instead.
- Each run's summary page on GitHub Actions shows the same table; the raw files are the run's artifact for 14 days.
- Claude writes a daily summary from these and the agent team's own records, and a final report with the
  enhancements list after day 3.

## Running it by hand

Actions → live-sim → Run workflow: mode `smoke` (read only) or `full`, optionally a day (1–3) and a slot.

On a computer: `cd scripts/live-sim && npm ci && npx playwright install chromium && SIM_SUPABASE_SECRET_KEY=… node sim.mjs --results ../../sim-results --mode smoke`.
Unit tests: `npm test`.

## Clean-up after the test

Rishi decides: the `[TEST]` rows above (help requests, discussion questions, the sim class, the certificate) can stay
for the next test or be removed; the `live-sim` secret key should be revoked; the workflow can be deleted.
