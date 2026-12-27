# Coding practice and coding profile

_Added 2026-12-27 (Rishi: "Build it", part 1 of the free coding practice plan); more modules the same day. Migration
`supabase/migrations/20270102000000_coding_practice.sql`, tests
`supabase/tests/99_zzzzzzzz_coding_practice_test.sql` and `apps/web/tests/practice.test.ts`._

## What learners see

| Where | What it does |
|---|---|
| `/practice` (header on wide screens, footer, phone menu, Ctrl+K, playground page) | 24 modules with 217 problems on HackerRank, LeetCode, Deep-ML, Exercism, Codeforces, Codewars, CodeChef and Kaggle. The page lists only the module names; opening one shows its problems. Filters for course, module, level and site; picking a module opens it. Public. Signed-in learners tick off what they finish, and each name shows how many are done. |
| `/dashboard/coding` (sidebar "Coding profile") | Usernames on four sites, totals from Codeforces and Codewars, HackerRank certificate links, practice progress, and a button that deletes all of it. |

## Why links, and why only two sites give totals

| Site | What we do | Why |
|---|---|---|
| Codeforces | Read totals and solved problems through its open API | At most one request every two seconds, counted for the whole academy in `check_keyed_rate_limit`. Its licence forbids re-using its problems on a site that marks code |
| Codewars | Read totals and the newest 200 completed kata through its open API | Its makers call the API minimal, so a failed read never breaks the page |
| HackerRank | Links, and certificate links the learner pastes | The API comes only with the Enterprise plan, and the terms forbid copying and combining it with other services without permission |
| LeetCode, CodeChef | Links | Their terms forbid crawling and scraping |
| Deep-ML | Links | Its terms forbid copying, commercial use of its content and scraping. Every problem is free with a free account ([its plans page](https://www.deep-ml.com/premium), read 2026-12-27) |
| Kaggle | Links to the lessons of its free Data Visualization course, each of which comes with an exercise notebook | Kaggle marks the course "Legacy": it is no longer maintained and could have outdated dependencies. If the exercises stop working, replace the charts module |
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

## The modules

| Group | Modules |
|---|---|
| Python | Python basics; Functions, classes and errors; Working with text; Regular expressions; Dates, files and APIs |
| Data | NumPy; pandas: tables and cleaning; pandas: group, join and reshape; SQL; Charts with Seaborn |
| Statistics | Statistics; Probability; A/B tests; Time series and forecasting |
| Machine learning | Matrices and linear algebra; Machine learning from scratch; Checking a model; Neural networks; Images and object detection |
| AI systems | Attention and language models; Retrieval and ranking; Search and top results; Graphs and order of steps; Async, timeouts and caching |

The first seven modules came with #152. The other 17 were added on 2026-12-27 (Rishi: "add more modules for practice like
numpy, pandas etc. and ... show their names only with expandable view"). "Statistics and NumPy" became two modules; ticks
are kept, because they are stored by problem, not by module. The groups above are only for this page: `/practice` shows one list.

"Images and object detection" isn't tied to a course yet, so it shows only when the course filter is on "Every course".

## Changing the list

Edit `apps/web/src/lib/practice/problems.ts`. The order of `TOPICS` is the order on the page.

- **A problem:** add a line to `PROBLEMS`: site, the key from the problem's address, title, module and level, easiest
  first. Open the link first, and check that it is free and about the module.
- **A module:** add it to `TOPICS` with a name, one line on why it matters, and the courses it helps with. Give it at
  least six problems, one of them "Start here".

The tests check for repeats, the right site, the order, and at least ten problems for each course. A learner's ticks are
stored by site and key, so changing a key loses its ticks. No database change is needed for either.

## Going live

1. Merge, and wait for the deploy. `/practice` works at once, without ticks.
2. Run the database update: https://github.com/sagebold99-gif/Ai-academy/actions/workflows/db-migrate-prod.yml (dry run,
   then with "apply" ticked). Until then `/dashboard/coding` says it isn't open yet.
3. `SUPABASE_SECRET_KEY` must be set in Vercel for the totals. The payment callbacks and the instant tutor use the same key (docs/secrets.md).

## Next

Part 2 of the plan, timed coding tests marked by hidden tests, is in [coding-tests.md](coding-tests.md).
