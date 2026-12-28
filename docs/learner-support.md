# Learner support: course discussion, 1:1 sessions, career help

_Added 2026-12-24 (Rishi: "Adress the gap and start new task to fix it", after the market gap report).
Migration `supabase/migrations/20261224700000_learner_support.sql`, tests `supabase/tests/94_learner_support_test.sql`.
Builds on [trust-basics.md](trust-basics.md)._

People around a course, not just lessons: a place to ask questions, a way to book time with the instructor, and a
page on turning the course into a portfolio and a stronger interview.

## Course discussion

- Where: My learning > course > Discussion (`/dashboard/courses/<course>/discussion`).
- Who: learners enrolled in a published course, the course's instructor and admins. Nobody else can read it.
- Learners ask (10 questions a day at most) and reply (50 replies a day). Names show as first name and last initial.
- A reply from the course's instructor or an admin marks the question answered, shows an "Instructor" label, and
  emails the person who asked (template `discussion_answered`; the answer itself stays on the site).
- Instructors and admins can pin, hide, reopen or mark answered a question, and hide a reply. Every action is in the
  audit log.
- Ada, the AI tutor, can answer first from the course's lessons once the superadmin hands that over
  ([automation/hand-overs.md](automation/hand-overs.md)). Her answer is labelled as an AI's, and a reply from the person who asked
  opens the question for the instructor again.
- Admin > Course questions lists unanswered questions across courses, and Admin > Inbox counts them.

## 1:1 sessions

- Where: My learning > 1:1 sessions (`/dashboard/sessions`); a "Book a 1:1 session" button on the course page in
  My learning for cohort learners.
- Who can ask: learners in a course's live cohort (and staff), since 2026-12-24 ([course-tiers.md](course-tiers.md)).
  Before the tiers it was anyone on a paid course. Others see that sessions come with the live cohort.
- Kinds: capstone review, mock interview, resume review, career chat, doubt session. Two open requests at a time.
- Admin > 1:1 sessions: book (date, time and joining link), decline with a note, or mark done. Booking or declining
  emails the learner (template `session_request_updated`). Admin > Inbox counts requests waiting.
- Nothing is booked automatically. Each request waits for an admin.

## Career help page

`/careers`, linked from the site header: how to present the capstone, how to write the resume line, how to ask for a
session, and what interviews tend to probe for each course. It says plainly that we don't promise jobs or placements.
It also has a practice scene and a private skill check: [career-skills.md](career-skills.md).

## Office hours

Weekly office hours need no new feature: add them as live sessions on a course (Course builder > course > Live). The
course page then shows "Next live class", and the home page mentions live classes while one is scheduled
([trust-basics.md](trust-basics.md)).

## Before it works on production

1. Merge the trust basics pull request, then this one.
2. Apply both migrations: GitHub > Actions > db-migrate-prod, dry run first, then with "apply" ticked.
3. Emails go out only once the email sender is set up ([email-sender.md](email-sender.md)); until then they wait in
   the outbox and the pages still show everything.
