# Production functional test plan

Site: https://ai-academy-prod.vercel.app (Vercel project ai-academy-prod, Supabase ai-academy-prod).
Written 2026-12-22. Results go in `prod-functional-test-results.md` beside this file.

## Ground rules

- Test data is labelled `[TEST]` (course titles, assignment answers, profile names) so it can be found and removed.
- Test accounts use plus-addresses on Rishi's Gmail, so every sign-in email lands in one inbox. They were made
  directly in the database on 2026-12-22 (Rishi's yes) and their names start with `[TEST]`:
  - `rushipanchal2+aa-student@gmail.com`: student
  - `rushipanchal2+aa-instructor@gmail.com`: student + instructor
  - `rushipanchal2+aa-admin@gmail.com`: student + admin (also used to try the superadmin pages, then the
    superadmin seat is emptied again so Rishi can claim it)
- No real money: checkout is opened up to the payment step and not submitted. No social posts, no agent runs,
  no emails to anyone outside the academy inbox. Published courses are only read, never edited; editing tests use
  a `[TEST]` draft course.
- Each case records: pass, fail (with the bug), or blocked (with why).

## 1. Signed out

| # | Case | Expected |
|---|---|---|
| P1 | Home page | Loads, hero, course cards, "Start the free course" opens the free course |
| P2 | /courses and each course page | 3 courses, prices shown on paid ones, syllabus, sign-in prompt |
| P3 | /paths/[slug], /news, /certificates, /certificates/[bad-code] | Load; bad code says not found |
| P4 | Protected pages (/dashboard, /learn/..., /admin, /instructor, /checkout/...) | Redirect to /login with next |
| P5 | robots.txt, unknown URL | Disallow all; 404 page |
| P6 | Light and dark theme, phone width | Readable, nothing cut off |

## 2. Sign-in

| # | Case | Expected |
|---|---|---|
| A1 | Request email for a new address | "We emailed ..." with code box; account created on first sign-in |
| A2 | Sign in with the 6-digit code | Lands on next page |
| A3 | Sign in with the link on another device | That device signs in; no error |
| A4 | Open the same link twice | Second open goes on if already signed in, otherwise "already used" message |
| A5 | Wrong code | "That code is invalid or has expired" |
| A6 | Hourly email limit reached | "Too many sign-in emails were sent in the last hour..." |
| A7 | Sign out | Session gone; protected pages redirect again |

## 3. Student

| # | Case | Expected |
|---|---|---|
| S1 | Dashboard, empty state | Clear next step to the free course |
| S2 | Enrol in the free course | Course appears on dashboard |
| S3 | Lesson player | Video/text loads, next/previous, mark complete, progress updates |
| S4 | Quiz | Submit, score shown, retry rules respected |
| S5 | Assignment | Submit `[TEST]` answer; shows as submitted |
| S6 | Exams | Draft exams are not visible to students |
| S7 | Certificates page | Empty until course complete; certificate issued when rules met, public verify link works |
| S8 | Profile | Edit name, save, see it in header |
| S9 | Help page | Loads |
| S10 | Paid course checkout | Order summary with ₹1,50,000 + GST; stop before submitting payment |
| S11 | Orders / invoices | Empty state or listed orders |
| S12 | Role guard | /admin and /instructor show forbidden |
| S13 | Leaderboard / referral link | Shows, link copies |

## 4. Instructor

| # | Case | Expected |
|---|---|---|
| I1 | Instructor home | Lists own courses; create course |
| I2 | Create `[TEST] Functional test course` (draft) | Saved as draft, not public |
| I3 | Details, lessons (add, edit, reorder, delete) | Changes saved |
| I4 | Quiz and assignment in a lesson | Saved |
| I5 | Exams: create, question bank, preview | Saved as draft |
| I6 | Learners, grading | Lists the test student's submission; grade it |
| I7 | Live sessions page | Create/list `[TEST]` session or clear empty state |
| I8 | Role guard | /admin forbidden for instructor |

## 5. Admin

| # | Case | Expected |
|---|---|---|
| D1 | Admin home | Counts and links |
| D2 | Users | Search, grant instructor/affiliate role to test accounts, suspend and restore a test account |
| D3 | Suspended account | Suspended user sees /suspended |
| D4 | Courses | All courses, publish/unpublish only on the `[TEST]` course |
| D5 | Approvals, billing, referrals | Load; manual UPI orders list |
| D6 | Audit log | Shows the role changes above |
| D7 | Content, team, inbox, plan, memory, learning | Load without errors; nothing switched on or sent |
| D8 | Superadmin: claim the seat with the test admin, open approvals/inbox/memory | Pages load; nothing approved or sent; seat emptied after |

## 6. Affiliate (optional)

| # | Case | Expected |
|---|---|---|
| F1 | /affiliate | Referral code, link, stats |

## 7. Across the app

| # | Case | Expected |
|---|---|---|
| X1 | Vercel runtime errors during the run | None new |
| X2 | Supabase logs during the run | No 5xx; RLS denials only where expected |
| X3 | Page speed (first load of home, dashboard, lesson) | Feels quick; note anything over ~3 s |

## Clean-up after the run

Delete or unpublish the `[TEST]` course, remove test submissions, and either keep the test accounts (suspended) for
the next run or delete them from Supabase > Authentication > Users. Rishi decides which.
