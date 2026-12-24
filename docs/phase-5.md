# Phase 5: scoring and certificates

_Status: built, in review. Last updated 2026-12-19. Leaderboards added in their own PR._

## What it adds

| Area | For instructors and admins | For learners |
|---|---|---|
| Grading rules | New **Grading** tab on each course: weights for quizzes, assignments and exams (must add up to 100), overall pass mark, whether every lesson must be finished and every exam passed, and a switch to turn certificates off | "Your score" card on `/dashboard/courses/<slug>` with the overall score, each part, and what is still needed |
| Scores | Table of every enrolled learner: lessons done, each part, overall score, and whether they can claim or already hold a certificate | Score updates as soon as a quiz, assignment grade or exam result changes |
| Certificates | Admins can revoke a certificate (reason required) or restore it from the same table | **Get my certificate** button once the rules are met; `/dashboard/certificates` lists them all |
| Verification | — | Public page `/certificates/<code>` anyone can open to check a certificate, printable or saved as PDF from the browser (one A4 landscape page with a QR code back to the page; LinkedIn buttons for the owner, see [certificates.md](certificates.md)); `/certificates` looks a code up. Footer link "Verify a certificate" |

## How the score is worked out

All in one database function, `compute_course_score`, so the learner card, the instructor table and the claim
check always agree.

- **Quizzes:** best attempt on each quiz lesson, averaged. A quiz not tried yet counts as 0.
- **Assignments:** graded points over the total points of all published assignments. Ungraded or missing work
  counts as 0.
- **Exams:** best finished attempt on each published exam, averaged.
- **Overall:** weighted average of the parts the course actually has; the weights of missing parts are spread
  over the others. Rounded down, so nobody is rounded up into a pass. A course with nothing graded scores 100,
  and finishing the lessons is what counts.
- Defaults when an instructor never opens the Grading tab: 20 / 30 / 50, pass mark 60, all lessons and all exams
  required, certificates on.

## Tools used

- Supabase Postgres, RLS, SECURITY DEFINER RPCs (`supabase/migrations/20261218000600_phase5_scoring_certificates.sql`),
  tests in `supabase/tests/50_certificates_test.sql` (42 checks, run by CI on Postgres 17).
- Next.js server components and server actions through `lib/action.ts`; schemas in
  `apps/web/src/lib/validation/builder.ts`, unit tests in `apps/web/tests/certificates.test.ts`.
- Certificates are plain HTML pages printed by the browser. No PDF library, image service or paid tool.

## Security model

- `certificates` has no table privileges for signed-in or anonymous users. Learners read their own through
  `my_certificates` / `my_course_score`; the public page uses `verify_certificate`, which returns only what is
  printed on the certificate (name, course, score, dates, code, revoked or not). No user ids or emails.
- Codes are 12 random characters from a 32-letter alphabet without look-alike letters (about 60 bits), so they
  can't be guessed or counted through.
- `claim_certificate` re-checks every rule in the database, takes an advisory lock per learner and course, and is
  idempotent: claiming twice returns the same code. A revoked certificate can't be claimed again.
- The certificate keeps a snapshot of the learner's name, the course title and the score at the time it was
  issued, so later edits don't change an issued certificate. Learners need a full name on their profile first.
- Only course editors can change grading rules (`staff_save_grading`), only admins can revoke or restore
  (`admin_set_certificate_revoked`). Issue, revoke, restore and rule changes go to the audit log.

## Database changes (000600)

Tables `course_grading`, `certificates`; internal `new_certificate_code`, `compute_course_score`; learner RPCs
`my_course_score`, `claim_certificate`, `my_certificates`; public `verify_certificate`; editor and admin RPCs
`staff_save_grading`, `staff_course_scores`, `admin_set_certificate_revoked`.

## Verification checklist

- [x] DB tests pass locally on Postgres 16 (Phase 1, LMS, builder, exam and certificate suites).
- [ ] Migration applied to `ai-academy-dev` (after 000500; waits on the owner's approval in Supabase).
- [ ] CI green (lint, typecheck, unit tests, build, DB tests).
- [ ] As an instructor: open Grading, try weights that add up to 90 (refused), save 0 / 40 / 60 with pass mark 50.
- [ ] As a learner without a full name: finish the course, press Get my certificate; you are asked to add your name.
- [ ] Add the name, claim again: you land on `/certificates/AIA-…`, which also opens signed out in a private window.
- [ ] Print the page: header and footer are hidden, the certificate fits one landscape page.
- [ ] As an admin: revoke with a reason. The public page shows Revoked, the learner can't claim again; Restore works.
- [ ] `/certificates` with a wrong code shows "Codes look like…"; a well-formed unknown code shows "couldn't find".

## Leaderboards (added 2026-12-19)

Migration `20261219000900_phase5_leaderboards.sql`, tests `supabase/tests/80_leaderboard_test.sql`.

- Each course hub (`/dashboard/courses/<slug>`) shows a **Leaderboard** card: the top 10 by overall score, ranks shared on
  a tie, a mark for learners who hold a certificate, and the learner's own place.
- **Hidden by default.** A learner appears only after pressing **Show me** (one switch for every course, `Hide me`
  undoes it). Before that they still see where they would stand.
- Only a short name is shown: first name and last initial ("Asha R."). No emails, no full names.
- Only people enrolled in the course, and its editors, can see its board. Anonymous visitors can't.
- Instructors can turn a course's board off on the **Grading** tab (on by default). A course with nothing graded has no board.
- Scores come from `compute_course_score`, so the board always matches "Your score". The board works the score out for
  every shown learner on each view; fine for hundreds of learners per course, and a cached table can come later if needed.

Also fixed in Phase 5: the "what's still needed" list failed for anyone not enrolled or for an unpublished course
(a text literal added to a text array). Covered by a new check in `50_certificates_test.sql`.

### Verification checklist

- [ ] A learner who never pressed Show me isn't listed, but sees "You'd be #N".
- [ ] After Show me they appear as first name + last initial, and Hide me removes them.
- [ ] Turning the board off on the Grading tab hides the card for learners.
