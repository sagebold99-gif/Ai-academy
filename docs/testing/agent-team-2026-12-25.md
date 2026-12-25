# Agent team test, 2026-12-25

Run on the live site between 09:44 and 10:05 IST, signed in as the test learner, test instructor and test admin.
Every record it made is marked `[TEST]`. No payment, course publish or approval was made.

## Does it run 24x7?

| Part | Measured |
|---|---|
| Clock (Cloudflare Worker, every 2 min) | About 30 ticks an hour, 24 Dec 15:30 IST to 25 Dec 09:30 IST; lowest hour 27; 0 errors |
| Health checks | 10 of 10 passing |
| Backup and restore | Passed 25 Dec 06:08 IST |
| Agents | 26 of 26 on, none stopped; 1 failed run in 24 h (24 Dec 13:59 IST, an HTTP 401 fixed that day) |
| Agents that had something to do in 24 h | About 14 of 26 |
| Model use | 8 worker calls on 24 Dec, of 500 allowed; calls the website makes are not counted here |

The team is awake all day. It is short of work, keys and approvals, not of model quota.

## Results

| Flow | Result |
|---|---|
| 60 pages, 4 roles, desktop | All load in 0.3 to 2.3 s; role limits hold |
| Course pages on a 390 px phone | **Failed**: all 3 were 607 to 881 px wide. Fixed in this PR |
| `/admin/users` on a phone | **Failed**: 498 px wide. Fixed in this PR |
| Ada, 11 questions (7 learner, 4 instructor) | All answered in 1.3 to 3.0 s; refused exam answers; said she is an AI. One wrong link, one needless hand-off |
| Lesson tutor | Right answer from the lesson in about 3 s |
| Help desk, 1 learner and 1 instructor ticket | Draft on the approval desk in 2 min 22 s, phone number hidden. **Both drafts say nothing useful**: the only help note is a test line |
| Waiting for approval | 5 h 17 min for earlier replies overnight |
| Assignment: instructor publishes, learner submits | Works. The grading agent's draft came 12 min later: 40 of 100, rightly noting that the task asked for one sentence. The instructor sees it only after the owner approves it |
| New instructor draft course | Created with 3 lessons. The instructor check runs once every 24 h, so a new instructor can wait a day |
| Live simulation, full run | **Nothing signed in was tested**: `SIM_SUPABASE_SECRET_KEY` is missing. 8 passed, 2 failed, 7 skipped, and the run was still green |
| Marketing | 142 stories read, 3 summarised, 0 posts: no social keys, no storage key for video |

Not checked: Vercel runtime errors (no access), sending email to outside inboxes, payments.

## Fixed in the PR with this page

- The course pages and `/admin/users` fit a phone.
- An 11th health check, `daily`: an enabled daily agent with no run for 30 hours turns the check red. Before, a job that
  started and then died was not noticed.
- The review rota and the exam question pool leave `[TEST]` courses out.
- A full live simulation without its key is red, and it waits for a streamed page to show its content.
- Ada's sign-in and certificate answers match the site.

## Plan, in order

1. Real help notes, so the help desk can answer (SQL ready, waits for the owner's approval of the words).
2. Shorten the approval wait: phase 2 lets checked, low-risk replies go out alone (built, off, owner's switch).
3. Set `SIM_SUPABASE_SECRET_KEY`, so all signed-in flows are tested four times a day.
4. Storage key for video and social keys; then raise `stories_per_day` from 3.
5. Turn on learner nudges, certificate nudges and live class reminders.
6. Show grading drafts to the course's instructor directly, and check new instructors hourly.
7. Count the website's model calls in the daily budget report.
8. A second private model provider before the Cerebras credit ends (about 20 Jan 2027).
