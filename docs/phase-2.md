# Phase 2: course builder, video, live sessions, assignments, progress

_Status: built, in review. Last updated 2026-12-18._

## What it adds

| Area | For instructors and admins | For learners |
|---|---|---|
| Course builder | `/instructor`: create courses (draft), edit details and price, add/rename/delete/reorder modules and lessons, publish/unpublish | Published courses appear in the catalog |
| Lessons and video | Lesson editor: type, length, free preview, video, Markdown notes, resource links | Player with resume position, notes, resources |
| Quizzes | Quiz editor (2 to 8 options, single or multiple answer, explanations); answer keys stay on the server | Quizzes scored on the server, idempotent submits |
| Live sessions | Schedule Meet/Zoom/Jitsi/YouTube Live links, cancel, add recordings | `/dashboard/courses/<slug>`: join link from 15 minutes before start, recordings after |
| Assignments | Create, publish/archive, grade with points and feedback, return for revision | Submit text and/or https link, see grade and feedback, resubmit when returned |
| Progress | Learners tab: progress, quizzes passed, submissions to grade, last seen | Dashboard progress, completion |

## Tools used

- Supabase Postgres, RLS, SECURITY DEFINER RPCs (`supabase/migrations/20261218000300_phase2_lms.sql`,
  `20261218000400_phase2_builder_live_assignments.sql`), tests in `supabase/tests/20_lms_test.sql` and
  `30_builder_test.sql` (run by CI on Postgres 17).
- Next.js App Router server components and server actions; every action goes through `lib/action.ts`
  (signed in, role check, Zod parsing). Schemas in `apps/web/src/lib/validation/builder.ts`, unit tests in
  `apps/web/tests/builder.test.ts`.
- Video: **YouTube (unlisted, played through youtube-nocookie.com)** or a direct https link to a video file. Both
  are free. Paid hosts (Cloudflare Stream, Bunny, Mux) are allowed by the schema but not wired up; they need an
  account and the owner's approval.

## Security model

- Instructors edit only their own courses; admins edit all (`can_edit_course`). Enforced by RLS and in every
  `staff_*` RPC, not only in the UI.
- Course status and publish time change only through `staff_set_course_status` (a trigger blocks direct writes).
  Publishing needs at least one lesson. Non-admins can't reassign a course's instructor.
- Once published, modules and lessons can be edited and added but not deleted (unpublish first). A course with
  enrollments can't be deleted.
- `live_sessions.join_url` and `recording_url` are not readable through the table API. They come only from
  `live_session_links()`: always for the course's editors; for enrolled learners of a published course from
  15 minutes before the start until the end (join) or after (recording).
- Quiz answer keys are not granted to `authenticated`; editors read them through `staff_get_quiz`, and
  `staff_save_quiz` validates and replaces a quiz atomically.
- Assignment submissions: one per learner per assignment, editable only after "return for revision", locked
  once graded. Late submissions are flagged. Grades and returns are audited.
- Phase 1 advisor fixes folded in: trigger functions no longer executable by API roles; indexes added for
  foreign keys flagged as unindexed.

## Database changes (000400)

Tables `live_sessions`, `assignments`, `assignment_submissions`; helpers `can_edit_course`,
`can_restructure_course`, `can_edit_lesson`, `course_has_enrollments`; RPCs `staff_reorder_modules`,
`staff_reorder_lessons`, `staff_get_quiz`, `staff_save_quiz`, `live_session_links`, `submit_assignment`,
`grade_submission`, `staff_course_roster`; `staff_set_course_status` redefined (owner-scoped, needs lessons).

Applied to `ai-academy-dev` on 2026-12-18 (000300 and 000400). Supabase security advisor after applying: the only
findings are the intended RPCs being callable by signed-in users (each checks the caller itself) and `is_staff`
callable by `anon` (needed because catalog RLS policies call it for signed-out visitors).

## Verification checklist

- [x] DB tests pass locally on Postgres 16 (Phase 1, LMS and builder suites, about 60 builder checks).
- [x] Migration applied to `ai-academy-dev`; policies and functions match the tested version.
- [ ] CI green (lint, typecheck, unit tests, build, DB tests).
- [ ] On the test site, as an instructor: create a course, add a module and a video lesson (unlisted YouTube),
      add a quiz lesson with 2 questions, publish.
- [ ] As a second instructor: can't open or edit the first instructor's course (`/forbidden`).
- [ ] As a learner: enroll, watch, mark complete, take the quiz, see progress on the dashboard.
- [ ] Schedule a live session starting in 10 minutes: learner sees "join link appears 15 minutes before"
      until then, then a Join button; a signed-out visitor never gets the link.
- [ ] Assignment: learner submits a link, instructor grades with feedback, learner sees the grade; return for
      revision lets the learner resubmit once more.
- [ ] Learners tab shows the learner's progress and pending submissions.

## Not in this phase

- Paid enrollment and checkout (Phase 3, payments framework first, Razorpay last).
- Drag and drop reordering (up/down buttons for now), file uploads for assignments (links instead, no storage
  costs), paid video hosting with signed URLs.
