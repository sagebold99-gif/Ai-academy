# Phase 4: timed exams

_Status: built, in review. Last updated 2026-12-18._

## What it adds

| Area | For instructors and admins | For learners |
|---|---|---|
| Exams | New **Exams** tab on each course: create a timed exam, set the time limit, pass mark, attempts allowed, optional open and close times, question and option shuffling, and when answers are shown | Exams section on `/dashboard/courses/<slug>` with attempts left, best score and a Start, Resume or Try again button |
| Questions | Same editor as quizzes, plus points per question, up to 200 questions; optionally draw a random subset per attempt | Questions in the order the server picked for that attempt |
| Timer | The clock is the database's. Attempts end at start + time limit, or at the close time if that comes first | `/dashboard/exams/<attempt>`: countdown, autosave on every click, auto hand-in at zero, warning before leaving the page |
| Results | Results card per exam: attempts, best score, passed or not, link to each learner's last attempt with answers | Score, pass or fail, and the correct answers if the instructor allows it |

## Tools used

- Supabase Postgres, RLS, SECURITY DEFINER RPCs (`supabase/migrations/20261218000500_phase4_timed_exams.sql`),
  tests in `supabase/tests/40_exams_test.sql` (50 checks, run by CI on Postgres 17).
- Next.js server components and server actions. Instructor actions go through `lib/action.ts` (signed in,
  instructor or admin, Zod). The learner autosave and hand-in are plain server functions that check the session
  and parse with Zod before calling the RPC. Schemas in `apps/web/src/lib/validation/builder.ts`, unit tests in
  `apps/web/tests/exams.test.ts`.
- No paid services.

## Security model

- `exam_attempts` has no table privileges for signed-in users at all. Every read goes through
  `get_exam_attempt`, `learner_course_exams` or `staff_exam_results`, which decide what to reveal.
- `exam_questions` (with the answer key) is readable only by the course's editors. Learners get questions
  through `exam_attempt_view`, which strips the key while an attempt is open and afterwards unless
  `show_answers` allows it (right after hand-in, after the close time, or never).
- The server fixes each attempt's question set, option order and deadline when it starts. The browser timer is
  only a display; answers saved after deadline + 30 seconds are refused, and the attempt is graded as timed out.
- One open attempt per learner and exam (partial unique index plus an advisory lock in `start_exam`), attempts
  limited by `max_attempts`, enrollment and published state checked on start.
- Questions are locked once anyone has started the exam, so scores always match the questions taken. An exam
  with attempts can be archived but not deleted. Publishing needs at least one question.
- Starts, hand-ins and question saves are written to the audit log.

## Database changes (000500)

Tables `exams`, `exam_questions`, `exam_attempts`; helpers `can_edit_exam`, `exam_has_attempts`; internal
`finalize_exam_attempt`, `exam_attempt_view`; learner RPCs `start_exam`, `save_exam_answer`, `submit_exam`,
`get_exam_attempt`, `learner_course_exams`; editor RPCs `staff_get_exam`, `staff_save_exam`,
`staff_exam_results`; `finalize_expired_exam_attempts` for the service role only.

Expired attempts are closed whenever anyone reads them, so no scheduled job is needed. A later phase can call
`finalize_expired_exam_attempts()` from a cron job so results tables never show stale "in progress" rows.

## Verification checklist

- [x] DB tests pass locally on Postgres 16 (Phase 1, LMS, builder and exam suites).
- [ ] Migration applied to `ai-academy-dev` (waits on the owner's approval in Supabase).
- [ ] CI green (lint, typecheck, unit tests, build, DB tests).
- [ ] As an instructor: create an exam with 3 questions (one multiple-answer, different points), 2-minute limit,
      2 attempts, publish it. Publishing an exam with no questions is refused.
- [ ] As a learner: start, answer two questions, reload the page (answers and timer survive), let the timer run
      out; the attempt is handed in automatically and scored.
- [ ] Try again: the second attempt has the same or a shuffled order; a third start is refused.
- [ ] Instructor: Results shows best score and pass; questions are now locked; Delete is gone, Archive works.
- [ ] Set "Show correct answers" to Never: the learner sees only the score.
- [ ] A second instructor can't open the exam or its results (`/forbidden`), a signed-out visitor is sent to sign in.

## Not in this phase

- Certificates and course-level scoring (Phase 5).
- Question banks shared across exams, essay questions graded by hand, proctoring.
