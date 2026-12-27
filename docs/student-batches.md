# Student batches

Asked for by Rishi on 2026-12-27: "add one more section for managing student batches, i can see bacth overview".
Migration `supabase/migrations/20270107000000_student_batches.sql`, tests `supabase/tests/99_zzzzzzzzzz_batches_test.sql`
and `apps/web/tests/batches.test.ts`.

A batch is a group of students taking one course together, with its own dates, timing, seats, instructor and live
classes. Before this, a course held one cohort start date and seat count, and nothing said which students belonged
together.

## Where it is

| Page | Who | What |
|---|---|---|
| Admin > Student batches (`/admin/batches`) | Admins | Every batch as a card under Running, Starting soon and Finished; students not in a batch yet; a form for a new batch |
| One batch (`/admin/batches/<id>`) | Admins | Progress and details, its students, adding, moving and taking out students, its live classes, changing or deleting it |
| Teach > My batches (`/instructor/batches`) | A batch's instructor, the course's instructor, admins | The same overview and batch page without the admin's controls; scheduling, preparing and teaching the batch's classes |
| Course page of a student (`/dashboard/courses/<course>`) | Students in a batch | "Your batch": its name, dates, timing and instructor |

## Rules

- **Only enrolled students join.** Adding someone neither enrols nor charges them, and doesn't change what they bought.
- **One batch of a course per student.** Adding a student who is in another batch of the course moves them. They lose the
  old batch's classes and recordings and get the new batch's.
- **Seats** are optional. A full batch refuses more students, and seats can't be set below the students already in it.
- **Taking a student out** leaves their course and progress alone. A refund, which removes the course, takes them out too.
- **A batch with live classes can't be deleted** until its classes are, because those classes would otherwise open to
  everyone enrolled.
- Every change is in the audit log (`batch.created`, `batch.saved`, `batch.students_added`, `batch.student_removed`,
  `batch.deleted`).

## Selling is separate

The live cohort tier ([course-tiers.md](course-tiers.md)) still sells as before: its price, start date and seats stay on
the course, and its seat count doesn't look at batches. Someone who buys the cohort shows under "Not in a batch yet" until
an admin places them. Self-paced students can be put in a batch too; that doesn't give them the cohort's 1:1 sessions
or the classes marked "Live cohort only".

## A batch's live classes

A class is for one batch when it is scheduled on the batch's page, or with "Batch: ..." under "Who can join" on the
course's Live sessions tab. Then only that batch's students see it listed, get its link, notes, files and recording, and
are reminded of it. It never shows as the next live class on public pages. This is set when the class is scheduled and
can't be changed later; delete the class and schedule it again instead. All other classes work as before.

## Who sees what

- Batches and their students: admins, the batch's own instructor, and the course's own instructor, who already sees
  everyone enrolled in the course.
- A batch's instructor doesn't need to be the course's instructor. They run the batch's classes, and can't edit the
  course, see its other students or change other classes.
- Someone who loses the instructor role loses the batch at once.
- Students never see who else is in their batch.

The tables have no direct access. Pages use `staff_batches`, `staff_batch`, `my_batch` and the `admin_batch_*`
functions, which check the person each time.

## Numbers

All from data the site already keeps: "Lessons finished by the whole batch" is finished lessons over all lessons of all
its students; "Active in 7 days" is students who opened a lesson in the last 7 days. **Attendance isn't shown, because
the site doesn't record who joins a class**: the class itself is in Google Meet, Zoom or another app.

## Before the database update

The pages can go live first. Until the migration is applied, Student batches and My batches say an update is needed, and
everything else works as before. The reminder rule is a trigger on `learn.nudges`, so it works with either version of
the reminder scanner (`20261226400000` or `20261229000000`), whichever a database has.
