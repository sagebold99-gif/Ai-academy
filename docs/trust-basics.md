# Trust basics on course pages

_Added 2026-12-24 (Rishi: "Adress the gap and start new task to fix it", after the market gap report).
Migration `supabase/migrations/20261224600000_trust_basics.sql`, tests `supabase/tests/93_trust_basics_test.sql`._

Buyers of a paid course look for who teaches it, what other learners said, and a clean catalog. This change adds
those pieces without inventing anything: every section stays hidden until real content exists.

## What changes

| Piece | Where | Shows when |
|---|---|---|
| Test courses hidden from listings | `/`, `/courses`, learning paths | Always. A course whose title starts with `[TEST]` or whose slug starts with `test-` is left out of every list, and its page tells search engines not to index it. It still opens by its own link, so testing keeps working. Nothing in the database changes. |
| About the instructor | Course page, under the curriculum | The instructor name shows as today. The headline, bio and profile link show only after the course editor saves them in Course builder > course > Details > About the instructor. |
| Reviews and rating | Course page header and a "What learners say" section | Only approved reviews show. With no approved review the page shows no stars, no "0 reviews", nothing. |
| Write a review | My learning > course | For enrolled learners who finished at least one lesson. One review per person per course; any edit goes back for approval. Shown as first name and last initial. |
| Approve reviews | Admin > Course reviews, and a line in Admin > Inbox | Admins approve or hide each review. Every decision is in the audit log. |
| Live-class claims | Home page and course page | The home page mentions live classes only while one is scheduled in the next 60 days on a published course; otherwise it says lessons are self-paced. The course page shows "Next live class" with its date when one is scheduled. The hero badge now says "Free intro course open now". |

## Before it works on production

1. Merge the pull request. The site deploys on merge; until step 2 the new sections simply stay hidden, and the
   instructor profile form and the review form say the database update isn't applied yet.
2. Apply the migration: GitHub > Actions > db-migrate-prod, dry run first, then with "apply" ticked.
3. Fill in About the instructor for each course (your own words; nothing is filled in for you).

## Not changed here

- Course descriptions on production still end with "Live weekend sessions included." That text lives in the
  database. Either schedule the sessions (Course builder > course > Live) or remove the line from each description;
  the home page already follows whatever is on the calendar.
- The `[TEST] Functional test course` and its test accounts stay on production until Rishi decides to unpublish or
  delete them. This change only keeps them out of public lists.
- Policy pages (terms, privacy, refunds, contact) are in PR #86.
