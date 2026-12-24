# Production functional test results

Run: 2026-12-22, 1:20 PM to 4:15 PM IST, on https://ai-academy-prod.vercel.app (live build `cc00bf6`).
Plan: [prod-functional-test-plan.md](prod-functional-test-plan.md). Tester: Claude, in its own cloud browser,
signed in with the three `[TEST]` accounts listed in the plan.

Legend: **Pass**, **Fail** (bug number in brackets), **Blocked** (why), **Not run** (why).

Security findings from the code review that ran beside this test are kept out of this public file. They are in
Rishi's private plan document.

## 1. Signed out

| # | Result | Notes |
|---|---|---|
| P1 | Pass | Home, hero, course cards, "Start the free course" |
| P2 | Pass | 3 courses; paid ones show ₹1,50,000 + GST and "Sign in to preview" |
| P3 | Pass | Bad certificate code says not found. /news shows its empty state only after 3–5 s of loading skeletons (E9) |
| P4 | Pass | /dashboard, /learn, /admin, /instructor, /checkout go to /login?next=… |
| P5 | Pass | robots.txt disallows app routes; 404 page shows (its tab title is just "AI Academy", E12) |
| P6 | Fail [B9] | On a phone-width screen the public header hides Courses and Learning paths and has no menu button |

## 2. Sign-in

| # | Result | Notes |
|---|---|---|
| A1 | Pass, with a gap [B1] | "We emailed …" shows with the code box, but the email has only a link and no 6-digit code |
| A2 | Blocked | No code in the email (B1) |
| A3 | Pass | Link opened in another browser signs in through /auth/link and lands on /dashboard |
| A4 | Pass | An already-used link shows "That sign-in link has expired or was already used" |
| A5 | Not run | Needs a code (B1) |
| A6 | Pass, with a gap [B8] | Hourly-limit message shows; the email field is cleared after the error |
| A7 | Pass | Sign out clears the session; protected pages redirect again |

The site can send only about 2 sign-in emails an hour (built-in Supabase sender, B1). That paced the whole run.

## 3. Student (`rushipanchal2+aa-student@gmail.com`)

| # | Result | Notes |
|---|---|---|
| S1 | Pass | Empty dashboard points to the free course. Greeting reads "Welcome back, [TEST]" on a first visit (E13) |
| S2 | Pass | Enrolled in Intro to Applied LLM Engineering |
| S3 | Pass | Lesson loads, Complete & continue works (3–4 s), progress updates. Lesson 1 shows "1h" and "60m" |
| S4 | Pass, with a gap [B5] | Quiz 4/5 = 80%, explanations shown. Question 3 says "select all that apply" twice |
| S5 | Not run | The free course has no assignments |
| S6 | Pass | The 3 draft exams are hidden from students |
| S7 | Partly run | Empty state is right. A full certificate needs all 13 lessons and 4 more quizzes; not done in this run |
| S8 | Fail [B3, B4] | Saving works. A validation error wipes everything typed; the State box shows "Select…" after saving until reload |
| S9 | Pass, with a gap [B7] | Ticket "[TEST] Functional test ticket" sent and shows "We're on it". Sidebar highlights two items |
| S10 | Pass (stopped before ordering) | Maharashtra: CGST 9% + SGST 9% = ₹1,77,000; bad coupon message right. Risks in E1 |
| S11 | Pass | Orders empty state |
| S12 | Pass | /admin and /instructor show the 403 page |
| S13 | Pass | Leaderboard show/hide works (left hidden) |

The course progress page shows "Quizzes · 20% of score — 20%", which reads like the weight twice (B6).

## 4. Instructor (`rushipanchal2+aa-instructor@gmail.com`)

| # | Result | Notes |
|---|---|---|
| I1 | Pass | Instructor home lists own courses (none) and the New course form |
| I2 | Pass | `[TEST] Functional test course` created as a draft; its public page shows 404 to visitors |
| I3 | Pass, with gaps [B3, B20] | Module and two lessons added, notes and resources saved, lessons moved with the arrows. A `javascript:` resource link is refused, but the error wipes the lesson notes typed (B3). Header says "1 modules" (B20). Delete not pressed |
| I4 | Pass, with a gap [B21] | Quiz question saved with the right answer (checked in the database), but after saving the "correct" tick disappears until the page reloads. Draft assignment created |
| I5 | Pass (page only) | Exams page and form load; no exam created |
| I6 | Pass (empty) | Grading rules save; Learners shows "Nobody has enrolled yet" |
| I7 | Pass (page only) | Live session form loads; nothing scheduled, so no learner was notified |
| I8 | Pass | /admin and another instructor's course pages show the 403 page |

Course details also save. Their price hint still says "Paid checkout arrives with payments", though checkout exists (B22). An
instructor can set their own price and publish with no review (see the private plan).

## 5. Admin and superadmin (`rushipanchal2+aa-admin@gmail.com`)

| # | Result | Notes |
|---|---|---|
| D1 | Pass | Counts right (5 users, 1 instructor, 2 admins). The Suspended card opens the unfiltered user list (B17) |
| D2 | Fail [B2] | Users & roles shows "Something went wrong" every time, so roles can't be granted in the app |
| D3 | Blocked | Suspending needs the Users page (B2) |
| D4 | Pass | All 3 courses with price, lessons, enrolled, completed. Unpublish not pressed |
| D5 | Pass, with gaps [B12] | Approvals, Billing and Referrals load. Billing shows GST 18% charged while GSTIN and seller state are empty |
| D6 | Pass | Audit log lists sign-ups, enrolment, profile edits, agent switches, the earlier order. Changes show as raw JSON (E3) |
| D7 | Fail [B10, B11, B13] | Inbox, Agent team, Memory, Weekly plan, Learning team, Content, Videos load. Saving the daily digest fails. The test help ticket sits "Waiting for its agent" and no page lets a person read or answer it |
| D8 | Fail [B10] | "Make me the superadmin" fails with "Something went wrong", so nobody can approve agent work |

Cause of B10, from the database log: `UPDATE requires a WHERE clause`. Supabase blocks an UPDATE with no WHERE when it
comes through the website's database connection, and nine admin save functions update a one-row settings table that way:
`ops_admin_claim_superadmin`, `ops_owner_hand_superadmin`, `ops_admin_save_settings`, `learn_admin_save_settings`,
`content_admin_brand_save_profile`, `content_admin_video_save_settings`, `content_admin_youtube_save_settings`,
`content_admin_news_save_settings`, `content_admin_reels_trial_save`. The local test database doesn't load that guard,
so the tests passed.

## 6. Affiliate

F1: Not run. No affiliate test account was made.

## 7. Across the app

| # | Result | Notes |
|---|---|---|
| X1 | Fail [B2] | Vercel runtime errors during the run: only "Failed to load users" (twice) |
| X2 | Fail [B10] | Database log: "UPDATE requires a WHERE clause" 4 times, including 2026-12-21 20:22 and 2026-12-22 07:48 UTC, before this test, so B10 had already blocked a real attempt |
| X3 | Partly pass | Home, dashboard and lessons open in about 1–2 s; news, help, profile, checkout, content and audit show loading skeletons for 2–5 s (E6) |

## Bugs

Severity: **Critical** stops a core job, **High** hurts real users or money, **Medium** confusing or broken in part,
**Low** cosmetic.

| # | Severity | Where | Bug | Likely fix |
|---|---|---|---|---|
| B10 | Critical | Admin > Agent team, Learning team, Content settings | "Make me the superadmin" and 8 other settings saves fail (UPDATE without WHERE is blocked) | **Fixed** (migration `20261224150000_fix_update_without_where.sql`, guard test `48_safeupdate_test.sql`); applied to the prod database on 2026-12-22 at Rishi's word |
| B2 | Critical | Admin > Users & roles | Page crashes: the join from profiles to user_roles is ambiguous (two links) | **Fixed**: the page names the link `user_roles!user_roles_user_id_fkey(role)`; live with the next deploy of `main` |
| B1 | High | Sign-in email | Email has a link but no 6-digit code, and only about 2 emails an hour can be sent | **Closed** (Dec 24): sign-in codes come from the academy's own sender (custom SMTP); round 2 signed in by code |
| B11 | High | Help | A student's ticket is never answered: the help agent is paused, the worker isn't running, and no admin page shows tickets | **Fixed in code**: Admin > Help requests lists, answers and closes tickets; open ones show in the inbox (migration `20261224200000_help_desk.sql`); applied to the prod database on 2026-12-22 at Rishi's word |
| B12 | High | Checkout and invoices | 18% GST is added while the seller has no GSTIN; with no seller state the tax is split CGST+SGST by default | **Fixed in code** (Rishi chose "Block paid checkout"): paid courses can't be quoted, ordered or have a payment recorded until the seller GSTIN and state are saved (migration `20261224300000_paid_checkout_gate.sql`, applied to the prod database on 2026-12-22 at Rishi's word); merged to `main` in PR #75 |
| B19 | High | All app emails | Welcome, help-answered, invoice and reminder emails are queued but nothing sends them on Vercel | **Closed** (Dec 24): the email job sends the queue; production outbox had 12 sent, none waiting or failed |
| B9 | Medium | Public header on phones | Courses and Learning paths are hidden with no menu button | **Live** (PR #73): a menu button opens Courses, Learning paths and Verify a certificate on phones |
| B3 | High | Profile, lesson editor | A validation error wipes everything typed, including long lesson notes | **Live** (PR #73): shared `useActionForm` keeps what was typed after an error (FormShell forms, profile, quiz editor, Help) |
| B13 | Medium | Admin > Agent team | 25 agents read "On, not run yet" although nothing can run them | **Fixed** (PR #79): while no agent has ever run, agents read "On, waiting for the worker" and the page says the worker isn't set up |
| B4 | Low | Profile | After saving, State shows "Select…" until the page reloads | **Fixed** (PR #73): the form keeps the saved State after saving |
| B5 | Low | Intro course quiz | Question 3 says "select all that apply" twice | **Fixed** (PR #79): the quiz skips its own "Select all that apply" line when the question already says it |
| B6 | Low | Course progress | "Quizzes · 20% of score — 20%" reads like the weight twice | **Fixed** (PR #79): label reads "Quizzes · counts for 20% of the total" above the score |
| B7 | Low | Help | Sidebar highlights both My learning and Help | **Fixed** (PR #79): the longest matching menu item wins across all sections |
| B8 | Low | Sign-in | Email box is cleared after the hourly-limit error | **Fixed** (PR #79): the email box keeps the address after an error |
| B14 | Low | Public course page | Footer shows "Sign in" while signed in | **Fixed** (PR #79): the footer shows My learning when signed in |
| B15 | Low | Dashboard, avatar | "Welcome back" on a first visit; initials take punctuation ("[S") | **Fixed** (PR #79): "Welcome" until the first enrolment; initials use letters only |
| B16 | Low | /login | Signed-in visitors go to /dashboard and the `next` page is ignored | **Fixed** (PR #79): a signed-in visit to /login goes to a safe `next` page |
| B17 | Low | Admin overview | "Suspended" card opens the unfiltered user list | **Fixed** (PR #79): the card opens /admin/users?suspended=1, a suspended-only list |
| B20 | Low | Course builder | "1 modules · 1 lessons" | **Fixed** (PR #79): "1 module · 1 lesson" on the course page and builder |
| B21 | Medium | Quiz editor | After "Save quiz" the correct-answer tick clears until reload, so it looks lost | **Live** (PR #73): the quiz editor keeps its ticks after saving |
| B22 | Low | Course details | Price hint says "Paid checkout arrives with payments" though checkout is live | **Fixed** (PR #79): the hint says buyers pay the price plus 18% GST once the seller GSTIN is saved |


Status on 2026-12-22, 7:00 PM IST: every bug has a fix in code. B10, B2, B11, B12 and the PR #73 fixes are live; PR #79 has the
rest. B1 (sign-in code email) and B19 (app emails) still need Rishi's SMTP and secrets setup; see [SETUP-CHECKLIST.md](../SETUP-CHECKLIST.md).

## Enhancements

| # | Area | Enhancement | Why |
|---|---|---|---|
| E1 | Money and trust | Terms, privacy, refund and contact pages; link them in the footer and at checkout; show UPI/bank details at checkout | Needed before anyone pays ₹1,77,000 |
| E2 | Support | Human help-desk queue: list, read, reply, close tickets, with the agent as an optional helper | Works before agents are switched on |
| E3 | Admin | Readable audit log (before → after), filters, CSV export; log course content and price edits | 30 instructors editing courses |
| E4 | Users at scale | Invite or import students by CSV, cohorts (batches) with start dates, bulk enrol, search and export | 111–500 students in cohorts |
| E5 | Teaching | Co-instructors per course, admin review before an instructor publishes or changes a price | Many instructors, one owner |
| E6 | Speed | Cut the 2–5 s loading skeletons on news, help, profile, checkout, content, audit | Feels slow on phones |
| E7 | Navigation | Phone menu on public pages, a learning-paths index, News in the header | Visitors can't find pages |
| E8 | Profile | Avatar upload, plain wording (no "Supabase Auth"), hide WhatsApp until built, states A–Z | Polish |
| E9 | Learning | "Progress to certificate" panel; rename "Time learned" or count real time | Clearer goals |
| E10 | Agents | Seed help notes so the help agent has answers on day one; hide repo file paths from admin copy | Cold start |
| E11 | Admin | "View as student" preview for a course; quick links from overview cards with filters | Faster checks |
| E12 | Reliability | Error tracking and uptime alerts (free tiers), a status line on Admin overview | Know before students tell you |
| E13 | Small | 404 tab title, first-visit greeting, payment window note on closed orders | Polish |


## Test data left on production

All of it is labelled `[TEST]` and can be removed when Rishi decides.

- Accounts: `rushipanchal2+aa-student@gmail.com`, `rushipanchal2+aa-instructor@gmail.com`, `rushipanchal2+aa-admin@gmail.com`.
- Student: enrolled in the free course, lesson 1 and its quiz done, profile headline and state set, leaderboard hidden,
  one help ticket "[TEST] Functional test ticket" (and its waiting agent task).
- Instructor: draft course `[TEST] Functional test course` (`/courses/test-functional-course`) with one module, two
  lessons, one quiz question and one draft assignment.
- Admin: nothing changed. The superadmin seat is still empty because the claim failed (B10).
- No order was placed and no email went to anyone outside Rishi's inbox; 4 sign-in emails were sent to the test addresses.

## Round 2: 2026-12-24, 8:30 to 9:30 PM IST

Rishi asked: "test entire app thoroughly". Same three `[TEST]` accounts, same rules (nothing paid, published or sent to
anyone outside the academy's own inboxes). Live build `7f81744` (PR #97 enrol fix included). The read-only service
checks of the same evening are in [readiness-2026-12-24.md](readiness-2026-12-24.md).

### What worked

- **Admin** (as `[TEST] Admin`): all 25 admin pages and their tabs load with no error, none over about 2 s; filters on
  Users, Help, Reviews, Sessions, Billing, Audit work; phone width has a working menu.
- **Course builder**: create a draft course, modules, lessons (video and quiz), edit, reorder, delete, quiz ticks kept
  after save and reload, details, outcomes, tags, cohort tier (validation on seats), instructor profile (https only),
  assignment, draft exam with questions and settings, grading weights must add up to 100, live session on a draft
  course (no email). Every save 1 to 3 s. The three real courses' builder pages load (20, 19 and 13 lessons).
- **Learner** (as `[TEST] Student`): course pages with both tiers, lesson player (video and reading), "Complete &
  continue", progress 2/13 to 13/13 everywhere, quizzes (fail, explanations, retake, best score counts), instant tutor
  answered in about 5 s and correctly, final exam (timer, autosave, 15/15), certificate `AIA-AJ4F-5LPR-GXZJ` issued and
  verifiable, bad certificate code says not found, help request sent, profile saved, role guards send a learner from
  /admin and /instructor to a 403 page, course discussion post (enrolled learners only), phone width fine.
- **Sign-in**: email code sign-in works (8-digit code from the custom sender).

### Bugs (round 2)

| # | Severity | Where | Bug | Status |
|---|---|---|---|---|
| B23 | High | Admin > Users & roles | Any admin could suspend the superadmin or remove their roles, in one click with no confirm | **Live** (PR #100): database guard (migration `20261226500000`, applied on production 2026-12-24, 11:15 PM IST) + confirm prompts |
| B24 | Medium | Locked lesson in a paid course | "Checkout arrives in Phase 3" and a disabled "Buy now · coming soon", while checkout is live; the free-preview banner had no buy link for paid courses | **Live** (PR #100): both link to checkout |
| B25 | Medium | Course builder header | "Preview" on a draft course opens a 404 (the public page only shows published courses) | **Live** (PR #100): drafts say the public page appears once published; published courses show "View live page". A real draft preview is enhancement E14 |
| B26 | Medium | Course builder, Admin > Courses | Delete lesson, delete module (with all its lessons), publish and unpublish happen with no confirm | **Live** (PR #100): confirm prompts |
| B27 | Medium | Admin > Agent team > Health | "The private model route answers" shows OK with the detail "not tested yet" | **Live** (same migration) |
| B28 | Medium | Help (learner and admin) | A holding reply ("Our team is looking into your request…") marks the ticket "Answered", and it was saved as a Student success memory note the help desk reuses | **Fixed in PR #116**: a not-confident (holding) reply keeps the ticket open, shows as "Our reply so far", sends a "we're looking into it" email and is not offered as a help note. Rishi: delete the test note in Admin > Agent memory |
| B29 | Medium | Course flow | The last lesson says "Passing completes the course" but the certificate also needs the final exam; the exam result page has no link to claim the certificate; the dashboard keeps "Resume" at 100% | **Fixed in PR #116**: the exam result page links to the certificate once passed; the dashboard shows "Exam and certificate" at 100% instead of Resume. The last lesson's wording is course content (Rishi's copy) |
| B30 | Medium | Agent team vs Learning team | Tutor card says you check answers before they go out, but "Send confident tutor answers without my review" is on | Open: Rishi decides the setting; the card should follow it |
| B31 | Low | Certificate | Printed text said "Verify at /certificates" with no site address | **Live** (PR #100): full address with the code |
| B32 | Low | Agent team, Learning team | "1 runs in 7 days", "1 questions" | **Live** (PR #100) |
| B33 | Low | Several | Times in the browser's time zone on exam, discussion, billing and profile pages but IST elsewhere; "Time learned" is the sum of lesson lengths; tutor sends an "answer ready" email even when the answer showed on screen; video "Firecracker vs. GVisor" stuck at "Waiting to be made"; ISO dates on a few admin cards; audit log cuts ids to 8 characters; slug not filled from title; quiz error doesn't say which question | **Fixed in PR #116**: one clock (IST, with "IST" shown to viewers elsewhere); "Lesson time completed" label; no "answer ready" email for an instant answer shown on screen; readable dates on admin cards; full ids in the audit log; web address filled from the title; quiz errors name the question. The stuck "Firecracker vs. GVisor" video is a content-queue item, not code |
| B34 | Low | Course content | Both paid course descriptions say "Live weekend sessions included" while the cohort is "Not open" | Open: Rishi's copy |

### Enhancements (round 2)

| # | Idea |
|---|---|
| E14 | A staff-only preview of a draft course and of a draft exam ("Preview as learner") |
| E15 | A "Progress to certificate" step on the last lesson and exam result, with the claim button |
| E16 | Show seller name and GSTIN on the checkout summary |

### Test data added in round 2

- Draft course `[TEST] Course builder check` (`/courses/test-course-builder-check`) with a module, two lessons, a quiz
  question, a draft assignment, a draft exam, a ₹1000 test cohort tier and a live session `[TEST] Live class check`.
- `[TEST] Student`: Intro to LLM Engineering 13/13, quiz attempts, one exam attempt (100%), certificate
  `AIA-AJ4F-5LPR-GXZJ`, tutor question "[TEST] What is a context window?", help request "[TEST] Help request from
  functional test", headline "[TEST] headline", discussion thread "[TEST] discussion check".
- `[TEST] Functional test course` from round 1 is **published**; unpublishing it is Rishi's call.
