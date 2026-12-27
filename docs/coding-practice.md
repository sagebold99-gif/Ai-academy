# Coding practice and coding profile

_Added 2026-12-27 (Rishi: "Build it", part 1 of the free coding practice plan). Migration
`supabase/migrations/20270102000000_coding_practice.sql`, tests
`supabase/tests/99_zzzzzzzz_coding_practice_test.sql` and `apps/web/tests/practice.test.ts`._

## What learners see

| Where | What it does |
|---|---|
| `/practice` (header on wide screens, footer, phone menu, Ctrl+K, playground page) | 59 problems on HackerRank, LeetCode, Codeforces, Codewars, CodeChef and Exercism, by topic and level, with filters for course, topic, level and site. Public. Signed-in learners tick off what they finish. |
| `/dashboard/coding` (sidebar "Coding profile") | Usernames on four sites, totals from Codeforces and Codewars, HackerRank certificate links, practice progress, and a button that deletes all of it. |

## Why links, and why only two sites give totals

| Site | What we do | Why |
|---|---|---|
| Codeforces | Read totals and solved problems through its open API | At most one request every two seconds, counted for the whole academy in `check_keyed_rate_limit`. Its licence forbids re-using its problems on a site that marks code |
| Codewars | Read totals and the newest 200 completed kata through its open API | Its makers call the API minimal, so a failed read never breaks the page |
| HackerRank | Links, and certificate links the learner pastes | The API comes only with the Enterprise plan, and the terms forbid copying and combining it with other services without permission |
| LeetCode, CodeChef | Links | Their terms forbid crawling and scraping |
| Exercism | Links | Its shared exercises are MIT licensed, so we could re-use them later with the copyright notice |

Never copy a problem's text, tests or solution into the academy, and never read a site that isn't in the first two rows.

## Rules in the code

- **Private.** Only the learner sees their profile. Staff have no way in, and there is no public page.
- **Never a mark.** We can't check who owns an outside account, so nothing here counts toward a course, a certificate or
  a leaderboard, and the page says so.
- **Totals come from the server.** `coding_profile_set_stats` is for the service role only. It ignores totals for a
  username the learner has since changed.
- **When it reads.** When a username is saved, when the learner opens the page and the totals are a day old, and on
  "Update now" (at most 6 times an hour). When a site is down, the last good totals stay with their date.
- **What is sent.** Only the username, to the site it belongs to. The privacy policy lists it.

## Changing the list

Edit `PROBLEMS` in `apps/web/src/lib/practice/problems.ts`: site, the key from the problem's address, title, topic and
level. Open the link first. The tests check for repeats, the right site, and at least ten problems for each course. A
learner's ticks are stored by site and key, so changing a key loses its ticks.

## Going live

1. Merge, and wait for the deploy. `/practice` works at once, without ticks.
2. Run the database update: https://github.com/sagebold99-gif/Ai-academy/actions/workflows/db-migrate-prod.yml (dry run,
   then with "apply" ticked). Until then `/dashboard/coding` says it isn't open yet.
3. `SUPABASE_SECRET_KEY` must be set in Vercel for the totals. The payment callbacks and the instant tutor use the same key (docs/secrets.md).

## Next

Part 2 of the plan, timed coding tests marked by hidden tests, is in [coding-tests.md](coding-tests.md).
