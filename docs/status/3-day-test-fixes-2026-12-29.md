# Fixes from the 3-day live test (Dec 26 to 28)

Rishi said "Build them" on 2026-12-29. Plan: https://claude.ai/artifact/PkVfd9SGRMBYmJXRBoGGs4 (private).

| Bug the test found | Cause | Fix in this change |
|---|---|---|
| A quiz lesson with no intro text showed as locked to enrolled learners | The lesson page counted a lesson as open only when it had a text row | The page asks the database's own access rule (`can_access_lesson`) |
| Admin > Learning showed an error page (Dec 28, 10:02 PM IST) | One request hit the 8-second database limit, and the page failed if any of five lists failed | The page shows the rest and says what didn't load; the lesson list query is lighter (0.41 s to 0.08 s), migration 20270114000000 |
| Ada sent every learner to the Affiliate page | Its help article linked to /affiliate, which only affiliates can open | The article links to the contact page; a test checks every article's link opens for its readers |
| A posted course question didn't show in the list | Not confirmed: the rows were saved and the list query returns them | The list page is refreshed after posting; check on the next test run |
| Help requests stayed open | Replies the desk wasn't sure of keep a ticket open, and the follow-up is in 20261228000000, which isn't on the live database | No code change: needs that update on the live database (Rishi's yes) |
| The Assessment designer stopped | Three failures on a [TEST] course with empty lessons; the skip for empty lessons merged after it stopped | No code change: clear that job and switch the agent back on (Rishi's yes) |

Also in this change (Rishi, 2026-12-29):

- **Ada off during exams:** [ada.md](../ada.md#off-during-an-exam). No database change.
- **Ojas tests a lesson named in words first**, even when Ada passed the request on: [automation/hand-overs.md](../automation/hand-overs.md),
  [ticket-handover.md](../ticket-handover.md). Needs migration 20270115000000, which needs 20261228000000 and
  20270113000000 first.
