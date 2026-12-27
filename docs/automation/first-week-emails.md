# First-week emails and stopping reminders

- Status: **built, everything off**. Migration `20261229000000_first_week_emails.sql`. Part of phase 2 of the agent
  operations design (Rishi, 2026-12-25: "Build it now, switch on later").
- Agent: Learner success. No model is used: the words are fixed text that the superadmin approved.

## 1. The three emails

Counted from the learner's **first** course. Each goes once per learner, ever.

| Email | When | Only if |
|---|---|---|
| `first_start` | 20 hours to 3 days after joining | They haven't opened a lesson |
| `first_ask` | 3 to 6 days | The tutor is on (the text points to it) |
| `first_week` | 7 to 10 days | They finished a lesson and were active in the last 6 days. Quiet learners get the quiet-learner reminder instead, never both |

- Nothing for suspended accounts, unpublished or finished courses, or people who stopped reminders.
- Sent 09:00 to 20:00 IST, at most 40 a day (the free email plan allows 100 a day for everything), and never within 20
  hours of another first-week or quiet-learner email. The scanner `first-week` runs hourly in the clock tick.
- The stop switch holds them (`notify.held`).
- The welcome email at sign-up is unchanged.

## 2. Approving the words

Admin > Learning team > First-week emails. Texts live in `learn.email_texts`. Saving one with "Send this email" ticked is
the approval of exactly those words: superadmin only, checked in SQL, recorded in `audit_log` as
`learn.first_week_saved` with the old and new text. The email that goes out uses the saved text word for word, plus the
greeting, a course button and the stop link. Placeholders: `{course}`, and in the day 7 email `{done}` and `{total}`.

To change the default words in code, write a migration that also sets `enabled = false`.

## 3. Stopping reminders

- First-week, quiet-learner and live class emails end with "Stop reminders", which opens `/email/reminders?token=…`. No
  sign-in. Opening the page changes nothing, because mail scanners open links; the button does.
- The same emails carry `List-Unsubscribe` and `List-Unsubscribe-Post` (RFC 8058), so the mail app can show its own button.
  It POSTs to `/api/email/unsubscribe`.
- The token (`learn.email_prefs`) is random, one per person. All it can do is switch that person's reminders off or on.
  Stopping also deletes reminders still waiting in the outbox.
- Since migration `20270105000000` the same stop link also switches off course suggestion emails
  ([warm-learners.md](warm-learners.md)).
- One switch covers all three kinds. Trade-off: someone tired of tips also loses live class reminders; the page says so,
  and the same link turns them back on. Split it if learners ask.
- Not reminders, always sent: answers, help replies, receipts, certificates, account emails. The newsletter has its own link.
- The compliance officer now counts only reminders that went out **without** a link (queued before the migration).

## 4. Switching on

1. Merge, then apply the migration.
2. Admin > Learning team: read each email, change the words if needed, tick "Send this email", save.

## 5. Tests

`supabase/tests/99_zzzzzz_first_week_test.sql`, `services/notifications/tests/notifications.test.ts`,
`apps/web/tests/reminder-emails.test.ts`.
