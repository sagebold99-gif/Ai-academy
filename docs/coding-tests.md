# Coding tests

_Added 2026-12-27 (Rishi: "Build it", part 2 of the free coding practice plan). Migration
`supabase/migrations/20270103000000_coding_tests.sql`, tests `supabase/tests/99_zzzzzzzzz_coding_tests_test.sql` and
`apps/web/tests/coding-tests.test.ts`. Part 1 is [coding-practice.md](coding-practice.md)._

A timed test where the learner writes Python, JavaScript, TypeScript or SQL, and hidden tests mark each answer. It's
practice: nothing counts toward a course or a certificate.

## What people see

| Where | Who | What it does |
|---|---|---|
| `/dashboard/coding/tests` | Learners | Tests that are open, their attempts and scores. Linked from the coding profile once a test is open |
| `/dashboard/coding/tests/<attempt>` | The learner | Questions, editor, clock. Sample tests run in the browser; "Hand in this answer" runs the hidden tests on our side |
| `/admin/coding` | Admins | Hide a test, open it to staff only, or open it to learners. The month's runs, the marking switch, and how each question is going |

## How an answer is marked

1. `coding_submit` saves the answer as waiting, after checking the clock and the limits.
2. Once the page has its reply, the website's server claims the answer (`coding_svc_claim`, service role only) and starts a
   new Vercel Sandbox in Mumbai: one processor, no internet, none of our keys.
3. Each test is its own program: `before` + the learner's code + `after`. Every program gets 5 seconds.
4. The sandbox sends back what each program printed, and is deleted. Our server compares it with the expected output.
5. `coding_svc_result` saves how many tests passed. The page checks every 3 seconds until it's there.

**Expected outputs never go into the sandbox,** because the learner's code can read every file there. The learner is told
how many tests passed and the kind of problem (different output, an error, too slow), never which hidden test it was.

Tried on the free plan on 2026-12-27: the sandbox started in under a second, an endless loop was stopped at 5 seconds, and
the internet was closed. It had Python 3.14 (standard library only), Node 24 and SQLite 3.46.

## Limits, and what happens at the edge

| Limit | Value | Where |
|---|---|---|
| Answers to one question in one attempt | 10 | `coding_submit` |
| Answers by one learner in 24 hours | 30 | `coding_submit` |
| Runs in a month, whole academy | 4,500 (Vercel's free plan allows 5,000) | `coding_marking.monthly_cap` |
| Tries for one answer when our side fails | 3 | `coding_svc_claim`, `coding_svc_release` |

When Vercel says the month's allowance is used up, or marking is off or past the cap, answers stay waiting and the page says
so. Marking starts again by itself: the operations clock looks for waiting answers on every tick, and opening the attempt
does too. Vercel doesn't charge on the free plan; it refuses. The free plan is for non-commercial use, so this moves to a
paid plan together with the rest of the site before real sales.

## Writing questions

Questions and hidden tests stay out of this repository, which is public. They live in a private SQL file and go straight
into the database. A question needs:

- a task with one clear function name (or, for SQL, the exact columns and order), and starter code that runs
- 1 to 5 sample tests, which the learner sees, and 1 to 10 hidden tests
- for each test: a `name`, `after` (code that calls the function and prints), or `before` for SQL tables, and `expect`

Print plain text or JSON (`json.dumps`, `JSON.stringify`), so the browser and the sandbox print the same thing. Leave out
numpy and pandas, which the sandbox doesn't have. Run a correct answer and a few wrong ones through the marking first.
Vary the cities, companies and people in the stories.

## Going live

1. Merge, and wait for the deploy.
2. Run the database update: https://github.com/sagebold99-gif/Ai-academy/actions/workflows/db-migrate-prod.yml (dry run,
   then with "apply" ticked).
3. Load the private question file. The tests arrive hidden.
4. At https://shipaiacademy.com/admin/coding press **Open to staff**, take the test once as an instructor or admin, and check
   the marks.
5. Press **Open to learners** when the marks look right.

Marking needs `SUPABASE_SECRET_KEY` in Vercel (set on production). Vercel signs in to its own sandboxes, so there is no
other key to add. If `/admin/coding` says Vercel refused the sandbox, turn on **Settings > Security > Secure Backend Access
with OIDC Federation** for the project (it's on by default) and press **Try again now**.

## Not built, on purpose

- Counting toward certificates. Only after weeks of clean results, as the plan says.
- An editor for questions in the admin pages. The private file is enough for the first tests.
- Watching for copied answers.
