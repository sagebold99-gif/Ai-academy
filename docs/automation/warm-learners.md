# Warm learners and course suggestions

- Status: **built, everything off**. Migration `20270105000000_warm_learners.sql`. Asked for by Rishi on 2026-12-27:
  follow up with the people most likely to buy, such as frequent visitors and learners who finish the free course.
- Agent: Learner success. No model is used. The email's words are fixed text that the superadmin approved.
- Sister doc: [../marketing-tracking.md](../marketing-tracking.md) covers the cookie notice, the ad tags and the
  sign-up source cookie.

## 1. What is tracked, and about whom

Only signed-in learners. Nothing here reads or stores anything about a visitor who is not signed in.

| Table | What it holds | Kept for |
|---|---|---|
| `learn.signup_sources` | The campaign link a person first arrived with (`utm_source`, medium, campaign, landing path). Saved once, first link wins. `new_account` is true when the account was at most two days old | With the account |
| `learn.course_views` | One row per learner, course and day when a signed-in learner opens a course page, and whether they opened its checkout | 90 days |

Lessons finished, days studied, enrolments and orders were already in the database and are reused.

## 2. The score

`learn.warm_scores()` gives each learner points. **Five or more is a warm learner.**

| Points | For |
|---|---|
| 3 | Finished a free course |
| 2 | Finished three or more lessons in the last 14 days (1 for one or two) |
| 2 | Studied on three or more days in the last 14 |
| 3 | Opened the page of a paid course they don't own on two or more days in the last 14 (1 for one day) |
| 4 | Opened checkout or started an order for a course they don't own |

Left out: admins and instructors, suspended accounts, and anyone who already owns every paid course.

The course suggested is the next published paid course the learner doesn't own, preferring one in a learning path
they have started (`learn.next_paid_course`). `[TEST]` courses are never suggested.

## 3. The two nudges

Both are **off** until switched on at Admin > Learning team > "Warm learners and course suggestions".

| Nudge | Who gets it | Who switches it on |
|---|---|---|
| A card on the learner's own dashboard pointing to one course, with "Not now" | Every warm learner | Any admin |
| One email per suggested course | Warm learners who ticked "Email me course suggestions" on their Profile page | Superadmin only |

Rules for the email:

- **Opt-in.** The box on Profile > "Emails about courses" is unticked by default (`learn.email_prefs.offers_on_at`).
  The dashboard card offers the same box.
- **Approved words.** Saving the text with "Send this email" ticked is the approval of exactly those words:
  superadmin only, checked in SQL, written to `audit_log` as `learn.suggest_email_saved`. The only placeholder is
  `{course}`. No prices or discounts are added by the code.
- **Limits.** One email per learner and course, ever. At most one suggestion email per learner in 14 days, none
  within 20 hours of a first-week or quiet-learner email, at most 20 a day, sent 09:00 to 19:59 IST. The scanner
  `course-suggestions` runs hourly in the clock tick, and only while the Learner success agent is built and on.
- **Stopping.** Every email ends with the stop link all reminders use (`/email/reminders?token=…`) and carries
  `List-Unsubscribe`. Stopping reminders also unticks course suggestions and deletes any still waiting to go.
  "Not now" on the card stops that course being suggested again, by card or email.
- The stop switch holds these emails (`notify.held`), like the other agent emails.

## 4. What the admin sees

Admin > Learning team shows the two switches, the email text, how many learners are warm, how many asked for
emails, the top warm learners with their points and reasons, and sign-ups by source for the last 30 days
(`learn_admin_warm_learners`, `learn_admin_signup_sources`: admins only).

## 5. Switching on

1. Merge the PR, then run the database update: https://github.com/sagebold99-gif/Ai-academy/actions/workflows/db-migrate-prod.yml
2. Open https://shipaiacademy.com/admin/learning and find "Warm learners and course suggestions".
3. Tick "Show warm learners a next course on their dashboard" and save. Warm learners now see the card on their dashboard.
4. Read the email text, edit it if needed, tick "Send this email" and save (superadmin). Emails start within the
   hour for learners who asked for them.

To switch off, untick and save. Until step 1 is done the admin card says the database update is missing and the
learner pages simply leave the new parts out.

## 6. Privacy notes

- The privacy page (`/privacy`, "Cookies and measurement") says course suggestions by email go only to people who
  asked for them. Change it and `POLICIES_UPDATED` together if these rules change.
- The score never leaves the database. Nothing about a learner's score, lessons or visits is sent to Google or
  Meta: the ad tags only get page views of public pages and four event names
  ([../marketing-tracking.md](../marketing-tracking.md)).
- The compliance count `marketing_emails_30d` in `ops.scan_compliance` does not include `course_suggestion` yet.

## 7. Where the code is

| File | What it does |
|---|---|
| `supabase/migrations/20270105000000_warm_learners.sql` | tables, score, card, email, admin reads |
| `supabase/tests/99_zzzzzzzz_warm_learners_test.sql` | the rules above as SQL assertions |
| `services/notifications/src/templates.ts` (`course_suggestion`) | the email, in the approved words |
| `apps/web/src/app/(app)/suggestion-actions.ts`, `components/suggest/` | card, "Email me course suggestions", visit note |
| `apps/web/src/app/(app)/admin/learning/` | the admin card and its two forms |
| `apps/web/tests/warm-learners.test.ts` | form checks |
