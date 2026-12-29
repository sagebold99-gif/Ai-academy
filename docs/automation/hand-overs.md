# Handed over: work the agents may finish by themselves

- Asked for by Rishi on 2026-12-28: hand the agents more of what waits on Approvals, with the tools and skills it needs. They
  chose seven kinds of work.
- Page: **Admin > Approvals > Handed over** (`/admin/approvals/handed-over`). Migration:
  `supabase/migrations/20270113000000_hand_overs.sql`, applied to production only on Rishi's word. Until then the page says so.
- **Every switch starts off**, so nothing changes until the superadmin turns one on. Turning one on covers new work only.

## 1. The seven

| Work | Who | What happens while it is on | Still comes to the superadmin |
|---|---|---|---|
| **Routine reports** (`owner.report`) | Arjun | A health, compliance, finance or course report is filed when every line of it was in a report they read in the last 30 days. The team's morning report is filed too | Anything new or worse, high risk, campaign reviews, emails that couldn't be checked |
| **Exam question drafts** (`assessment.draft`) | Nikhil, Vera | Vera answers each question from the lessons without seeing the marked answer. The ones she agrees on are saved to a draft exam | Publishing, quiz questions, and a draft where she disagrees with more than half |
| **Help notes** (`help.notes`) | Sam, Vera | A note is saved, under Sam's name, once every fact in it is on the course pages. The rest are dropped | Nothing. A note the superadmin wrote is never changed |
| **Instructor checklists** (`instructor.send`) | Rohan | The checklist is emailed, once a week per instructor at most. Test courses are skipped | A second one in the same week |
| **Grading suggestions** (`grading.share`) | Priya | The instructor sees the suggested feedback and points | Nothing. The instructor gives every grade |
| **Course questions** (`discussion.reply`) | Ada, Vera | Ada answers from the course's own lessons, Vera checks the answer against them, and it shows as "Ada, AI tutor" | Nothing new. What the lessons don't cover stays open for the instructor, as before |
| **Site faults** (`fault.reply`) | Ojas | He opens the lesson's page and asks YouTube about its video. If both work, the person gets steps to try | A page or video that is broken, urgent requests, and anyone who asked for a person |

Always the superadmin's, with no switch: money, coupons, social posts, videos, newsletters, marks, certificates, accounts, news and
publishing anything.

## 2. One door

`ops.hand_over(task)` is the only way work of these kinds goes through without the superadmin. It runs once for each new waiting
task and carries it out only when all of these hold:

1. Its switch is on (`ops.action_policy` at `sampled`) and the stop switch is not.
2. It is not marked high risk, and the agents did fewer than 50 of its kind in the last 24 hours.
3. Its own rule passes (`ops.hand_over_why`), such as "Vera's check passed, for exactly these questions".
4. Its effect works: the same function that runs when the superadmin approves.

If anything fails, nothing is carried out and the task waits on Approvals with a line on why it still comes there. What went through is a
task in the state `handled` with a row in `ops.auto_sent`; `ops.tasks_guard` refuses that state without the row, and the auditor
counts it.

**Right and Wrong.** Everything finished is listed on the page. Wrong turns that kind off and takes back what can be taken back: the
notes, the suggestion, the answer in the discussion, or the closed help request. An email can't be taken back.

## 3. When a report counts as nothing new

- Its lines are compared with the reports of the same kind that were read or filed in the last 30 days.
- Health and compliance: the same words with no higher number are known. "2 emails gave up" after "3 emails gave up" is filed; "9" is not.
- Finance: only the very same line is known, since a new amount is new.
- Course reviews: the open points count, not the reviewer's wording of them, and only for the same course.
- A line in a new severity is a new line. A report that had to cut lines is always shown.

## 4. The new tools

| Tool | Agent | What it does |
|---|---|---|
| Lesson test (`fault.check`) | Ojas | Opens the lesson's page signed out, and YouTube's own look-up for its video, or for up to three videos under the lesson's Watch section when it has no main video. Finds the lesson from a `/learn/` link or from words like "Intro to LLM Engineering, lesson 3" (the number counts across the course, as the lesson page shows it; migration 20270115000000). Fixed rules and fixed words, no model |
| Blind exam check (`assessment.check`) | Vera | Answers the questions herself; code compares the answers |
| Course page check (`notes.check`) | Vera | Code looks for every number and page a note names, then a model check |
| Lessons for a question (`ops.lessons_about`) | Ada | The three lessons of the course that fit the question best |
| Article reader (`services/content/src/article.ts`) | Zoya | Reads the start of up to two articles when a news feed gives little more than a headline. An article that doesn't open changes nothing. News still waits for approval |

These steps run only while their work is handed over, so with a switch off no extra model calls are made. The article reader always runs.

## 5. Also in this change

- **Agent activity** shows what reaches the superadmin by kind, and **What the agents could not do**: help requests they had no tool or
  fact for, with the superadmin's notes. Arjun's morning report has the same list for the last 7 days.
- **Admin > Content > On the site now** lists the write-ups on the news page, each with **Take off the site**. The story moves to
  Dropped, so the next morning's list doesn't offer it again.

## 6. Setting up

1. Merge the pull request (merge commit).
2. Apply the migration on `ai-academy-prod` (the superadmin's word).
3. Turn on what you want at https://shipaiacademy.com/admin/approvals/handed-over. Routine reports, help notes and grading
   suggestions reach no learner, so they are a gentle start.
4. Exam question drafts also need Nikhil switched on at https://shipaiacademy.com/admin/team.

## 7. Files

| Piece | Path |
|---|---|
| Rules, door, switches | the migration; `public.ops_owner_hand_over`, `public.ops_admin_hand_overs`, `public.ops_owner_auto_mark` |
| Agents' steps | `services/content/src/agents/handed/` |
| Page | `apps/web/src/app/(app)/admin/approvals/handed-over/`, wording in `apps/web/src/lib/ops/hand-overs.ts` |
| Tests | `supabase/tests/99_zzzzzzzzzzzzzz_hand_overs_test.sql`, `services/content/tests/hand-overs.test.ts`, `apps/web/tests/hand-overs.test.ts` |
