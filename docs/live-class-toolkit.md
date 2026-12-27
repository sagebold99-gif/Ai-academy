# Live class toolkit

Rishi asked on 2026-12-25 (01:00 IST): an instructor who takes a live class should have the class topic, speaker
notes, deck and notebooks in one place, with live code (an in-browser runner or Colab notebooks) and notes, and every
essential function enabled.

## What an instructor can do

On **Instructor > Course builder > a course > Live sessions**:

1. Schedule a class with an optional **topic** (shown to learners with the title).
2. Open **Notes, deck and notebooks** for a class (the class plan page) and add:
   - **Speaker notes** (Markdown). Only the course's instructors and admins can read them.
   - **Class notes** for learners (Markdown) and **starter code** for the Python runner.
   - **Materials**, each either a link or an uploaded file, shown to learners or marked "Only instructors":
     - Google Slides, Docs, Drive files and Canva designs show inside the page. Slides also get "Present full screen".
     - GitHub notebook links render in the page, run in the browser and get "Open in Colab".
     - Colab links open in a new tab (Colab refuses to be shown inside other sites).
     - Uploads up to 25 MB: PDF, PowerPoint and Word files, `.ipynb` notebooks, `.py`, notes, images, CSV. PDFs, images,
       PowerPoint decks and Word documents show in the page; notebooks render and run in the page and can be downloaded
       for Colab.
   - Reorder items, hide or show them to learners, remove them.
   - **Edit** on a class (or **Class details** on this page) changes its title, time, length, meeting link or agenda.
     Notes and files stay. Learners see the new details and reminders use the new time, but the site doesn't email them
     about the change. Who can join is set when the class is scheduled.
3. Press **Teach** (or **Start teaching**) for the teaching console: the deck and notebooks as tabs, a **Live code**
   tab with the Python runner, the speaker notes and agenda beside them, a class clock (starts in, minutes in, minutes
   left, turns amber in the last 5 minutes) and the meeting link.
4. To share your screen, press **Present** on the Teach page and share the tab it opens. It has only the slides,
   notebooks and live code: no menu, no speaker notes, no "Only instructors" items and no Ask Ada button.
5. **View as learner** on the class plan opens the learner's class page in a new tab, before the course is published
   too. It leaves out the same things learners don't get: speaker notes, "Only instructors" items, and the join link
   until 15 minutes before the start.
6. **Delete** asks first, then removes the class with its notes and its uploaded files.

Learners open **Class page** from their course page under Live classes. They see the topic, agenda, class notes,
learner materials and a **Try the code** runner, plus the join link 15 minutes before the start and the recording
after. They never see speaker notes or instructor-only items, and cohort-only classes stay closed to self-paced
learners.

In a **lesson** (Course builder > a lesson), **Resources** takes links and uploaded files, and **Preview** shows the
notes as learners will see them, before saving. Learners open a lesson's files from the lesson page. A file is private:
only people who can open the lesson get it, and taking it off the lesson closes it at once.

A class can also be for one batch of students, taught by that batch's instructor: [student-batches.md](student-batches.md).

## How it works

- **Database** (`supabase/migrations/20261226900000_live_class_toolkit.sql`): new `live_sessions` columns `topic`,
  `speaker_notes_md`, `learner_notes_md`, `starter_code`; table `live_session_materials`; function
  `live_class_room(session)` returns what the caller may see; private storage bucket `live-class-files` with files at
  `<course>/<session>/<file>`. Only course editors write; a learner reads a file only through a learner-visible item
  of a class they may join. Tests: `supabase/tests/99_zz_live_class_toolkit_test.sql`.
- **Uploads** go from the browser straight to Supabase Storage, so large files never pass through a Vercel function.
  The page shows them through signed links that last 3 hours.
- **PowerPoint and Word in the page** (`apps/web/src/lib/office`, `components/live/office-view.tsx`): the browser reads
  the file itself, so it goes to no other company's viewer and no package was added. It is a simple view: text, colours,
  pictures, plain shapes, tables (in PowerPoint's default table look) and lists, where the deck put them. Charts, SmartArt and old Windows drawings show as a
  marked box; animations, headers and footnotes are left out. A deck's own speaker notes and hidden slides are never
  shown. **Download the original** is under every file.
- **Lesson files** (`supabase/migrations/20270111000000_instructor_files.sql`): private bucket `lesson-files` with files
  at `<lesson>/<file>`. The resource's link is `/api/lesson-files/<lesson>/<file>`, which checks the storage rules and
  answers with a link that lasts 10 minutes. Uploads a lesson no longer lists are deleted at a later save, after a day.
  The same migration lets classes take Word files. Before it runs, both uploads say what to do instead.
  Tests: `supabase/tests/99_zzzzzzzzzzzz_instructor_files_test.sql`.
- **Ask Ada** is only her picture on instructor pages, and hidden on the Teach and Present pages.
- **Editor** (since 2026-12-26): the scratch pad uses the VS Code editor (Monaco) on computers and the plain box on
  phones; notebook cells keep the plain box. See [coding-playground.md](coding-playground.md).
- **Python runner** (`apps/web/src/lib/python/runner.ts`): Pyodide 314.0.8 (CPython 3.14 in WebAssembly) in a Web
  Worker, loaded from jsDelivr only when someone first presses Run (about 10 MB, then cached by the browser). No server
  cost, nothing touches the database. numpy, pandas, matplotlib and the other Pyodide packages load when imported;
  matplotlib charts show as images. One Python session per page, so notebook cells and the scratch pad share
  variables like one Jupyter kernel. **Stop** ends the session (the only way to halt an endless loop). `input()` and
  network access from Python are not supported. "Loading numpy" lines go away when a run ends, and one matplotlib
  warning about our own chart drawing is hidden; real warnings and errors still show.
- **Pages**: `/instructor/courses/[id]/live/[sessionId]` (class plan), `/instructor/courses/[id]/live/[sessionId]/teach`
  (teaching console), `/instructor/present/[sessionId]` (the tab to share), `/instructor/preview/[sessionId]` (view as learner), `/dashboard/courses/[course]/live/[sessionId]` (learner class page).

## Limits and next steps

- Google Slides speaker notes stay in Google Slides; paste the ones you need into the speaker notes here.
- Google files must be shared as "Anyone with the link can view" for learners to see them.
- A shared whiteboard, live polls, and saving a learner's code are not built yet.
